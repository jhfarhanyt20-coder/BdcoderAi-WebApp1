import { GoogleGenAI } from '@google/genai';
import type { Response } from 'express';
import type { ChatAttachment, ProviderModelInfo } from '../src/types/provider';
import { extractModelsFromApiResponse } from '../src/utils/modelMetadata';

export const GEMINI_MANAGED_BASE_URL = 'gemini://server-managed';
export const GEMINI_MANAGED_PROVIDER_ID = 'provider-gemini-managed';

interface CanonicalGeminiSpec {
  id: string;
  name: string;
  description: string;
  contextLength: number;
  maxOutputTokens: number;
  reasoning: boolean;
}

/**
 * Active non-deprecated Gemini text/multimodal chat models.
 * Deprecated models (gemini-1.5-*, gemini-2.0-*, gemini-pro) are strictly excluded.
 */
const CANONICAL_GEMINI_CHAT_MODELS: CanonicalGeminiSpec[] = [
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen (Flash)',
    description: 'Fast next-generation Gemini 4 multimodal & coding model with adaptive reasoning.',
    contextLength: 1_000_000,
    maxOutputTokens: 65_536,
    reasoning: true,
  },
  {
    id: 'gemini-3.1-flash-lite',
    name: 'Gemini 3.1 Flash Lite',
    description: 'Ultra-low-latency multimodal Gemini model for rapid interactive chat and code edits.',
    contextLength: 1_000_000,
    maxOutputTokens: 65_536,
    reasoning: true,
  },
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon (Pro)',
    description: 'Flagship Gemini 4 reasoning & software engineering model for complex coding and STEM.',
    contextLength: 1_000_000,
    maxOutputTokens: 65_536,
    reasoning: true,
  },
  {
    id: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    description: 'Deep reasoning Gemini 4 model for root-cause debugging and complex architecture.',
    contextLength: 1_000_000,
    maxOutputTokens: 65_536,
    reasoning: true,
  },
  {
    id: 'gemini-4-argon',
    name: 'Gemini 4 Argon',
    description: 'High-efficiency Gemini 4 model balancing intelligence, latency, and cost.',
    contextLength: 1_000_000,
    maxOutputTokens: 65_536,
    reasoning: true,
  },
];

const DEPRECATED_OR_NON_CHAT_RE =
  /(gemini-1\.0|gemini-1\.5|gemini-2\.0|^gemini-pro$|embedding|imagen|veo|lyria|tts|transcribe|live|audio|image|aqa|gemma|learnlm|robotics|computer-use|deep-research|decision|genie|bison|gecko|nano-banana)/i;

export function isAllowedGeminiChatModel(modelId: string): boolean {
  const clean = modelId.trim().toLowerCase().replace(/^models\//, '');
  if (!clean || !clean.startsWith('gemini-')) return false;
  if (DEPRECATED_OR_NON_CHAT_RE.test(clean)) return false;
  return true;
}

export function isGemini4Model(modelId: string): boolean {
  return modelId.trim().toLowerCase().replace(/^models\//, '').startsWith('gemini-4');
}

export function getServerGeminiApiKey(): string {
  const raw = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!raw || raw === 'MY_GEMINI_API_KEY') return '';
  return raw;
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeGeminiError(err: unknown, apiKey: string): string {
  let msg = err instanceof Error ? err.message : String(err || 'Gemini API error');
  try {
    const parsed = JSON.parse(msg) as { error?: { message?: string; status?: string } };
    if (parsed?.error?.message) {
      msg = parsed.error.message;
    }
  } catch {
    // Keep original message
  }
  if (apiKey && apiKey.length >= 6) {
    msg = msg.split(apiKey).join('[redacted]');
  }
  return msg.replace(/\s+/g, ' ').trim().slice(0, 260);
}

export interface GeminiVerificationResult {
  configured: boolean;
  workingModels: ProviderModelInfo[];
  failedModels: Array<{ id: string; reason: string }>;
  testedCount: number;
  checkedAt: number;
}

const VERIFY_CACHE_TTL_MS = 10 * 60 * 1000;
let serverVerifyCache: GeminiVerificationResult | null = null;
let serverVerifyInflight: Promise<GeminiVerificationResult> | null = null;

async function fetchGeminiCatalogWithKey(apiKey: string): Promise<ProviderModelInfo[]> {
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', {
      method: 'GET',
      headers: {
        'x-goog-api-key': apiKey,
        Accept: 'application/json',
        'User-Agent': 'aistudio-build',
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      models?: Array<Record<string, unknown>>;
    };
    const rawList = Array.isArray(json.models)
      ? json.models.filter((m) => {
          const methods = Array.isArray(m.supportedGenerationMethods)
            ? (m.supportedGenerationMethods as unknown[])
            : [];
          return methods.includes('generateContent');
        })
      : [];
    return extractModelsFromApiResponse({ models: rawList });
  } catch {
    return [];
  }
}

async function probeSingleGeminiModel(
  ai: GoogleGenAI,
  modelId: string,
  apiKey: string,
): Promise<{ ok: boolean; reason?: string }> {
  try {
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Probe timed out')), 9000),
    );
    const probePromise = ai.models.generateContent({
      model: modelId,
      contents: 'Reply with OK',
      config: {
        maxOutputTokens: 16,
      },
    });
    const result = await Promise.race([probePromise, timeoutPromise]);
    if (result && (typeof result.text === 'string' || (result.candidates?.length ?? 0) > 0)) {
      return { ok: true };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: sanitizeGeminiError(err, apiKey) };
  }
}

/**
 * Probes active non-deprecated Gemini chat models against a real Gemini API key
 * (either the server's GEMINI_API_KEY or a custom user-supplied Gemini key)
 * and returns ONLY the models verified to work right now.
 */
export async function discoverWorkingGeminiModels(
  apiKeyOverride?: string,
  forceRefresh = false,
): Promise<GeminiVerificationResult> {
  const isServerManaged = !apiKeyOverride;
  const apiKey = (apiKeyOverride ?? getServerGeminiApiKey()).trim();

  if (!apiKey) {
    return {
      configured: false,
      workingModels: [],
      failedModels: [],
      testedCount: 0,
      checkedAt: Date.now(),
    };
  }

  if (
    isServerManaged &&
    !forceRefresh &&
    serverVerifyCache &&
    Date.now() - serverVerifyCache.checkedAt < VERIFY_CACHE_TTL_MS
  ) {
    return serverVerifyCache;
  }

  if (isServerManaged && !forceRefresh && serverVerifyInflight) {
    return serverVerifyInflight;
  }

  const run = async (): Promise<GeminiVerificationResult> => {
    const ai = createGeminiClient(apiKey);
    const listedModels = await fetchGeminiCatalogWithKey(apiKey);
    const listedById = new Map(listedModels.map((m) => [m.id.toLowerCase(), m]));

    // Build ordered, deduplicated candidate list (canonical Gemini 4/3.1 models + active listed Gemini 2.5/3/4 chat models)
    const candidatesById = new Map<string, ProviderModelInfo>();
    const now = Date.now();

    for (const spec of CANONICAL_GEMINI_CHAT_MODELS) {
      const fromApi = listedById.get(spec.id.toLowerCase());
      candidatesById.set(spec.id, {
        id: spec.id,
        name: fromApi?.name && fromApi.name !== spec.id ? fromApi.name : spec.name,
        ownedBy: 'google',
        description: fromApi?.description || spec.description,
        contextLength: fromApi?.contextLength ?? spec.contextLength,
        maxOutputTokens: fromApi?.maxOutputTokens ?? spec.maxOutputTokens,
        capabilities: {
          vision: true,
          tools: true,
          reasoning: spec.reasoning,
          streaming: true,
          jsonMode: true,
          audio: true,
        },
        inputModalities: ['text', 'image', 'audio', 'file'],
        outputModalities: ['text'],
        fetchedAt: now,
      });
    }

    // Add active non-deprecated Gemini 2.5 / 3 / 4 chat models returned directly by this API key's model list
    for (const item of listedModels) {
      if (!isAllowedGeminiChatModel(item.id)) continue;
      // Skip dated/experimental duplicates if base alias is already present, cap total probes cleanly
      if (candidatesById.has(item.id)) continue;
      if (/(-\d{3}$|-exp$|-001$|-002$|-customtools)/i.test(item.id)) continue;
      if (candidatesById.size >= 14) break;
      candidatesById.set(item.id, {
        ...item,
        ownedBy: 'google',
        capabilities: {
          vision: true,
          tools: true,
          reasoning: /(2\.5|3\.|4-|thinking|pro)/i.test(item.id),
          streaming: true,
          jsonMode: true,
        },
        fetchedAt: now,
      });
    }

    const candidates = [...candidatesById.values()];
    const workingModels: ProviderModelInfo[] = [];
    const failedModels: Array<{ id: string; reason: string }> = [];

    // Probe in parallel batches of 5 to stay fast and avoid bursting rate limits
    const BATCH_SIZE = 5;
    for (let i = 0; i < candidates.length; i += BATCH_SIZE) {
      const batch = candidates.slice(i, i + BATCH_SIZE);
      const settled = await Promise.all(
        batch.map(async (model) => {
          const probe = await probeSingleGeminiModel(ai, model.id, apiKey);
          return { model, probe };
        }),
      );

      for (const { model, probe } of settled) {
        if (probe.ok) {
          workingModels.push(model);
        } else {
          failedModels.push({
            id: model.id,
            reason: probe.reason || 'Unavailable for this API key',
          });
        }
      }
    }

    const result: GeminiVerificationResult = {
      configured: true,
      workingModels,
      failedModels,
      testedCount: candidates.length,
      checkedAt: Date.now(),
    };

    if (isServerManaged) {
      serverVerifyCache = result;
    }
    return result;
  };

  if (isServerManaged) {
    serverVerifyInflight = run().finally(() => {
      serverVerifyInflight = null;
    });
    return serverVerifyInflight;
  }

  return run();
}

function formatAttachmentsAsText(attachments?: ChatAttachment[]): string {
  if (!attachments || attachments.length === 0) return '';
  const blocks: string[] = [];

  for (const att of attachments) {
    if (att.kind === 'image') {
      blocks.push(`[Attached image: ${att.name} (${att.mimeType})]`);
    } else if (att.kind === 'zip') {
      const entries = att.zipEntries ?? [];
      const listing = entries.map((e) => `- ${e.path} (${e.size} bytes)`).join('\n');
      const extracted = entries
        .filter((e) => e.textContent)
        .map((e) => `--- ${att.name}/${e.path} ---\n${e.textContent}`)
        .join('\n\n');
      blocks.push(
        `[Auto-extracted ZIP archive: ${att.name} (${entries.length} files extracted; untouched files will be preserved when you output modified/added files in \`\`\`file:path blocks with [ZIP_BUNDLE:updated-${att.name}])]\n${listing}${extracted ? `\n\n${extracted}` : ''}`,
      );
    } else if (att.textContent) {
      blocks.push(`[Attached file: ${att.name} (${att.mimeType})]\n${att.textContent}`);
    } else {
      blocks.push(`[Attached file: ${att.name} (${att.mimeType}, ${att.size} bytes)]`);
    }
  }

  return blocks.join('\n\n');
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

function sendSseEvent(res: Response, payload: Record<string, unknown>) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

export async function streamManagedGeminiChat(
  res: Response,
  req: {
    model: string;
    messages: Array<{
      role: 'system' | 'user' | 'assistant';
      content: string;
      attachments?: ChatAttachment[];
    }>;
    temperature?: number;
    maxTokens?: number;
  },
): Promise<void> {
  const apiKey = getServerGeminiApiKey();
  if (!apiKey) {
    sendSseEvent(res, {
      type: 'error',
      error: 'Gemini API key is not configured in Settings > Secrets.',
    });
    res.end();
    return;
  }

  const startedAt = Date.now();
  const ai = createGeminiClient(apiKey);
  const modelId = req.model.trim().replace(/^models\//, '');

  const systemInstruction = req.messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');

  const contents = req.messages
    .filter((m) => m.role !== 'system')
    .map((msg) => {
      const attachments = msg.attachments ?? [];
      const imageAtts = attachments.filter((a) => a.kind === 'image' && a.dataUrl);
      const nonImageText = formatAttachmentsAsText(attachments.filter((a) => a.kind !== 'image'));
      const combinedText = [msg.content, nonImageText].filter(Boolean).join('\n\n');

      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
      if (combinedText) {
        parts.push({ text: combinedText });
      }
      for (const img of imageAtts) {
        const parsed = img.dataUrl ? parseDataUrl(img.dataUrl) : null;
        if (parsed) {
          parts.push({
            inlineData: {
              mimeType: parsed.mimeType,
              data: parsed.base64,
            },
          });
        }
      }

      return {
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: parts.length > 0 ? parts : [{ text: '' }],
      };
    });

  // Never pass deprecated sampling parameters (temperature) to gemini-4-* models
  const config: Record<string, unknown> = {};
  if (systemInstruction) {
    config.systemInstruction = systemInstruction;
  }
  if (!isGemini4Model(modelId) && typeof req.temperature === 'number' && Number.isFinite(req.temperature)) {
    config.temperature = Math.min(2, Math.max(0, req.temperature));
  }
  if (typeof req.maxTokens === 'number' && Number.isFinite(req.maxTokens) && req.maxTokens >= 64) {
    config.maxOutputTokens = Math.round(Math.min(128000, req.maxTokens));
  }

  let aborted = false;
  res.on('close', () => {
    aborted = true;
  });

  try {
    const stream = await ai.models.generateContentStream({
      model: modelId,
      contents,
      config,
    });

    let promptTokens: number | undefined;
    let completionTokens: number | undefined;
    let totalTokens: number | undefined;

    for await (const chunk of stream) {
      if (aborted) return;
      const text = chunk.text;
      if (text) {
        sendSseEvent(res, { type: 'delta', content: text });
      }
      if (chunk.usageMetadata) {
        promptTokens = chunk.usageMetadata.promptTokenCount;
        completionTokens = chunk.usageMetadata.candidatesTokenCount;
        totalTokens = chunk.usageMetadata.totalTokenCount;
      }
    }

    sendSseEvent(res, {
      type: 'done',
      usage: {
        promptTokens,
        completionTokens,
        totalTokens,
        latencyMs: Date.now() - startedAt,
      },
    });
    res.end();
  } catch (err) {
    if (!res.writableEnded) {
      sendSseEvent(res, {
        type: 'error',
        error: sanitizeGeminiError(err, apiKey),
      });
      res.end();
    }
  }
}
