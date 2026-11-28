import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_BASE_URL,
  detectApiFormat,
  extractModelsFromApiResponse,
  filterAndRankModels,
  findCatalogMatch,
  formatPricingSummary,
  formatTokenCount,
  getCapabilityLabels,
  mergeModelMetadata,
  normalizeBaseUrl,
  normalizeProviderModel,
  stripKnownEndpointSuffix,
  validateProviderDraft,
} from './modelMetadata';

test('normalizes OpenRouter / Z Code AI rich model metadata', () => {
  const model = normalizeProviderModel({
    id: 'zcode/zcode-coder-pro',
    name: 'Z Code Coder Pro',
    context_length: 256000,
    top_provider: { max_completion_tokens: 32768 },
    pricing: { prompt: '0.0000025', completion: '0.00001' },
    architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
    supported_parameters: ['tools', 'reasoning', 'response_format'],
    description: 'High-throughput coding model.',
  });

  assert.ok(model);
  assert.equal(model.id, 'zcode/zcode-coder-pro');
  assert.equal(model.name, 'Z Code Coder Pro');
  assert.equal(model.contextLength, 256000);
  assert.equal(model.maxOutputTokens, 32768);
  assert.equal(model.pricing?.promptPerMillion, 2.5);
  assert.equal(model.pricing?.completionPerMillion, 10);
  assert.equal(model.capabilities?.vision, true);
  assert.equal(model.capabilities?.tools, true);
  assert.equal(model.capabilities?.reasoning, true);
  assert.equal(formatTokenCount(model.contextLength), '256K');
  assert.equal(formatTokenCount(model.maxOutputTokens), '32K');
  assert.equal(formatTokenCount(65536), '64K');
  assert.equal(formatPricingSummary(model.pricing), '$2.50 / $10.00 per 1M');
});

test('normalizes Gemini native model list payloads', () => {
  const models = extractModelsFromApiResponse({
    models: [
      {
        name: 'models/gemini-2.5-pro',
        displayName: 'Gemini 2.5 Pro',
        inputTokenLimit: 1000000,
        outputTokenLimit: 65536,
        description: 'Multimodal reasoning model',
      },
    ],
  });

  assert.equal(models.length, 1);
  assert.equal(models[0].id, 'gemini-2.5-pro');
  assert.equal(models[0].name, 'Gemini 2.5 Pro');
  assert.equal(formatTokenCount(models[0].contextLength), '1M');
  assert.equal(models[0].maxOutputTokens, 65536);
  assert.ok(getCapabilityLabels(models[0].capabilities).includes('Reasoning'));
});

test('extracts nested wrappers, string arrays, and diverse token limit schemas', () => {
  const nested = extractModelsFromApiResponse({
    data: {
      models: [
        'glm-4.7',
        { id: 'vllm-custom', max_model_len: 131072, max_completion_tokens: 16384 },
        { id: 'gateway-model', limit: { context: 200000, output: 32000 }, cost: { input: 3, output: 15 } },
      ],
    },
  });

  assert.equal(nested.length, 3);
  assert.equal(nested[0].id, 'glm-4.7');
  assert.equal(nested[1].contextLength, 131072);
  assert.equal(nested[1].maxOutputTokens, 16384);
  assert.equal(nested[2].contextLength, 200000);
  assert.equal(nested[2].maxOutputTokens, 32000);
  assert.equal(nested[2].pricing?.promptPerMillion, 3);
  assert.equal(nested[2].pricing?.completionPerMillion, 15);
});

test('strips endpoint suffixes and normalizes bare domains safely', () => {
  assert.equal(normalizeBaseUrl('openrouter.ai/api/v1/'), 'https://openrouter.ai/api/v1');
  assert.equal(
    stripKnownEndpointSuffix('https://openrouter.ai/api/v1/chat/completions'),
    'https://openrouter.ai/api/v1',
  );
  assert.equal(
    stripKnownEndpointSuffix('https://api.anthropic.com/v1/messages'),
    'https://api.anthropic.com/v1',
  );
});

test('enriches sparse provider models from reference catalog without overriding provider fields', () => {
  const catalog = extractModelsFromApiResponse({
    data: [
      {
        id: 'openai/gpt-4o',
        name: 'OpenAI: GPT-4o',
        context_length: 128000,
        top_provider: { max_completion_tokens: 16384 },
        pricing: { prompt: '0.0000025', completion: '0.00001' },
        description: 'Multimodal flagship model.',
      },
      {
        id: 'anthropic/claude-sonnet-4.5',
        name: 'Anthropic: Claude Sonnet 4.5',
        context_length: 200000,
        top_provider: { max_completion_tokens: 64000 },
        pricing: { prompt: '0.000003', completion: '0.000015' },
      },
    ],
  });

  const sparse = normalizeProviderModel({ id: 'gpt-4o', owned_by: 'openai', context_length: 64000 })!;
  const match = findCatalogMatch(sparse.id, catalog);
  assert.ok(match);
  const merged = mergeModelMetadata(sparse, match);
  // Preserves provider's own 64000 context_length while filling missing maxOutputTokens & pricing
  assert.equal(merged.contextLength, 64000);
  assert.equal(merged.maxOutputTokens, 16384);
  assert.equal(merged.pricing?.promptPerMillion, 2.5);
  assert.equal(merged.description, 'Multimodal flagship model.');

  const datedClaude = findCatalogMatch('claude-sonnet-4-5-20250929', catalog);
  assert.equal(datedClaude?.id, 'anthropic/claude-sonnet-4.5');
});

test('filters and ranks models accurately on a single first letter', () => {
  const models = extractModelsFromApiResponse({
    data: [
      { id: 'openai/gpt-4.1', name: 'GPT-4.1', owned_by: 'openai' },
      { id: 'zcode-coder-pro', name: 'Z Code Coder Pro', owned_by: 'zcode' },
      { id: 'anthropic/claude-sonnet-4', name: 'Claude Sonnet 4', owned_by: 'anthropic' },
      { id: 'deepseek-r1', name: 'DeepSeek R1', owned_by: 'deepseek' },
      { id: 'gpt-4o-mini', name: 'GPT-4o Mini', owned_by: 'openai' },
    ],
  });

  const gMatches = filterAndRankModels(models, 'g');
  assert.equal(gMatches[0].id, 'gpt-4o-mini');
  assert.equal(gMatches[1].id, 'openai/gpt-4.1');

  const zMatches = filterAndRankModels(models, 'z');
  assert.equal(zMatches.length, 1);
  assert.equal(zMatches[0].id, 'zcode-coder-pro');

  const cMatches = filterAndRankModels(models, 'c');
  assert.equal(cMatches[0].id, 'anthropic/claude-sonnet-4');
});

test('validates custom provider drafts strictly without bypassing empty required fields', () => {
  const emptyResult = validateProviderDraft({
    name: '',
    baseUrl: '',
    apiKey: '',
    apiFormat: 'auto',
  });
  assert.equal(emptyResult.valid, false);
  assert.ok(emptyResult.errors.name);
  assert.ok(emptyResult.errors.baseUrl);
  assert.ok(emptyResult.errors.apiKey);

  const badUrlResult = validateProviderDraft({
    name: 'Z Code AI',
    baseUrl: 'javascript:alert(1)',
    apiKey: 'sk-test-123',
    apiFormat: 'auto',
  });
  assert.equal(badUrlResult.valid, false);
  assert.ok(badUrlResult.errors.baseUrl);

  const validExternal = validateProviderDraft({
    name: 'Z Code AI',
    baseUrl: 'https://api.zcode.ai/v1',
    apiKey: 'zc-live-key',
    apiFormat: 'auto',
  });
  assert.equal(validExternal.valid, true);

  const validBareDomain = validateProviderDraft({
    name: 'OpenRouter',
    baseUrl: 'openrouter.ai/api/v1',
    apiKey: 'sk-or-live',
    apiFormat: 'auto',
  });
  assert.equal(validBareDomain.valid, true);

  const validDemo = validateProviderDraft({
    name: 'Z Code Sandbox',
    baseUrl: DEMO_BASE_URL,
    apiKey: '',
    apiFormat: 'auto',
  });
  assert.equal(validDemo.valid, true);
});

test('auto-detects API format from Base URL', () => {
  assert.equal(detectApiFormat('https://api.anthropic.com/v1', 'auto'), 'anthropic');
  assert.equal(detectApiFormat('https://generativelanguage.googleapis.com/v1beta', 'auto'), 'gemini');
  assert.equal(detectApiFormat('https://generativelanguage.googleapis.com/v1beta/openai', 'auto'), 'openai');
  assert.equal(detectApiFormat('https://api.zcode.ai/v1', 'auto'), 'openai');
  assert.equal(detectApiFormat('https://api.zcode.ai/v1', 'anthropic'), 'anthropic');
});
