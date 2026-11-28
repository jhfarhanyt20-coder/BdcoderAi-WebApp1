export type ApiFormat = 'auto' | 'openai' | 'anthropic' | 'gemini';

export type AppLanguage = 'en' | 'bn';

export interface ModelPricing {
  promptPerMillion?: number;
  completionPerMillion?: number;
  currency?: string;
  isFree?: boolean;
}

export interface ModelCapabilities {
  vision?: boolean;
  tools?: boolean;
  reasoning?: boolean;
  streaming?: boolean;
  jsonMode?: boolean;
  audio?: boolean;
}

export interface ProviderModelInfo {
  id: string;
  name: string;
  ownedBy?: string;
  description?: string;
  contextLength?: number;
  maxOutputTokens?: number;
  pricing?: ModelPricing;
  capabilities?: ModelCapabilities;
  inputModalities?: string[];
  outputModalities?: string[];
  supportedParameters?: string[];
  created?: number;
  fetchedAt?: number;
  raw?: Record<string, unknown>;
}

export interface CustomProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  apiFormat: ApiFormat;
  models: ProviderModelInfo[];
  createdAt: number;
  updatedAt: number;
  isDemo?: boolean;
}

export type AttachmentKind = 'image' | 'zip' | 'text' | 'file';

export interface ZipEntryPreview {
  path: string;
  size: number;
  textContent?: string;
  /** Base64 payload for small binary assets inside uploaded ZIPs so they survive into merged final ZIPs */
  base64Data?: string;
}

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: AttachmentKind;
  /** Base64 data URL for images so vision-capable models and UI thumbnails can render them */
  dataUrl?: string;
  /** Extracted text content for code/text/document files */
  textContent?: string;
  /** Extracted file list & text snippets for ZIP uploads */
  zipEntries?: ZipEntryPreview[];
  /** Number of junk/build files skipped during ZIP auto-extraction (e.g. node_modules, .git) */
  skippedCount?: number;
  truncated?: boolean;
}

export interface DeliverableFile {
  path: string;
  content: string;
  language?: string;
  /** True when content is base64-encoded binary data carried over from an uploaded ZIP */
  isBase64?: boolean;
}

export interface CompactionMeta {
  reason: 'auto' | 'manual';
  source: 'llm' | 'fallback';
  beforeTokens: number;
  afterTokens: number;
  summarizedCount: number;
  summaryModel?: string;
  warning?: string;
  compactedAt: number;
  displayAfter: number;
}

export interface CompactionArchive {
  id: string;
  at: number;
  reason: 'auto' | 'manual';
  source: 'llm' | 'fallback';
  beforeTokens: number;
  afterTokens: number;
  summary: string;
  messageCount: number;
  summaryModel?: string;
}

export interface MessageUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  latencyMs?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  reasoning?: string;
  attachments?: ChatAttachment[];
  deliverables?: DeliverableFile[];
  zipBundleName?: string;
  /** True when this message is an OpenCode-style compaction checkpoint summary */
  isCheckpoint?: boolean;
  compactionMeta?: CompactionMeta;
  modelId?: string;
  providerName?: string;
  createdAt: number;
  usage?: MessageUsage;
  error?: string;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  selectedProviderId?: string;
  selectedModelId?: string;
  systemPrompt?: string;
  temperature: number;
  maxTokens?: number;
  compactions?: number;
  compactedSummary?: string;
  compactionArchives?: CompactionArchive[];
  lastMeasuredInputTokens?: number;
  createdAt: number;
  updatedAt: number;
}

export interface ActiveModelSelection {
  provider: CustomProvider;
  model: ProviderModelInfo;
}
