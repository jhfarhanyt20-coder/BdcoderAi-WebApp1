import type {
  ApiFormat,
  ModelCapabilities,
  ModelPricing,
  ProviderModelInfo,
} from '../types/provider';

export interface ProviderFormDraft {
  name: string;
  baseUrl: string;
  apiKey: string;
  apiFormat: ApiFormat;
}

export interface ProviderValidationResult {
  valid: boolean;
  errors: {
    name?: string;
    baseUrl?: string;
    apiKey?: string;
  };
}

export const DEMO_BASE_URL = 'demo://zcode-sandbox';
export const GEMINI_MANAGED_BASE_URL = 'gemini://server-managed';

export function isDemoBaseUrl(baseUrl: string): boolean {
  return baseUrl.trim().toLowerCase() === DEMO_BASE_URL;
}

export function isManagedGeminiBaseUrl(baseUrl: string): boolean {
  return baseUrl.trim().toLowerCase() === GEMINI_MANAGED_BASE_URL;
}

export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (isDemoBaseUrl(trimmed)) return DEMO_BASE_URL;
  if (isManagedGeminiBaseUrl(trimmed)) return GEMINI_MANAGED_BASE_URL;
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const withScheme = !hasScheme && trimmed.includes('.') ? `https://${trimmed}` : trimmed;
  return withScheme.replace(/\/+$/, '');
}

/**
 * Strips accidental endpoint suffixes (/chat/completions, /completions, /messages, /responses, /models)
 * when a user pastes a full request URL instead of the provider Base URL.
 */
export function stripKnownEndpointSuffix(baseUrl: string): string {
  return baseUrl
    .replace(/\/+$/, '')
    .replace(/\/(chat\/completions|completions|messages|responses|models)$/i, '');
}

export function validateProviderDraft(draft: ProviderFormDraft): ProviderValidationResult {
  const errors: ProviderValidationResult['errors'] = {};
  const name = draft.name.trim();
  const rawBaseUrl = draft.baseUrl.trim();
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  const apiKey = draft.apiKey.trim();

  if (!name) {
    errors.name = 'Provider name is required.';
  } else if (name.length > 80) {
    errors.name = 'Provider name must be 80 characters or fewer.';
  }

  if (!rawBaseUrl) {
    errors.baseUrl = 'Base URL is required.';
  } else if (!isDemoBaseUrl(baseUrl) && !isManagedGeminiBaseUrl(baseUrl)) {
    try {
      const parsed = new URL(baseUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        errors.baseUrl = 'Base URL must start with https:// (or use demo://zcode-sandbox).';
      } else if (!parsed.hostname) {
        errors.baseUrl = 'Base URL must include a valid host.';
      }
    } catch {
      errors.baseUrl = 'Enter a valid URL such as https://api.zcode.ai/v1';
    }
  }

  if (!apiKey && !isDemoBaseUrl(baseUrl) && !isManagedGeminiBaseUrl(baseUrl)) {
    errors.apiKey = 'API key is required for external providers.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

function toFiniteNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function parsePricePerMillion(rawValue: unknown): number | undefined {
  const num = toFiniteNumber(rawValue);
  if (num === undefined || num < 0) return undefined;
  // OpenRouter & LiteLLM return price per single token (e.g. "0.0000025"), while some APIs return per-1M (e.g. 2.5)
  if (num === 0) return 0;
  if (num < 0.01) {
    return Number((num * 1_000_000).toPrecision(4));
  }
  return Number(num.toPrecision(4));
}

function inferCapabilitiesFromMetadata(
  id: string,
  raw: Record<string, unknown>,
  inputModalities?: string[],
  supportedParameters?: string[],
): ModelCapabilities {
  const lower = id.toLowerCase();
  const explicitCaps =
    raw.capabilities && typeof raw.capabilities === 'object'
      ? (raw.capabilities as Record<string, unknown>)
      : undefined;

  const hasVision =
    Boolean(explicitCaps?.vision) ||
    Boolean(raw.supports_vision) ||
    Boolean(raw.vision) ||
    Boolean(inputModalities?.some((m) => m.toLowerCase().includes('image'))) ||
    /(gpt-4o|gpt-4\.1|gpt-5|claude-3|claude-4|claude-sonnet|claude-opus|gemini-1\.5|gemini-2|gemini-3|qwen.*vl|glm-4\.5v|glm-4v|vision|omni)/i.test(
      lower,
    );

  const hasTools =
    Boolean(explicitCaps?.tools) ||
    Boolean(raw.supports_function_calling) ||
    Boolean(raw.supports_tools) ||
    Boolean(raw.tool_call) ||
    Boolean(supportedParameters?.some((p) => p === 'tools' || p === 'tool_choice' || p === 'functions')) ||
    /(gpt-4|gpt-5|o3|o4|claude|gemini|deepseek|zcode|glm-4|glm-5|qwen|llama-3|llama-4|mistral|kimi|minimax)/i.test(
      lower,
    );

  const hasReasoning =
    Boolean(explicitCaps?.reasoning) ||
    Boolean(raw.supports_reasoning) ||
    Boolean(raw.reasoning) ||
    Boolean(supportedParameters?.some((p) => p === 'reasoning' || p === 'include_reasoning')) ||
    /(^|[-_/])(o1|o3|o4|r1|reasoner|thinking|qwq|opus|sonnet-4|gemini-2\.5|gemini-3|zcode-reason|glm-4\.7|glm-5)/i.test(
      lower,
    );

  const hasJson =
    Boolean(explicitCaps?.jsonMode) ||
    Boolean(raw.supports_response_schema) ||
    Boolean(supportedParameters?.some((p) => p === 'response_format' || p === 'structured_outputs'));

  const hasAudio =
    Boolean(explicitCaps?.audio) ||
    Boolean(inputModalities?.some((m) => m.toLowerCase().includes('audio')));

  return {
    vision: hasVision,
    tools: hasTools,
    reasoning: hasReasoning,
    streaming: explicitCaps?.streaming !== undefined ? Boolean(explicitCaps.streaming) : true,
    jsonMode: hasJson,
    audio: hasAudio,
  };
}

function extractPricing(raw: Record<string, unknown>): ModelPricing | undefined {
  const pricingObj =
    raw.pricing && typeof raw.pricing === 'object'
      ? (raw.pricing as Record<string, unknown>)
      : raw.cost && typeof raw.cost === 'object'
        ? (raw.cost as Record<string, unknown>)
        : undefined;

  const promptPerMillion =
    parsePricePerMillion(pricingObj?.promptPerMillion) ??
    parsePricePerMillion(pricingObj?.prompt) ??
    parsePricePerMillion(pricingObj?.input) ??
    parsePricePerMillion(raw.input_cost_per_token) ??
    parsePricePerMillion(raw.input_price);

  const completionPerMillion =
    parsePricePerMillion(pricingObj?.completionPerMillion) ??
    parsePricePerMillion(pricingObj?.completion) ??
    parsePricePerMillion(pricingObj?.output) ??
    parsePricePerMillion(raw.output_cost_per_token) ??
    parsePricePerMillion(raw.output_price);

  if (promptPerMillion === undefined && completionPerMillion === undefined) {
    return undefined;
  }

  return {
    promptPerMillion,
    completionPerMillion,
    currency: typeof pricingObj?.currency === 'string' ? pricingObj.currency : 'USD',
    isFree: (promptPerMillion ?? 0) === 0 && (completionPerMillion ?? 0) === 0,
  };
}

export function normalizeProviderModel(rawInput: unknown, now = Date.now()): ProviderModelInfo | null {
  if (typeof rawInput === 'string') {
    const id = rawInput.trim().replace(/^models\//, '');
    if (!id) return null;
    return {
      id,
      name: id,
      ownedBy: id.includes('/') ? id.split('/')[0] : undefined,
      capabilities: inferCapabilitiesFromMetadata(id, {}),
      fetchedAt: now,
    };
  }

  if (!rawInput || typeof rawInput !== 'object') return null;
  const raw = rawInput as Record<string, unknown>;

  let id = '';
  if (typeof raw.id === 'string' && raw.id.trim()) {
    id = raw.id.trim().replace(/^models\//, '');
  } else if (typeof raw.model_id === 'string' && raw.model_id.trim()) {
    id = raw.model_id.trim().replace(/^models\//, '');
  } else if (typeof raw.name === 'string' && raw.name.trim()) {
    // Gemini returns "models/gemini-2.5-flash"
    id = raw.name.trim().replace(/^models\//, '');
  } else if (typeof raw.model === 'string' && raw.model.trim()) {
    id = raw.model.trim().replace(/^models\//, '');
  }

  if (!id) return null;

  const displayName =
    (typeof raw.display_name === 'string' && raw.display_name.trim()) ||
    (typeof raw.displayName === 'string' && raw.displayName.trim()) ||
    (typeof raw.name === 'string' && !raw.name.startsWith('models/') && raw.name.trim()) ||
    id;

  const topProvider =
    raw.top_provider && typeof raw.top_provider === 'object'
      ? (raw.top_provider as Record<string, unknown>)
      : undefined;

  const architecture =
    raw.architecture && typeof raw.architecture === 'object'
      ? (raw.architecture as Record<string, unknown>)
      : undefined;

  const limitObj =
    raw.limit && typeof raw.limit === 'object'
      ? (raw.limit as Record<string, unknown>)
      : raw.limits && typeof raw.limits === 'object'
        ? (raw.limits as Record<string, unknown>)
        : undefined;

  const modalitiesObj =
    raw.modalities && typeof raw.modalities === 'object'
      ? (raw.modalities as Record<string, unknown>)
      : undefined;

  const contextLength =
    toFiniteNumber(raw.context_length) ??
    toFiniteNumber(raw.contextLength) ??
    toFiniteNumber(raw.context_window) ??
    toFiniteNumber(raw.contextWindow) ??
    toFiniteNumber(raw.max_context_length) ??
    toFiniteNumber(raw.max_model_len) ??
    toFiniteNumber(raw.max_input_tokens) ??
    toFiniteNumber(raw.inputTokenLimit) ??
    toFiniteNumber(raw.context_size) ??
    toFiniteNumber(limitObj?.context) ??
    toFiniteNumber(limitObj?.input) ??
    toFiniteNumber(topProvider?.context_length);

  const maxOutputTokens =
    toFiniteNumber(raw.max_output_tokens) ??
    toFiniteNumber(raw.maxOutputTokens) ??
    toFiniteNumber(raw.max_completion_tokens) ??
    toFiniteNumber(raw.outputTokenLimit) ??
    toFiniteNumber(limitObj?.output) ??
    toFiniteNumber(topProvider?.max_completion_tokens);

  const inputModalities = Array.isArray(raw.inputModalities)
    ? raw.inputModalities.filter((v): v is string => typeof v === 'string')
    : Array.isArray(architecture?.input_modalities)
      ? architecture.input_modalities.filter((v): v is string => typeof v === 'string')
      : Array.isArray(modalitiesObj?.input)
        ? modalitiesObj.input.filter((v): v is string => typeof v === 'string')
        : undefined;

  const outputModalities = Array.isArray(raw.outputModalities)
    ? raw.outputModalities.filter((v): v is string => typeof v === 'string')
    : Array.isArray(architecture?.output_modalities)
      ? architecture.output_modalities.filter((v): v is string => typeof v === 'string')
      : Array.isArray(modalitiesObj?.output)
        ? modalitiesObj.output.filter((v): v is string => typeof v === 'string')
        : undefined;

  const supportedParameters = Array.isArray(raw.supported_parameters)
    ? raw.supported_parameters.filter((v): v is string => typeof v === 'string')
    : Array.isArray(raw.supportedParameters)
      ? raw.supportedParameters.filter((v): v is string => typeof v === 'string')
      : undefined;

  const ownedBy =
    (typeof raw.owned_by === 'string' && raw.owned_by.trim()) ||
    (typeof raw.ownedBy === 'string' && raw.ownedBy.trim()) ||
    (typeof raw.provider === 'string' && raw.provider.trim()) ||
    (id.includes('/') ? id.split('/')[0] : undefined);

  const description =
    typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim()
      : undefined;

  const created =
    toFiniteNumber(raw.created) ??
    (typeof raw.created_at === 'string' && !Number.isNaN(Date.parse(raw.created_at))
      ? Math.floor(Date.parse(raw.created_at) / 1000)
      : undefined);

  const pricing = extractPricing(raw);
  const capabilities = inferCapabilitiesFromMetadata(id, raw, inputModalities, supportedParameters);

  return {
    id,
    name: displayName,
    ownedBy,
    description,
    contextLength,
    maxOutputTokens,
    pricing,
    capabilities,
    inputModalities,
    outputModalities,
    supportedParameters,
    created,
    fetchedAt: now,
    raw,
  };
}

export function extractModelsFromApiResponse(payload: unknown, now = Date.now()): ProviderModelInfo[] {
  let list: unknown[] = [];

  if (Array.isArray(payload)) {
    list = payload;
  } else if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.data)) {
      list = obj.data;
    } else if (Array.isArray(obj.models)) {
      list = obj.models;
    } else if (Array.isArray(obj.items)) {
      list = obj.items;
    } else if (Array.isArray(obj.list)) {
      list = obj.list;
    } else if (Array.isArray(obj.results)) {
      list = obj.results;
    } else if (Array.isArray(obj.result)) {
      list = obj.result;
    } else if (obj.data && typeof obj.data === 'object') {
      const nested = obj.data as Record<string, unknown>;
      if (Array.isArray(nested.data)) list = nested.data;
      else if (Array.isArray(nested.models)) list = nested.models;
      else if (Array.isArray(nested.items)) list = nested.items;
      else if (Array.isArray(nested.list)) list = nested.list;
    } else if (
      typeof obj.id === 'string' ||
      typeof obj.model_id === 'string' ||
      typeof obj.name === 'string'
    ) {
      // Single-model response from GET /models/:id
      list = [obj];
    }
  }

  const seen = new Set<string>();
  const normalized: ProviderModelInfo[] = [];

  for (const item of list) {
    const model = normalizeProviderModel(item, now);
    if (model && !seen.has(model.id)) {
      seen.add(model.id);
      normalized.push(model);
    }
  }

  return normalized;
}

function canonicalModelKey(id: string): string {
  const withoutPrefix = id.toLowerCase().replace(/^models\//, '');
  const tail = withoutPrefix.includes('/') ? withoutPrefix.split('/').slice(1).join('/') : withoutPrefix;
  // Strip trailing free/date tags like ":free", "-20250514", "-2024-11-20"
  return tail
    .replace(/:[a-z0-9_-]+$/i, '')
    .replace(/-(20\d{2}-?\d{2}-?\d{2}|latest|preview)$/i, '')
    .replace(/[._]/g, '-');
}

export function findCatalogMatch(
  modelId: string,
  catalog: ProviderModelInfo[],
): ProviderModelInfo | undefined {
  if (!modelId || catalog.length === 0) return undefined;
  const lower = modelId.toLowerCase().replace(/^models\//, '');
  const tail = lower.includes('/') ? lower.split('/').slice(1).join('/') : lower;

  // 1. Exact ID match
  const exact = catalog.find((c) => c.id.toLowerCase() === lower);
  if (exact) return exact;

  // 2. Exact suffix match (e.g. "gpt-4o" -> "openai/gpt-4o", "glm-4.7" -> "z-ai/glm-4.7")
  const suffix = catalog.find((c) => {
    const cLower = c.id.toLowerCase();
    const cTail = cLower.includes('/') ? cLower.split('/').slice(1).join('/') : cLower;
    return cTail === tail;
  });
  if (suffix) return suffix;

  // 3. Canonicalized match (e.g. "claude-sonnet-4-5-20250929" -> "anthropic/claude-sonnet-4.5")
  const targetCanon = canonicalModelKey(modelId);
  if (targetCanon.length < 3) return undefined;
  return catalog.find((c) => canonicalModelKey(c.id) === targetCanon);
}

/**
 * Merges reference catalog specs into a provider-fetched model WITHOUT overriding
 * any non-empty field already supplied by the user's own provider.
 */
export function mergeModelMetadata(
  primary: ProviderModelInfo,
  enrichment?: ProviderModelInfo,
): ProviderModelInfo {
  if (!enrichment) return primary;

  return {
    ...primary,
    name: primary.name !== primary.id ? primary.name : enrichment.name || primary.name,
    ownedBy: primary.ownedBy || enrichment.ownedBy,
    description: primary.description || enrichment.description,
    contextLength: primary.contextLength ?? enrichment.contextLength,
    maxOutputTokens: primary.maxOutputTokens ?? enrichment.maxOutputTokens,
    pricing: primary.pricing ?? enrichment.pricing,
    inputModalities:
      primary.inputModalities && primary.inputModalities.length > 0
        ? primary.inputModalities
        : enrichment.inputModalities,
    outputModalities:
      primary.outputModalities && primary.outputModalities.length > 0
        ? primary.outputModalities
        : enrichment.outputModalities,
    supportedParameters:
      primary.supportedParameters && primary.supportedParameters.length > 0
        ? primary.supportedParameters
        : enrichment.supportedParameters,
    capabilities: {
      vision: Boolean(primary.capabilities?.vision || enrichment.capabilities?.vision),
      tools: Boolean(primary.capabilities?.tools || enrichment.capabilities?.tools),
      reasoning: Boolean(primary.capabilities?.reasoning || enrichment.capabilities?.reasoning),
      streaming: primary.capabilities?.streaming ?? enrichment.capabilities?.streaming ?? true,
      jsonMode: Boolean(primary.capabilities?.jsonMode || enrichment.capabilities?.jsonMode),
      audio: Boolean(primary.capabilities?.audio || enrichment.capabilities?.audio),
    },
  };
}

/**
 * Smart search for models as soon as the user types the first character.
 * Ranks exact prefix matches on model ID or display name first,
 * followed by segment/token boundary matches (e.g. "openai/gpt-4o" when typing "g"),
 * followed by substring matches.
 */
export function filterAndRankModels(models: ProviderModelInfo[], query: string): ProviderModelInfo[] {
  const q = query.trim().toLowerCase();
  if (!q) return models;

  const scored: Array<{ model: ProviderModelInfo; score: number }> = [];

  for (const model of models) {
    const idLower = model.id.toLowerCase();
    const nameLower = model.name.toLowerCase();
    const ownerLower = (model.ownedBy ?? '').toLowerCase();

    // Also inspect the segment after "/" (e.g., "anthropic/claude-3.7-sonnet" -> "claude-3.7-sonnet")
    const slashSegment = idLower.includes('/') ? idLower.split('/').slice(1).join('/') : '';

    let score = 0;

    if (idLower === q || nameLower === q) {
      score = 1000;
    } else if (idLower.startsWith(q)) {
      score = 800;
    } else if (slashSegment.startsWith(q)) {
      score = 750;
    } else if (nameLower.startsWith(q)) {
      score = 700;
    } else {
      // Check word/delimiter boundaries like -, _, ., /, space
      const tokens = `${idLower} ${nameLower}`.split(/[-_./\s]+/).filter(Boolean);
      if (tokens.some((tok) => tok.startsWith(q))) {
        score = 500;
      } else if (idLower.includes(q)) {
        score = 300;
      } else if (nameLower.includes(q)) {
        score = 250;
      } else if (ownerLower.startsWith(q)) {
        score = 150;
      }
    }

    if (score > 0) {
      scored.push({ model, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.model.id.localeCompare(b.model.id);
  });

  return scored.map((entry) => entry.model);
}

export function formatTokenCount(tokens?: number): string | null {
  if (!tokens || tokens <= 0) return null;
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return `${Number.isInteger(m) ? m : Number(m.toFixed(1))}M`;
  }
  if (tokens >= 1_000) {
    if (tokens % 1_000 === 0) {
      return `${tokens / 1_000}K`;
    }
    // Preserve canonical power-of-two LLM token windows (e.g. 8192 -> 8K, 32768 -> 32K, 65536 -> 64K)
    if (tokens % 1024 === 0) {
      return `${tokens / 1024}K`;
    }
    return `${Math.round(tokens / 1_000)}K`;
  }
  return String(tokens);
}

export function formatPricingSummary(pricing?: ModelPricing): string | null {
  if (!pricing) return null;
  if (pricing.isFree) return 'Free';
  const input = pricing.promptPerMillion;
  const output = pricing.completionPerMillion;
  if (input === undefined && output === undefined) return null;

  const fmt = (n: number) => (n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);

  if (input !== undefined && output !== undefined) {
    return `${fmt(input)} / ${fmt(output)} per 1M`;
  }
  if (input !== undefined) return `${fmt(input)} in / 1M`;
  return `${fmt(output!)} out / 1M`;
}

export function getCapabilityLabels(capabilities?: ModelCapabilities): string[] {
  if (!capabilities) return [];
  const labels: string[] = [];
  if (capabilities.reasoning) labels.push('Reasoning');
  if (capabilities.vision) labels.push('Vision');
  if (capabilities.tools) labels.push('Tools');
  if (capabilities.jsonMode) labels.push('JSON');
  if (capabilities.audio) labels.push('Audio');
  return labels;
}

export function detectApiFormat(baseUrl: string, requestedFormat: ApiFormat): Exclude<ApiFormat, 'auto'> {
  if (requestedFormat !== 'auto') return requestedFormat;
  const lower = baseUrl.toLowerCase();
  if (lower.includes('anthropic.com')) return 'anthropic';
  if (lower.includes('generativelanguage.googleapis.com') && !lower.includes('/openai')) {
    return 'gemini';
  }
  return 'openai';
}
