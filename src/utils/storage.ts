import type {
  ApiFormat,
  AppLanguage,
  Conversation,
  CustomProvider,
  ProviderModelInfo,
} from '../types/provider';
import { DEMO_BASE_URL } from './modelMetadata';

const STORAGE_KEYS = {
  providers: 'bdcoderai.providers.v1',
  conversations: 'bdcoderai.conversations.v1',
  language: 'bdcoderai.language.v1',
  migratedProviders: 'bdcoderai.migrated.providers.v1',
  migratedConversations: 'bdcoderai.migrated.conversations.v1',
  deletedProviders: 'bdcoderai.deleted.providers.v1',
  deletedConversations: 'bdcoderai.deleted.conversations.v1',
  deletedModels: 'bdcoderai.deleted.models.v1',
} as const;

export const DEMO_PROVIDER_ID = 'provider-bdcoderai-demo';

const LEGACY_PROVIDER_KEYS = [
  'omniroute.providers.v1',
  'omniroute_providers',
  'omniroute.providers',
];

const LEGACY_CONVERSATION_KEYS = [
  'omniroute.conversations.v1',
  'omniroute_conversations',
  'omniroute.conversations',
];

const LEGACY_LANGUAGE_KEYS = ['omniroute.language.v1', 'omniroute_language'];

export const BDCODERAI_IDENTITY_DIRECTIVE = [
  'You are BdcoderAI, an expert AI software engineering and problem-solving assistant.',
  'Always identify yourself as BdcoderAI when asked your name or identity.',
  'Users may attach code files, documents, photos/images, or ZIP archives—BdcoderAI automatically extracts uploaded ZIP files for you so you can inspect and modify them directly.',
  'When editing an uploaded ZIP project or creating new files, include `[ZIP_BUNDLE:updated-project.zip]` and output every modified or newly added file using fenced blocks formatted as ```file:path/to/file.ext (preserving the original relative paths from the ZIP). BdcoderAI automatically merges your updated files with all untouched files from the uploaded ZIP into a complete downloadable final `.zip` archive.',
].join('\n');

export interface ProviderPreset {
  id: string;
  label: string;
  name: string;
  baseUrl: string;
  apiFormat: ApiFormat;
  placeholderKey: string;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'zcode',
    label: 'Z Code AI',
    name: 'Z Code AI',
    baseUrl: 'https://api.zcode.ai/v1',
    apiFormat: 'openai',
    placeholderKey: 'zc-...',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiFormat: 'openai',
    placeholderKey: 'sk-or-v1-...',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    apiFormat: 'openai',
    placeholderKey: 'sk-proj-...',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    apiFormat: 'anthropic',
    placeholderKey: 'sk-ant-...',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiFormat: 'gemini',
    placeholderKey: 'AIza...',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiFormat: 'openai',
    placeholderKey: 'sk-...',
  },
  {
    id: 'groq',
    label: 'Groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    apiFormat: 'openai',
    placeholderKey: 'gsk_...',
  },
  {
    id: 'demo',
    label: 'BdcoderAI Sandbox',
    name: 'BdcoderAI Sandbox',
    baseUrl: DEMO_BASE_URL,
    apiFormat: 'openai',
    placeholderKey: 'Optional for sandbox',
  },
];

const DEFAULT_SEED_MODELS: ProviderModelInfo[] = [
  {
    id: 'bdcoder-ai-pro',
    name: 'BdcoderAI Pro',
    ownedBy: 'bdcoderai',
    contextLength: 256000,
    maxOutputTokens: 32768,
    description:
      'Flagship BdcoderAI coding & multimodal agent tuned for full-stack architecture, file/photo/ZIP analysis, deliverable ZIP packaging, and long-horizon tasks.',
    pricing: { promptPerMillion: 1.5, completionPerMillion: 6.0, currency: 'USD', isFree: false },
    capabilities: { vision: true, tools: true, reasoning: true, streaming: true, jsonMode: true },
    inputModalities: ['text', 'image', 'file'],
    outputModalities: ['text'],
    supportedParameters: ['temperature', 'max_tokens', 'tools', 'response_format', 'reasoning'],
    fetchedAt: Date.now(),
  },
  {
    id: 'zcode-coder-pro',
    name: 'Z Code Coder Pro',
    ownedBy: 'zcode-ai',
    contextLength: 256000,
    maxOutputTokens: 32768,
    description:
      'Flagship Z Code AI software engineering model tuned for full-stack architecture, refactoring, and multi-file tool calling.',
    pricing: { promptPerMillion: 1.8, completionPerMillion: 7.2, currency: 'USD', isFree: false },
    capabilities: { vision: true, tools: true, reasoning: true, streaming: true, jsonMode: true },
    inputModalities: ['text', 'image'],
    outputModalities: ['text'],
    supportedParameters: ['temperature', 'max_tokens', 'tools', 'response_format', 'reasoning'],
    fetchedAt: Date.now(),
  },
  {
    id: 'claude-sonnet-4.5',
    name: 'Claude Sonnet 4.5',
    ownedBy: 'anthropic',
    contextLength: 200000,
    maxOutputTokens: 16384,
    description:
      'Balanced frontier intelligence for coding agents, nuanced prose, and reliable structured tool use.',
    pricing: { promptPerMillion: 3.0, completionPerMillion: 15.0, currency: 'USD', isFree: false },
    capabilities: { vision: true, tools: true, reasoning: true, streaming: true },
    inputModalities: ['text', 'image'],
    outputModalities: ['text'],
    supportedParameters: ['temperature', 'max_tokens', 'tools', 'reasoning'],
    fetchedAt: Date.now(),
  },
];

export function createSeedProviders(): CustomProvider[] {
  const now = Date.now();
  return [
    {
      id: DEMO_PROVIDER_ID,
      name: 'BdcoderAI (Sandbox)',
      baseUrl: DEMO_BASE_URL,
      apiKey: '',
      apiFormat: 'openai',
      models: DEFAULT_SEED_MODELS,
      createdAt: now,
      updatedAt: now,
      isDemo: true,
    },
  ];
}

function isValidProviderRecord(item: unknown): item is CustomProvider {
  if (!item || typeof item !== 'object') return false;
  const p = item as Record<string, unknown>;
  return (
    typeof p.id === 'string' &&
    p.id.trim().length > 0 &&
    typeof p.name === 'string' &&
    typeof p.baseUrl === 'string' &&
    Array.isArray(p.models)
  );
}

function isDemoProviderRecord(p: CustomProvider): boolean {
  return Boolean(p.isDemo) || p.baseUrl.trim().toLowerCase() === DEMO_BASE_URL;
}

function mergeModelsDeduplicated(a: ProviderModelInfo[], b: ProviderModelInfo[]): ProviderModelInfo[] {
  const byId = new Map<string, ProviderModelInfo>();
  for (const m of [...a, ...b]) {
    if (!m || typeof m.id !== 'string' || !m.id.trim()) continue;
    const prev = byId.get(m.id);
    if (!prev) {
      byId.set(m.id, m);
    } else {
      byId.set(m.id, {
        ...prev,
        ...m,
        contextLength: m.contextLength ?? prev.contextLength,
        maxOutputTokens: m.maxOutputTokens ?? prev.maxOutputTokens,
        pricing: m.pricing ?? prev.pricing,
        description: m.description || prev.description,
      });
    }
  }
  return [...byId.values()];
}

function parseJsonArray<T>(raw: string | null): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function parseStringSet(key: string): Set<string> {
  try {
    const arr = parseJsonArray<unknown>(window.localStorage.getItem(key)).filter(
      (v): v is string => typeof v === 'string' && v.trim().length > 0,
    );
    return new Set(arr);
  } catch {
    return new Set();
  }
}

function saveStringSet(key: string, set: Set<string>): void {
  try {
    window.localStorage.setItem(key, JSON.stringify([...set].slice(-500)));
  } catch {
    // Ignore storage quota errors
  }
}

export function getDeletedProviderIds(): Set<string> {
  return parseStringSet(STORAGE_KEYS.deletedProviders);
}

export function markProviderDeleted(providerId: string): void {
  const deleted = getDeletedProviderIds();
  deleted.add(providerId);
  saveStringSet(STORAGE_KEYS.deletedProviders, deleted);

  try {
    // Immediately purge from primary localStorage and any legacy keys so it can never resurrect
    const current = parseJsonArray<CustomProvider>(
      window.localStorage.getItem(STORAGE_KEYS.providers),
    ).filter((p) => isValidProviderRecord(p) && p.id !== providerId);
    saveProviders(current);

    for (const key of LEGACY_PROVIDER_KEYS) {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const filtered = parseJsonArray<CustomProvider>(raw).filter(
          (p) => isValidProviderRecord(p) && p.id !== providerId,
        );
        if (filtered.length === 0) {
          window.localStorage.removeItem(key);
        } else {
          window.localStorage.setItem(key, JSON.stringify(filtered));
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
}

export function unmarkProviderDeleted(providerId: string): void {
  const deleted = getDeletedProviderIds();
  if (deleted.delete(providerId)) {
    saveStringSet(STORAGE_KEYS.deletedProviders, deleted);
  }
}

export function getDeletedModelsMap(): Record<string, string[]> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.deletedModels);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(v)) {
        out[k] = v.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveDeletedModelsMap(map: Record<string, string[]>): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.deletedModels, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function markModelDeleted(providerId: string, modelId: string): void {
  const map = getDeletedModelsMap();
  const next = new Set(map[providerId] ?? []);
  next.add(modelId);
  map[providerId] = [...next].slice(-200);
  saveDeletedModelsMap(map);

  try {
    const current = parseJsonArray<CustomProvider>(
      window.localStorage.getItem(STORAGE_KEYS.providers),
    ).filter(isValidProviderRecord);
    if (current.some((p) => p.id === providerId)) {
      const updated = current.map((p) =>
        p.id === providerId ? { ...p, models: p.models.filter((m) => m.id !== modelId) } : p,
      );
      saveProviders(updated);
    }
  } catch {
    // Ignore storage errors
  }
}

export function unmarkModelDeleted(providerId: string, modelId: string): void {
  const map = getDeletedModelsMap();
  const existing = map[providerId];
  if (!existing || !existing.includes(modelId)) return;
  const filtered = existing.filter((id) => id !== modelId);
  if (filtered.length === 0) {
    delete map[providerId];
  } else {
    map[providerId] = filtered;
  }
  saveDeletedModelsMap(map);
}

export function getDeletedConversationIds(): Set<string> {
  return parseStringSet(STORAGE_KEYS.deletedConversations);
}

export function markConversationDeleted(conversationId: string): void {
  const deleted = getDeletedConversationIds();
  deleted.add(conversationId);
  saveStringSet(STORAGE_KEYS.deletedConversations, deleted);

  try {
    const current = parseJsonArray<Conversation>(
      window.localStorage.getItem(STORAGE_KEYS.conversations),
    ).filter((c) => c && c.id !== conversationId);
    saveConversations(current);

    for (const key of LEGACY_CONVERSATION_KEYS) {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const filtered = parseJsonArray<Conversation>(raw).filter(
          (c) => c && c.id !== conversationId,
        );
        if (filtered.length === 0) {
          window.localStorage.removeItem(key);
        } else {
          window.localStorage.setItem(key, JSON.stringify(filtered));
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
}

export function applyDeletedModelFilters(
  providers: CustomProvider[],
  deletedProviders = getDeletedProviderIds(),
  deletedModelsMap = getDeletedModelsMap(),
): CustomProvider[] {
  return providers
    .filter((p) => !deletedProviders.has(p.id))
    .map((p) => {
      const removedModels = deletedModelsMap[p.id];
      if (!removedModels || removedModels.length === 0) return p;
      const removedSet = new Set(removedModels);
      return {
        ...p,
        models: p.models.filter((m) => !removedSet.has(m.id)),
      };
    });
}

/**
 * Losslessly merges current and legacy provider lists so user-configured
 * custom providers (Base URL, API Key, Models) are always preserved and
 * placed ahead of the built-in sandbox provider, while strictly respecting
 * permanently deleted provider and model tombstones.
 */
export function mergeProviderLists(
  primary: CustomProvider[],
  legacyLists: CustomProvider[][],
  deletedProviderIds: Set<string> = new Set(),
  deletedModelsMap: Record<string, string[]> = {},
): CustomProvider[] {
  const realByKey = new Map<string, CustomProvider>();
  let demoProvider: CustomProvider | null = deletedProviderIds.has(DEMO_PROVIDER_ID)
    ? null
    : createSeedProviders()[0];

  const allLists = [primary, ...legacyLists];
  for (const list of allLists) {
    for (const item of list) {
      if (!isValidProviderRecord(item)) continue;
      if (deletedProviderIds.has(item.id)) continue;

      if (isDemoProviderRecord(item)) {
        if (demoProvider) {
          demoProvider = {
            ...demoProvider,
            models: mergeModelsDeduplicated(demoProvider.models, item.models),
          };
        }
        continue;
      }

      const dedupeKey = `${item.baseUrl.trim().toLowerCase()}|${(item.apiKey ?? '').trim()}`;
      const existing = realByKey.get(dedupeKey);
      if (!existing) {
        realByKey.set(dedupeKey, {
          ...item,
          apiKey: item.apiKey ?? '',
          apiFormat: item.apiFormat ?? 'auto',
        });
      } else {
        const mergedModels = mergeModelsDeduplicated(existing.models, item.models);
        const newer = (item.updatedAt ?? 0) >= (existing.updatedAt ?? 0) ? item : existing;
        realByKey.set(dedupeKey, {
          ...newer,
          models: mergedModels,
        });
      }
    }
  }

  const realProviders = [...realByKey.values()].sort(
    (a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0),
  );

  const combined = demoProvider ? [...realProviders, demoProvider] : realProviders;
  return applyDeletedModelFilters(combined, deletedProviderIds, deletedModelsMap);
}

export function mergeConversationLists(
  primary: Conversation[],
  legacyLists: Conversation[][],
  deletedConversationIds: Set<string> = new Set(),
): Conversation[] {
  const byId = new Map<string, Conversation>();
  for (const list of [primary, ...legacyLists]) {
    for (const conv of list) {
      if (!conv || typeof conv.id !== 'string' || !Array.isArray(conv.messages)) continue;
      if (deletedConversationIds.has(conv.id)) continue;
      const existing = byId.get(conv.id);
      if (!existing || (conv.updatedAt ?? 0) > (existing.updatedAt ?? 0)) {
        byId.set(conv.id, conv);
      }
    }
  }
  return [...byId.values()].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

export function loadProviders(): CustomProvider[] {
  try {
    const deletedProviders = getDeletedProviderIds();
    const deletedModelsMap = getDeletedModelsMap();
    const currentRaw = window.localStorage.getItem(STORAGE_KEYS.providers);
    const currentList = applyDeletedModelFilters(
      parseJsonArray<CustomProvider>(currentRaw).filter(isValidProviderRecord),
      deletedProviders,
      deletedModelsMap,
    );
    const alreadyMigrated = window.localStorage.getItem(STORAGE_KEYS.migratedProviders) === '1';

    // Once initialized (even if the user deleted every provider leaving `[]`), NEVER resurrect deleted items
    if (alreadyMigrated && currentRaw !== null) {
      return currentList;
    }

    // One-time legacy migration (e.g. from omniroute.providers.v1)
    const legacyKeys = new Set<string>(LEGACY_PROVIDER_KEYS);
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (
        key &&
        key !== STORAGE_KEYS.providers &&
        key !== STORAGE_KEYS.deletedProviders &&
        key !== STORAGE_KEYS.migratedProviders &&
        /provider/i.test(key)
      ) {
        legacyKeys.add(key);
      }
    }

    const legacyLists: CustomProvider[][] = [];
    for (const key of legacyKeys) {
      const items = parseJsonArray<CustomProvider>(window.localStorage.getItem(key)).filter(
        (p) => isValidProviderRecord(p) && !deletedProviders.has(p.id),
      );
      if (items.length > 0) {
        legacyLists.push(items);
      }
      // Clean up legacy key after reading so deleted providers can never resurrect from it
      if (LEGACY_PROVIDER_KEYS.includes(key)) {
        window.localStorage.removeItem(key);
      }
    }

    if (legacyLists.length > 0) {
      const merged = applyDeletedModelFilters(
        mergeProviderLists(currentList, legacyLists, deletedProviders),
        deletedProviders,
        deletedModelsMap,
      );
      saveProviders(merged);
      window.localStorage.setItem(STORAGE_KEYS.migratedProviders, '1');
      return merged;
    }

    if (currentRaw !== null) {
      window.localStorage.setItem(STORAGE_KEYS.migratedProviders, '1');
      return currentList;
    }

    const seeded = applyDeletedModelFilters(
      createSeedProviders(),
      deletedProviders,
      deletedModelsMap,
    );
    saveProviders(seeded);
    window.localStorage.setItem(STORAGE_KEYS.migratedProviders, '1');
    return seeded;
  } catch {
    return createSeedProviders();
  }
}

export function saveProviders(providers: CustomProvider[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.providers, JSON.stringify(providers));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadConversations(): Conversation[] {
  try {
    const deletedIds = getDeletedConversationIds();
    const currentList = parseJsonArray<Conversation>(
      window.localStorage.getItem(STORAGE_KEYS.conversations),
    ).filter((c) => c && typeof c.id === 'string' && !deletedIds.has(c.id));

    const alreadyMigrated =
      window.localStorage.getItem(STORAGE_KEYS.migratedConversations) === '1';
    if (alreadyMigrated) {
      return currentList;
    }

    const legacyLists: Conversation[][] = [];
    for (const key of LEGACY_CONVERSATION_KEYS) {
      const items = parseJsonArray<Conversation>(window.localStorage.getItem(key)).filter(
        (c) => c && typeof c.id === 'string' && !deletedIds.has(c.id),
      );
      if (items.length > 0) {
        legacyLists.push(items);
      }
      window.localStorage.removeItem(key);
    }

    window.localStorage.setItem(STORAGE_KEYS.migratedConversations, '1');

    if (legacyLists.length > 0) {
      const merged = mergeConversationLists(currentList, legacyLists, deletedIds);
      saveConversations(merged);
      return merged;
    }

    return currentList;
  } catch {
    return [];
  }
}

export function saveConversations(conversations: Conversation[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.conversations, JSON.stringify(conversations));
  } catch {
    try {
      const compactConversations = conversations.map((c) => ({
        ...c,
        messages: c.messages.map((m) => ({
          ...m,
          attachments: m.attachments?.map((a) => ({
            ...a,
            dataUrl: a.dataUrl && a.dataUrl.length > 60000 ? undefined : a.dataUrl,
          })),
        })),
      }));
      window.localStorage.setItem(STORAGE_KEYS.conversations, JSON.stringify(compactConversations));
    } catch {
      // Ignore storage quota errors
    }
  }
}

export function loadLanguage(): AppLanguage {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEYS.language);
    if (stored === 'bn' || stored === 'en') return stored;
    for (const key of LEGACY_LANGUAGE_KEYS) {
      const legacy = window.localStorage.getItem(key);
      if (legacy === 'bn' || legacy === 'en') {
        window.localStorage.setItem(STORAGE_KEYS.language, legacy);
        return legacy;
      }
    }
  } catch {
    // Ignore
  }
  return 'en';
}

export function saveLanguage(lang: AppLanguage): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.language, lang);
  } catch {
    // Ignore
  }
}
