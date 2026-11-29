import type { Response } from 'express';
import {
  detectApiFormat,
  extractModelsFromApiResponse,
  findCatalogMatch,
  mergeModelMetadata,
  stripKnownEndpointSuffix,
} from '../src/utils/modelMetadata';
import type { ApiFormat, ChatAttachment, ProviderModelInfo } from '../src/types/provider';
import { buildDemoReply, DEMO_MODELS } from './demoProvider';
import {
  discoverWorkingGeminiModels,
  GEMINI_MANAGED_BASE_URL,
  isGemini4Model,
  streamManagedGeminiChat,
} from './geminiService';
import { safeFetchExternal, validateAndResolveExternalUrl } from './security';

export interface ProxyModelsRequest {
  baseUrl: string;
  apiKey: string;
  apiFormat: ApiFormat;
}

export interface ProxySingleModelRequest extends ProxyModelsRequest {
  modelId: string;
}

export interface ProxyChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachment[];
}

export interface ProxyChatRequest {
  baseUrl: string;
  apiKey: string;
  apiFormat: ApiFormat;
  providerName?: string;
  model: string;
  messages: ProxyChatMessage[];
  temperature?: number;
  maxTokens?: number;
}

// Lightweight 15-minute in-memory cache of public model specs (used ONLY to fill missing
// context_length / max_output_tokens / pricing when a custom provider returns bare { id } items).
const PUBLIC_CATALOG_URL = 'https://openrouter.ai/api/v1/models';
const CATALOG_TTL_MS = 15 * 60 * 1000;
let cachedCatalog: { fetchedAt: number; models: ProviderModelInfo[] } | null = null;
let catalogInflight: Promise<ProviderModelInfo[]> | null = null;

async function getReferenceModelCatalog(): Promise<ProviderModelInfo[]> {
  if (cachedCatalog && Date.now() - cachedCatalog.fetchedAt < CATALOG_TTL_MS) {
    return cachedCatalog.models;
  }
  if (catalogInflight) return catalogInflight;

  catalogInflight = (async () => {
    try {
      const response = await safeFetchExternal(PUBLIC_CATALOG_URL, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) return cachedCatalog?.models ?? [];
      const json = (await response.json()) as unknown;
      const models = extractModelsFromApiResponse(json);
      if (models.length > 0) {
        cachedCatalog = { fetchedAt: Date.now(), models };
      }
      return models;
    } catch {
      return cachedCatalog?.models ?? [];
    } finally {
      catalogInflight = null;
    }
  })();

  return catalogInflight;
}

async function enrichSparseModels(models: ProviderModelInfo[]): Promise<ProviderModelInfo[]> {
  if (models.length === 0) return models;
  const needsEnrichment = models.some(
    (m) => m.contextLength === undefined || m.maxOutputTokens === undefined || !m.pricing,
  );
  if (!needsEnrichment) return models;

  const catalog = await getReferenceModelCatalog();
  if (catalog.length === 0) return models;

  return models.map((model) => {
    if (model.contextLength !== undefined && model.maxOutputTokens !== undefined && model.pricing) {
      return model;
    }
    const match = findCatalogMatch(model.id, catalog);
    return match ? mergeModelMetadata(model, match) : model;
  });
}

function sanitizeUpstreamError(status: number, rawBody: string, apiKey: string): string {
  let message = rawBody.slice(0, 400);
  try {
    const parsed = JSON.parse(rawBody) as Record<string, unknown>;
    const errObj = parsed.error as Record<string, unknown> | string | undefined;
    if (typeof errObj === 'string') {
      message = errObj;
    } else if (errObj && typeof errObj.message === 'string') {
      message = errObj.message;
    } else if (typeof parsed.message === 'string') {
      message = parsed.message;
    } else if (typeof parsed.msg === 'string') {
      message = parsed.msg;
    }
  } catch {
    // Strip HTML tags if gateway returned an HTML error page
    if (/<html|<!doctype/i.test(message)) {
      message = 'Endpoint returned an HTML page instead of JSON (check your Base URL path, e.g. /v1).';
    }
  }

  if (apiKey && apiKey.length >= 6) {
    message = message.split(apiKey).join('[redacted]');
  }

  const cleaned = message.replace(/\s+/g, ' ').trim();
  return cleaned ? `Upstream returned HTTP ${status}: ${cleaned}` : `Upstream returned HTTP ${status}.`;
}

interface EndpointAttempt {
  url: string;
  format: Exclude<ApiFormat, 'auto'>;
}

function buildModelsAttempts(
  rawBaseUrl: string,
  requestedFormat: ApiFormat,
  detectedFormat: Exclude<ApiFormat, 'auto'>,
): EndpointAttempt[] {
  const cleanRaw = rawBaseUrl.replace(/\/+$/, '');
  const stripped = stripKnownEndpointSuffix(cleanRaw);
  const attempts: EndpointAttempt[] = [];
  const seen = new Set<string>();

  const push = (url: string, format: Exclude<ApiFormat, 'auto'>) => {
    const key = `${format}:${url}`;
    if (!seen.has(key)) {
      seen.add(key);
      attempts.push({ url, format });
    }
  };

  // Explicit /models URL pasted by user
  if (/\/models$/i.test(cleanRaw)) {
    push(
      detectedFormat === 'gemini' ? `${cleanRaw}?pageSize=100` : cleanRaw,
      detectedFormat,
    );
    return attempts;
  }

  const lower = stripped.toLowerCase();

  // Google Gemini OpenAI-compat URL (e.g. https://generativelanguage.googleapis.com/v1beta/openai)
  if (lower.includes('generativelanguage.googleapis.com')) {
    if (lower.includes('/openai')) {
      push(`${stripped}/models`, 'openai');
      const nativeBase = stripped.replace(/\/openai$/i, '');
      push(`${nativeBase}/models?pageSize=100`, 'gemini');
    } else if (/\/v1(beta)?$/i.test(stripped)) {
      push(`${stripped}/models?pageSize=100`, 'gemini');
    } else {
      push(`${stripped}/v1beta/models?pageSize=100`, 'gemini');
      push(`${stripped}/models?pageSize=100`, 'gemini');
    }
    return attempts;
  }

  if (detectedFormat === 'gemini') {
    push(`${stripped}/models?pageSize=100`, 'gemini');
    if (!/\/v1(beta)?$/i.test(stripped)) {
      push(`${stripped}/v1beta/models?pageSize=100`, 'gemini');
    }
    return attempts;
  }

  // Primary endpoint for OpenAI-compatible, Anthropic, Z.ai, Z Code AI, OpenRouter, etc.
  push(`${stripped}/models`, detectedFormat);

  // If Base URL has no version segment (e.g. https://api.example.com), also try /v1/models and /api/v1/models
  const hasVersionSegment = /\/v\d+(?:beta|alpha)?$/i.test(stripped) || /\/api\/v\d+/i.test(stripped);
  if (!hasVersionSegment) {
    push(`${stripped}/v1/models`, detectedFormat);
    push(`${stripped}/api/v1/models`, detectedFormat);
  }

  // If user left format on "auto" and is using a custom Anthropic/Gemini relay domain,
  // allow fallback auth headers if primary Bearer auth fails with 401/403
  if (requestedFormat === 'auto' && detectedFormat === 'openai') {
    push(`${stripped}/models`, 'anthropic');
    if (!hasVersionSegment) {
      push(`${stripped}/v1/models`, 'anthropic');
    }
    push(`${stripped}/models?pageSize=100`, 'gemini');
  }

  return attempts;
}

function buildModelsHeaders(format: Exclude<ApiFormat, 'auto'>, apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (format === 'anthropic') {
    if (apiKey) headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
  } else if (format === 'gemini') {
    if (apiKey) headers['x-goog-api-key'] = apiKey;
  } else if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  return headers;
}

export async function fetchModelsFromProvider(req: ProxyModelsRequest): Promise<{
  models: ProviderModelInfo[];
  resolvedFormat: Exclude<ApiFormat, 'auto'>;
  endpointUsed: string;
}> {
  const urlCheck = await validateAndResolveExternalUrl(req.baseUrl);
  if (!urlCheck.ok || !urlCheck.normalizedUrl) {
    throw new Error(urlCheck.error || 'Invalid Base URL.');
  }

  if (urlCheck.isDemo) {
    const models = extractModelsFromApiResponse({ data: DEMO_MODELS });
    return {
      models,
      resolvedFormat: 'openai',
      endpointUsed: 'demo://zcode-sandbox/models',
    };
  }

  if (urlCheck.isManagedGemini) {
    const verified = await discoverWorkingGeminiModels(undefined, false);
    if (!verified.configured) {
      throw new Error('Gemini API key is not configured in Settings > Secrets.');
    }
    return {
      models: verified.workingModels,
      resolvedFormat: 'gemini',
      endpointUsed: GEMINI_MANAGED_BASE_URL,
    };
  }

  const detectedFormat = detectApiFormat(urlCheck.normalizedUrl, req.apiFormat);
  const attempts = buildModelsAttempts(urlCheck.normalizedUrl, req.apiFormat, detectedFormat);
  const trimmedKey = req.apiKey.trim();

  let lastError = 'Could not fetch models from provider.';

  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    const headers = buildModelsHeaders(attempt.format, trimmedKey);

    try {
      const response = await safeFetchExternal(attempt.url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(15000),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        lastError = sanitizeUpstreamError(response.status, text, trimmedKey);
        const hasMore = i < attempts.length - 1;
        // Retry next candidate on 404/405/401/403 (different path or auth header scheme)
        if (hasMore && [401, 403, 404, 405].includes(response.status)) {
          continue;
        }
        throw new Error(lastError);
      }

      const rawText = await response.text();
      let json: unknown;
      try {
        json = JSON.parse(rawText);
      } catch {
        lastError = sanitizeUpstreamError(response.status, rawText, trimmedKey);
        if (i < attempts.length - 1) continue;
        throw new Error(lastError);
      }

      const extracted = extractModelsFromApiResponse(json);
      if (extracted.length === 0 && i < attempts.length - 1) {
        continue;
      }

      const enriched = await enrichSparseModels(extracted);
      return {
        models: enriched,
        resolvedFormat: attempt.format,
        endpointUsed: attempt.url.replace(/\?pageSize=100$/, ''),
      };
    } catch (err) {
      if (err instanceof Error) {
        if (err.name === 'TimeoutError' || err.name === 'AbortError') {
          lastError = 'Provider request timed out after 15 seconds.';
        } else {
          lastError = err.message;
        }
      }
      if (i === attempts.length - 1) {
        throw new Error(lastError);
      }
    }
  }

  throw new Error(lastError);
}

/**
 * Fetches metadata for a single model ID from the user's custom provider
 * (GET /models/:id -> fallback to /models list -> enrich missing fields).
 */
export async function fetchSingleModelFromProvider(req: ProxySingleModelRequest): Promise<{
  model: ProviderModelInfo;
  resolvedFormat: Exclude<ApiFormat, 'auto'>;
  endpointUsed: string;
}> {
  const modelId = req.modelId.trim();
  if (!modelId || modelId.includes('..') || /[\r\n]/.test(modelId)) {
    throw new Error('Invalid model ID.');
  }

  const urlCheck = await validateAndResolveExternalUrl(req.baseUrl);
  if (!urlCheck.ok || !urlCheck.normalizedUrl) {
    throw new Error(urlCheck.error || 'Invalid Base URL.');
  }

  if (urlCheck.isDemo) {
    const models = extractModelsFromApiResponse({ data: DEMO_MODELS });
    const found = models.find((m) => m.id === modelId) ?? {
      id: modelId,
      name: modelId,
      capabilities: { streaming: true },
      fetchedAt: Date.now(),
    };
    return {
      model: found,
      resolvedFormat: 'openai',
      endpointUsed: 'demo://zcode-sandbox/models',
    };
  }

  if (urlCheck.isManagedGemini) {
    const verified = await discoverWorkingGeminiModels(undefined, false);
    const found = verified.workingModels.find((m) => m.id.toLowerCase() === modelId.toLowerCase()) ?? {
      id: modelId,
      name: modelId,
      ownedBy: 'google',
      capabilities: { streaming: true, vision: true, tools: true },
      fetchedAt: Date.now(),
    };
    return {
      model: found,
      resolvedFormat: 'gemini',
      endpointUsed: GEMINI_MANAGED_BASE_URL,
    };
  }

  const detectedFormat = detectApiFormat(urlCheck.normalizedUrl, req.apiFormat);
  const baseStripped = stripKnownEndpointSuffix(urlCheck.normalizedUrl);
  const trimmedKey = req.apiKey.trim();
  const encodedId = modelId
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');

  // 1. Try direct GET /models/{modelId} on the provider
  const singleEndpoints: EndpointAttempt[] =
    detectedFormat === 'gemini'
      ? [{ url: `${baseStripped}/models/${encodeURIComponent(modelId.replace(/^models\//, ''))}`, format: 'gemini' }]
      : [
          { url: `${baseStripped}/models/${encodedId}`, format: detectedFormat },
          ...(baseStripped.toLowerCase().includes('generativelanguage.googleapis.com')
            ? [
                {
                  url: `${baseStripped.replace(/\/openai$/i, '')}/models/${encodeURIComponent(modelId.replace(/^models\//, ''))}`,
                  format: 'gemini' as const,
                },
              ]
            : []),
        ];

  for (const attempt of singleEndpoints) {
    try {
      const response = await safeFetchExternal(attempt.url, {
        method: 'GET',
        headers: buildModelsHeaders(attempt.format, trimmedKey),
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok) {
        const json = (await response.json()) as unknown;
        const parsed = extractModelsFromApiResponse(json);
        if (parsed.length > 0) {
          const [enriched] = await enrichSparseModels([parsed[0]]);
          return {
            model: enriched,
            resolvedFormat: attempt.format,
            endpointUsed: attempt.url,
          };
        }
      }
    } catch {
      // Fall through to list or catalog enrichment
    }
  }

  // 2. Fall back to fetching full list and locating the model
  try {
    const listRes = await fetchModelsFromProvider(req);
    const exact = listRes.models.find((m) => m.id.toLowerCase() === modelId.toLowerCase());
    if (exact) {
      return {
        model: exact,
        resolvedFormat: listRes.resolvedFormat,
        endpointUsed: listRes.endpointUsed,
      };
    }
  } catch {
    // Provider may disallow listing; enrich bare model ID from public catalog
  }

  // 3. Enrich manually-entered model ID from reference catalog if known
  const [enrichedManual] = await enrichSparseModels([
    {
      id: modelId,
      name: modelId,
      ownedBy: modelId.includes('/') ? modelId.split('/')[0] : undefined,
      capabilities: { streaming: true },
      fetchedAt: Date.now(),
    },
  ]);

  return {
    model: enrichedManual,
    resolvedFormat: detectedFormat,
    endpointUsed: baseStripped,
  };
}

function sendSseEvent(res: Response, payload: Record<string, unknown>) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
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

function toOpenAiMessages(messages: ProxyChatMessage[]) {
  return messages.map((msg) => {
    const attachments = msg.attachments ?? [];
    const imageAtts = attachments.filter((a) => a.kind === 'image' && a.dataUrl);
    const nonImageText = formatAttachmentsAsText(attachments.filter((a) => a.kind !== 'image'));
    const combinedText = [msg.content, nonImageText].filter(Boolean).join('\n\n');

    if (msg.role === 'user' && imageAtts.length > 0) {
      const parts: Array<Record<string, unknown>> = [];
      if (combinedText) {
        parts.push({ type: 'text', text: combinedText });
      }
      for (const img of imageAtts) {
        parts.push({
          type: 'image_url',
          image_url: { url: img.dataUrl },
        });
      }
      return { role: msg.role, content: parts };
    }

    return { role: msg.role, content: combinedText || msg.content };
  });
}

function toAnthropicMessages(messages: ProxyChatMessage[]) {
  return messages
    .filter((m) => m.role !== 'system')
    .map((msg) => {
      const attachments = msg.attachments ?? [];
      const imageAtts = attachments.filter((a) => a.kind === 'image' && a.dataUrl);
      const nonImageText = formatAttachmentsAsText(attachments.filter((a) => a.kind !== 'image'));
      const combinedText = [msg.content, nonImageText].filter(Boolean).join('\n\n');

      if (msg.role === 'user' && imageAtts.length > 0) {
        const blocks: Array<Record<string, unknown>> = [];
        for (const img of imageAtts) {
          const parsed = img.dataUrl ? parseDataUrl(img.dataUrl) : null;
          if (parsed) {
            blocks.push({
              type: 'image',
              source: {
                type: 'base64',
                media_type: parsed.mimeType,
                data: parsed.base64,
              },
            });
          }
        }
        if (combinedText) {
          blocks.push({ type: 'text', text: combinedText });
        }
        return { role: msg.role, content: blocks };
      }

      return { role: msg.role, content: combinedText || msg.content };
    });
}

function toGeminiContents(messages: ProxyChatMessage[]) {
  return messages
    .filter((m) => m.role !== 'system')
    .map((msg) => {
      const attachments = msg.attachments ?? [];
      const imageAtts = attachments.filter((a) => a.kind === 'image' && a.dataUrl);
      const nonImageText = formatAttachmentsAsText(attachments.filter((a) => a.kind !== 'image'));
      const combinedText = [msg.content, nonImageText].filter(Boolean).join('\n\n');

      const parts: Array<Record<string, unknown>> = [];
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
}

async function streamDemoCompletion(res: Response, req: ProxyChatRequest) {
  const startedAt = Date.now();
  const lastUser = [...req.messages].reverse().find((m) => m.role === 'user');
  const lastUserMsg = lastUser?.content ?? 'Hello';
  const attachmentSummary =
    lastUser?.attachments && lastUser.attachments.length > 0
      ? lastUser.attachments
          .map((a) =>
            a.kind === 'zip'
              ? `${a.name} (${a.zipEntries?.length ?? 0} files)`
              : a.name,
          )
          .join(', ')
      : undefined;

  const zipAttachment = [...req.messages]
    .reverse()
    .flatMap((m) => (m.role === 'user' ? m.attachments ?? [] : []))
    .find((a) => a.kind === 'zip' && a.zipEntries && a.zipEntries.length > 0);

  const zipContext = zipAttachment
    ? {
        zipName: zipAttachment.name,
        entries: (zipAttachment.zipEntries ?? []).map((e) => ({
          path: e.path,
          size: e.size,
          textContent: e.textContent,
        })),
      }
    : undefined;

  const fullText = buildDemoReply(
    req.model,
    lastUserMsg,
    req.providerName,
    attachmentSummary,
    zipContext,
  );

  const tokens = fullText.match(/\S+\s*/g) ?? [fullText];
  let aborted = false;
  res.on('close', () => {
    aborted = true;
  });

  for (let i = 0; i < tokens.length; i += 3) {
    if (aborted) return;
    const chunk = tokens.slice(i, i + 3).join('');
    sendSseEvent(res, { type: 'delta', content: chunk });
    await new Promise((resolve) => setTimeout(resolve, 14));
  }

  const promptChars = req.messages.reduce(
    (sum, m) => sum + m.content.length + formatAttachmentsAsText(m.attachments).length,
    0,
  );
  const promptTokens = Math.max(16, Math.round(promptChars / 3.8));
  const completionTokens = Math.max(18, Math.round(fullText.length / 3.8));

  sendSseEvent(res, {
    type: 'done',
    usage: {
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      latencyMs: Date.now() - startedAt,
    },
  });
  res.end();
}

export async function streamChatFromProvider(res: Response, req: ProxyChatRequest) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const urlCheck = await validateAndResolveExternalUrl(req.baseUrl);
  if (!urlCheck.ok || !urlCheck.normalizedUrl) {
    sendSseEvent(res, { type: 'error', error: urlCheck.error || 'Invalid Base URL.' });
    res.end();
    return;
  }

  if (urlCheck.isDemo) {
    await streamDemoCompletion(res, req);
    return;
  }

  if (urlCheck.isManagedGemini) {
    await streamManagedGeminiChat(res, {
      model: req.model,
      messages: req.messages,
      temperature: req.temperature,
      maxTokens: req.maxTokens,
    });
    return;
  }

  const startedAt = Date.now();
  const format = detectApiFormat(urlCheck.normalizedUrl, req.apiFormat);
  const temperature = clampNumber(req.temperature, 0, 2, 0.7);
  const maxTokens =
    req.maxTokens !== undefined ? Math.round(clampNumber(req.maxTokens, 64, 128000, 4096)) : undefined;

  const abortController = new AbortController();
  const timeout = setTimeout(() => abortController.abort(), 90000);
  res.on('close', () => {
    clearTimeout(timeout);
    abortController.abort();
  });

  try {
    if (format === 'anthropic') {
      await streamAnthropic(res, {
        baseUrl: urlCheck.normalizedUrl,
        apiKey: req.apiKey.trim(),
        model: req.model,
        messages: req.messages,
        temperature,
        maxTokens: maxTokens ?? 4096,
        startedAt,
        signal: abortController.signal,
      });
    } else if (format === 'gemini') {
      await streamGeminiNative(res, {
        baseUrl: urlCheck.normalizedUrl,
        apiKey: req.apiKey.trim(),
        model: req.model,
        messages: req.messages,
        temperature,
        maxTokens,
        startedAt,
        signal: abortController.signal,
      });
    } else {
      await streamOpenAiCompatible(res, {
        baseUrl: urlCheck.normalizedUrl,
        apiKey: req.apiKey.trim(),
        model: req.model,
        messages: req.messages,
        temperature,
        maxTokens,
        startedAt,
        signal: abortController.signal,
      });
    }
  } catch (err) {
    if (!res.writableEnded) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Request aborted or timed out.'
          : err instanceof Error
            ? err.message
            : 'Unexpected upstream error.';
      sendSseEvent(res, { type: 'error', error: msg });
      res.end();
    }
  } finally {
    clearTimeout(timeout);
  }
}

interface StreamContext {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: ProxyChatMessage[];
  temperature: number;
  maxTokens?: number;
  startedAt: number;
  signal: AbortSignal;
}

async function readSseLines(
  body: ReadableStream<Uint8Array>,
  onDataLine: (data: string) => void,
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let newlineIndex = buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex).trim();
      buffer = buffer.slice(newlineIndex + 1);
      if (line.startsWith('data:')) {
        const data = line.slice(5).trim();
        if (data) onDataLine(data);
      }
      newlineIndex = buffer.indexOf('\n');
    }
  }

  const trailing = buffer.trim();
  if (trailing.startsWith('data:')) {
    const data = trailing.slice(5).trim();
    if (data) onDataLine(data);
  }
}

async function streamOpenAiCompatible(res: Response, ctx: StreamContext) {
  const baseStripped = stripKnownEndpointSuffix(ctx.baseUrl);
  const endpoint = ctx.baseUrl.endsWith('/chat/completions')
    ? ctx.baseUrl
    : `${baseStripped}/chat/completions`;

  const payload: Record<string, unknown> = {
    model: ctx.model,
    messages: toOpenAiMessages(ctx.messages),
    temperature: ctx.temperature,
    stream: true,
    stream_options: { include_usage: true },
  };
  if (ctx.maxTokens) {
    payload.max_tokens = ctx.maxTokens;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream, application/json',
  };
  if (ctx.apiKey) {
    headers['Authorization'] = `Bearer ${ctx.apiKey}`;
  }

  let upstream = await safeFetchExternal(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: ctx.signal,
  });

  if (upstream.status === 404 && !/\/v\d+/i.test(baseStripped)) {
    upstream = await safeFetchExternal(`${baseStripped}/v1/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: ctx.signal,
    });
  }

  if (upstream.status === 400) {
    delete payload.stream_options;
    upstream = await safeFetchExternal(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: ctx.signal,
    });
  }

  if (!upstream.ok) {
    const errText = await upstream.text().catch(() => '');
    throw new Error(sanitizeUpstreamError(upstream.status, errText, ctx.apiKey));
  }

  const contentType = upstream.headers.get('content-type') || '';
  if (contentType.includes('application/json') || !upstream.body) {
    const json = (await upstream.json()) as {
      choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const msg = json.choices?.[0]?.message;
    if (msg?.reasoning_content) {
      sendSseEvent(res, { type: 'reasoning', content: msg.reasoning_content });
    }
    if (msg?.content) {
      sendSseEvent(res, { type: 'delta', content: msg.content });
    }
    sendSseEvent(res, {
      type: 'done',
      usage: {
        promptTokens: json.usage?.prompt_tokens,
        completionTokens: json.usage?.completion_tokens,
        totalTokens: json.usage?.total_tokens,
        latencyMs: Date.now() - ctx.startedAt,
      },
    });
    res.end();
    return;
  }

  let usage: { promptTokens?: number; completionTokens?: number; totalTokens?: number } = {};

  await readSseLines(upstream.body, (data) => {
    if (data === '[DONE]') return;
    try {
      const parsed = JSON.parse(data) as {
        choices?: Array<{
          delta?: { content?: string; reasoning_content?: string; reasoning?: string };
        }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      };
      const delta = parsed.choices?.[0]?.delta;
      if (delta?.reasoning_content || delta?.reasoning) {
        sendSseEvent(res, {
          type: 'reasoning',
          content: delta.reasoning_content || delta.reasoning,
        });
      }
      if (delta?.content) {
        sendSseEvent(res, { type: 'delta', content: delta.content });
      }
      if (parsed.usage) {
        usage = {
          promptTokens: parsed.usage.prompt_tokens,
          completionTokens: parsed.usage.completion_tokens,
          totalTokens: parsed.usage.total_tokens,
        };
      }
    } catch {
      // Skip malformed chunk
    }
  });

  sendSseEvent(res, {
    type: 'done',
    usage: { ...usage, latencyMs: Date.now() - ctx.startedAt },
  });
  res.end();
}

async function streamAnthropic(res: Response, ctx: StreamContext) {
  const baseStripped = stripKnownEndpointSuffix(ctx.baseUrl);
  const endpoint = ctx.baseUrl.endsWith('/messages') ? ctx.baseUrl : `${baseStripped}/messages`;
  const systemText = ctx.messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');

  const body: Record<string, unknown> = {
    model: ctx.model,
    max_tokens: ctx.maxTokens ?? 4096,
    temperature: ctx.temperature,
    stream: true,
    messages: toAnthropicMessages(ctx.messages),
  };
  if (systemText) {
    body.system = systemText;
  }

  const upstream = await safeFetchExternal(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': ctx.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(body),
    signal: ctx.signal,
  });

  if (!upstream.ok || !upstream.body) {
    const errText = await upstream.text().catch(() => '');
    throw new Error(sanitizeUpstreamError(upstream.status, errText, ctx.apiKey));
  }

  let promptTokens: number | undefined;
  let completionTokens: number | undefined;

  await readSseLines(upstream.body, (data) => {
    try {
      const evt = JSON.parse(data) as {
        type?: string;
        delta?: { type?: string; text?: string; thinking?: string };
        message?: { usage?: { input_tokens?: number } };
        usage?: { output_tokens?: number };
      };
      if (evt.type === 'message_start' && evt.message?.usage?.input_tokens !== undefined) {
        promptTokens = evt.message.usage.input_tokens;
      } else if (evt.type === 'content_block_delta') {
        if (evt.delta?.type === 'text_delta' && evt.delta.text) {
          sendSseEvent(res, { type: 'delta', content: evt.delta.text });
        } else if (evt.delta?.type === 'thinking_delta' && evt.delta.thinking) {
          sendSseEvent(res, { type: 'reasoning', content: evt.delta.thinking });
        }
      } else if (evt.type === 'message_delta' && evt.usage?.output_tokens !== undefined) {
        completionTokens = evt.usage.output_tokens;
      }
    } catch {
      // Ignore parse errors on keepalive
    }
  });

  sendSseEvent(res, {
    type: 'done',
    usage: {
      promptTokens,
      completionTokens,
      totalTokens:
        promptTokens !== undefined && completionTokens !== undefined
          ? promptTokens + completionTokens
          : undefined,
      latencyMs: Date.now() - ctx.startedAt,
    },
  });
  res.end();
}

async function streamGeminiNative(res: Response, ctx: StreamContext) {
  const baseStripped = stripKnownEndpointSuffix(ctx.baseUrl);
  const geminiBase = /\/v1(beta)?$/i.test(baseStripped)
    ? baseStripped
    : `${baseStripped}/v1beta`;
  const modelPath = encodeURIComponent(ctx.model.replace(/^models\//, ''));
  const endpoint = `${geminiBase}/models/${modelPath}:streamGenerateContent?alt=sse`;

  const systemText = ctx.messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');

  const generationConfig: Record<string, unknown> = {};
  if (!isGemini4Model(ctx.model)) {
    generationConfig.temperature = ctx.temperature;
  }
  if (ctx.maxTokens) {
    generationConfig.maxOutputTokens = ctx.maxTokens;
  }

  const body: Record<string, unknown> = {
    contents: toGeminiContents(ctx.messages),
    ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
  };
  if (systemText) {
    body.systemInstruction = { parts: [{ text: systemText }] };
  }

  const upstream = await safeFetchExternal(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': ctx.apiKey,
    },
    body: JSON.stringify(body),
    signal: ctx.signal,
  });

  if (!upstream.ok || !upstream.body) {
    const errText = await upstream.text().catch(() => '');
    throw new Error(sanitizeUpstreamError(upstream.status, errText, ctx.apiKey));
  }

  let promptTokens: number | undefined;
  let completionTokens: number | undefined;
  let totalTokens: number | undefined;

  await readSseLines(upstream.body, (data) => {
    try {
      const parsed = JSON.parse(data) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          totalTokenCount?: number;
        };
      };
      const parts = parsed.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        if (part.text) {
          sendSseEvent(res, { type: 'delta', content: part.text });
        }
      }
      if (parsed.usageMetadata) {
        promptTokens = parsed.usageMetadata.promptTokenCount;
        completionTokens = parsed.usageMetadata.candidatesTokenCount;
        totalTokens = parsed.usageMetadata.totalTokenCount;
      }
    } catch {
      // Ignore partial frames
    }
  });

  sendSseEvent(res, {
    type: 'done',
    usage: {
      promptTokens,
      completionTokens,
      totalTokens,
      latencyMs: Date.now() - ctx.startedAt,
    },
  });
  res.end();
}
