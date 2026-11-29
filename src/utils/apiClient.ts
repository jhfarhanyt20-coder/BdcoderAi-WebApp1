import type {
  ApiFormat,
  ChatAttachment,
  MessageUsage,
  ProviderModelInfo,
} from '../types/provider';

export interface FetchProviderModelsResponse {
  models: ProviderModelInfo[];
  resolvedFormat: Exclude<ApiFormat, 'auto'>;
  endpointUsed: string;
}

export async function fetchProviderModels(params: {
  baseUrl: string;
  apiKey: string;
  apiFormat: ApiFormat;
  signal?: AbortSignal;
}): Promise<FetchProviderModelsResponse> {
  const response = await fetch('/api/proxy/models', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      baseUrl: params.baseUrl,
      apiKey: params.apiKey,
      apiFormat: params.apiFormat,
    }),
    signal: params.signal,
  });

  const payload = (await response.json().catch(() => ({}))) as {
    error?: string;
    models?: ProviderModelInfo[];
    resolvedFormat?: Exclude<ApiFormat, 'auto'>;
    endpointUsed?: string;
  };

  if (!response.ok) {
    throw new Error(payload.error || `Provider responded with HTTP ${response.status}`);
  }

  return {
    models: Array.isArray(payload.models) ? payload.models : [],
    resolvedFormat: payload.resolvedFormat ?? 'openai',
    endpointUsed: payload.endpointUsed ?? '',
  };
}

export interface FetchSingleModelInfoResponse {
  model: ProviderModelInfo;
  resolvedFormat: Exclude<ApiFormat, 'auto'>;
  endpointUsed: string;
}

export async function fetchSingleModelInfo(params: {
  baseUrl: string;
  apiKey: string;
  apiFormat: ApiFormat;
  modelId: string;
  signal?: AbortSignal;
}): Promise<FetchSingleModelInfoResponse> {
  const response = await fetch('/api/proxy/model-info', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      baseUrl: params.baseUrl,
      apiKey: params.apiKey,
      apiFormat: params.apiFormat,
      modelId: params.modelId,
    }),
    signal: params.signal,
  });

  const payload = (await response.json().catch(() => ({}))) as {
    error?: string;
    model?: ProviderModelInfo;
    resolvedFormat?: Exclude<ApiFormat, 'auto'>;
    endpointUsed?: string;
  };

  if (!response.ok || !payload.model) {
    throw new Error(payload.error || `Provider responded with HTTP ${response.status}`);
  }

  return {
    model: payload.model,
    resolvedFormat: payload.resolvedFormat ?? 'openai',
    endpointUsed: payload.endpointUsed ?? '',
  };
}

export interface VerifiedWorkingModelsResponse {
  configured: boolean;
  workingModels: ProviderModelInfo[];
  failedModels: Array<{ id: string; reason: string }>;
  testedCount: number;
  checkedAt: number;
}

export async function fetchServerGeminiWorkingModels(
  refresh = false,
): Promise<VerifiedWorkingModelsResponse> {
  const response = await fetch(`/api/gemini/working-models${refresh ? '?refresh=1' : ''}`);
  const payload = (await response.json().catch(() => ({}))) as Partial<VerifiedWorkingModelsResponse> & {
    error?: string;
  };
  if (!response.ok) {
    throw new Error(payload.error || `Request failed with HTTP ${response.status}`);
  }
  return {
    configured: Boolean(payload.configured),
    workingModels: Array.isArray(payload.workingModels) ? payload.workingModels : [],
    failedModels: Array.isArray(payload.failedModels) ? payload.failedModels : [],
    testedCount: typeof payload.testedCount === 'number' ? payload.testedCount : 0,
    checkedAt: typeof payload.checkedAt === 'number' ? payload.checkedAt : Date.now(),
  };
}

export async function verifyProviderWorkingModels(params: {
  baseUrl: string;
  apiKey: string;
  apiFormat: ApiFormat;
}): Promise<VerifiedWorkingModelsResponse> {
  const response = await fetch('/api/proxy/verify-models', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = (await response.json().catch(() => ({}))) as Partial<VerifiedWorkingModelsResponse> & {
    error?: string;
  };
  if (!response.ok) {
    throw new Error(payload.error || `Request failed with HTTP ${response.status}`);
  }
  return {
    configured: Boolean(payload.configured),
    workingModels: Array.isArray(payload.workingModels) ? payload.workingModels : [],
    failedModels: Array.isArray(payload.failedModels) ? payload.failedModels : [],
    testedCount: typeof payload.testedCount === 'number' ? payload.testedCount : 0,
    checkedAt: typeof payload.checkedAt === 'number' ? payload.checkedAt : Date.now(),
  };
}

export interface StreamChatCallbacks {
  onDelta: (text: string) => void;
  onReasoning?: (text: string) => void;
  onDone: (usage?: MessageUsage) => void;
  onError: (message: string) => void;
}

export async function streamProviderChat(
  params: {
    baseUrl: string;
    apiKey: string;
    apiFormat: ApiFormat;
    providerName: string;
    model: string;
    messages: Array<{
      role: 'system' | 'user' | 'assistant';
      content: string;
      attachments?: ChatAttachment[];
    }>;
    temperature: number;
    maxTokens?: number;
    signal?: AbortSignal;
  },
  callbacks: StreamChatCallbacks,
): Promise<void> {
  const response = await fetch('/api/proxy/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      baseUrl: params.baseUrl,
      apiKey: params.apiKey,
      apiFormat: params.apiFormat,
      providerName: params.providerName,
      model: params.model,
      messages: params.messages,
      temperature: params.temperature,
      maxTokens: params.maxTokens,
    }),
    signal: params.signal,
  });

  if (!response.ok) {
    const errPayload = (await response.json().catch(() => ({}))) as { error?: string };
    callbacks.onError(errPayload.error || `Request failed with HTTP ${response.status}`);
    return;
  }

  if (!response.body) {
    callbacks.onError('Empty response stream from server.');
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;

  const processLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const raw = trimmed.slice(5).trim();
    if (!raw) return;

    try {
      const evt = JSON.parse(raw) as {
        type?: string;
        content?: string;
        error?: string;
        usage?: MessageUsage;
      };
      if (evt.type === 'delta' && evt.content) {
        callbacks.onDelta(evt.content);
      } else if (evt.type === 'reasoning' && evt.content) {
        callbacks.onReasoning?.(evt.content);
      } else if (evt.type === 'error') {
        finished = true;
        callbacks.onError(evt.error || 'Provider returned an error.');
      } else if (evt.type === 'done') {
        finished = true;
        callbacks.onDone(evt.usage);
      }
    } catch {
      // Ignore partial JSON frames
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let idx = buffer.indexOf('\n');
    while (idx !== -1) {
      processLine(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 1);
      idx = buffer.indexOf('\n');
    }
  }

  if (buffer.trim()) {
    processLine(buffer);
  }

  if (!finished) {
    callbacks.onDone();
  }
}
