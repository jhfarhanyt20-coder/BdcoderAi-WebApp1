import test from 'node:test';
import assert from 'node:assert/strict';
import type { Conversation, CustomProvider } from '../types/provider';
import { DEMO_BASE_URL } from './modelMetadata';
import {
  DEMO_PROVIDER_ID,
  applyDeletedModelFilters,
  createSeedProviders,
  mergeConversationLists,
  mergeProviderLists,
} from './storage';
import { isAllowedGeminiChatModel, isGemini4Model } from '../../server/geminiService';

test('recovers legacy OmniRoute custom providers even when bdcoderai storage already has sandbox seed', () => {
  const currentSeed = createSeedProviders();
  const legacyOmniRoute: CustomProvider[] = [
    {
      id: 'provider-user-zcode',
      name: 'My Z Code AI',
      baseUrl: 'https://api.zcode.ai/v1',
      apiKey: 'zc-user-secret-key',
      apiFormat: 'openai',
      models: [
        {
          id: 'zcode-pro',
          name: 'Z Code Pro',
          contextLength: 256000,
          capabilities: { streaming: true, tools: true },
        },
      ],
      createdAt: 1000,
      updatedAt: 2000,
    },
    {
      id: 'provider-omniroute-demo',
      name: 'Z Code AI (Sandbox)',
      baseUrl: DEMO_BASE_URL,
      apiKey: '',
      apiFormat: 'openai',
      models: [{ id: 'zcode-coder-pro', name: 'Z Code Coder Pro' }],
      createdAt: 500,
      updatedAt: 500,
      isDemo: true,
    },
  ];

  const merged = mergeProviderLists(currentSeed, [legacyOmniRoute]);
  // User's real custom provider is restored FIRST, followed by the single BdcoderAI Sandbox
  assert.equal(merged.length, 2);
  assert.equal(merged[0].name, 'My Z Code AI');
  assert.equal(merged[0].baseUrl, 'https://api.zcode.ai/v1');
  assert.equal(merged[0].apiKey, 'zc-user-secret-key');
  assert.equal(merged[0].models[0].id, 'zcode-pro');
  assert.equal(merged[1].isDemo, true);
});

test('deduplicates matching custom providers and preserves all models from both', () => {
  const current: CustomProvider[] = [
    {
      id: 'p1',
      name: 'My Provider',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-123',
      apiFormat: 'openai',
      models: [{ id: 'model-b', name: 'Model B' }],
      createdAt: 100,
      updatedAt: 300,
    },
  ];
  const legacy: CustomProvider[] = [
    {
      id: 'p-old',
      name: 'My Provider Old',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-123',
      apiFormat: 'openai',
      models: [{ id: 'model-a', name: 'Model A', contextLength: 128000 }],
      createdAt: 50,
      updatedAt: 150,
    },
  ];

  const merged = mergeProviderLists(current, [legacy]);
  const real = merged.filter((p) => !p.isDemo);
  assert.equal(real.length, 1);
  assert.equal(real[0].name, 'My Provider');
  assert.equal(real[0].models.length, 2);
  assert.ok(real[0].models.some((m) => m.id === 'model-a' && m.contextLength === 128000));
  assert.ok(real[0].models.some((m) => m.id === 'model-b'));
});

test('merges legacy and current conversations without losing history', () => {
  const c1: Conversation = {
    id: 'conv-1',
    title: 'Old Chat',
    messages: [],
    systemPrompt: '',
    temperature: 0.7,
    createdAt: 100,
    updatedAt: 200,
  };
  const c2: Conversation = {
    id: 'conv-2',
    title: 'New Chat',
    messages: [],
    systemPrompt: '',
    temperature: 0.7,
    createdAt: 300,
    updatedAt: 400,
  };

  const merged = mergeConversationLists([c2], [[c1]]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'conv-2');
  assert.equal(merged[1].id, 'conv-1');
});

test('permanently excludes deleted providers including sandbox and deleted individual models', () => {
  const seed = createSeedProviders();
  const realProvider: CustomProvider = {
    id: 'provider-real-1',
    name: 'My Custom AI',
    baseUrl: 'https://api.custom.dev/v1',
    apiKey: 'sk-live',
    apiFormat: 'openai',
    models: [
      { id: 'keep-model', name: 'Keep Model' },
      { id: 'deleted-model', name: 'Deleted Model' },
    ],
    createdAt: 100,
    updatedAt: 200,
  };
  const removedProvider: CustomProvider = {
    id: 'provider-removed',
    name: 'Removed Provider',
    baseUrl: 'https://api.removed.dev/v1',
    apiKey: 'sk-removed',
    apiFormat: 'openai',
    models: [{ id: 'old-model', name: 'Old Model' }],
    createdAt: 50,
    updatedAt: 50,
  };

  const deletedProviders = new Set<string>([DEMO_PROVIDER_ID, 'provider-removed']);
  const deletedModels: Record<string, string[]> = {
    'provider-real-1': ['deleted-model'],
  };

  const merged = mergeProviderLists(
    [realProvider],
    [[...seed, removedProvider]],
    deletedProviders,
    deletedModels
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'provider-real-1');
  assert.deepEqual(
    merged[0].models.map((m) => m.id),
    ['keep-model']
  );

  // Also test direct filtering helper used on cloud snapshots
  const filtered = applyDeletedModelFilters(
    [realProvider, removedProvider, ...seed],
    deletedProviders,
    deletedModels
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'provider-real-1');
  assert.deepEqual(
    filtered[0].models.map((m) => m.id),
    ['keep-model']
  );
});

test('permanently excludes deleted chat sessions from merged conversation lists', () => {
  const c1: Conversation = {
    id: 'conv-keep',
    title: 'Keep Session',
    messages: [],
    systemPrompt: '',
    temperature: 0.7,
    createdAt: 100,
    updatedAt: 200,
  };
  const c2: Conversation = {
    id: 'conv-deleted',
    title: 'Deleted Session',
    messages: [],
    systemPrompt: '',
    temperature: 0.7,
    createdAt: 300,
    updatedAt: 400,
  };

  const merged = mergeConversationLists([c1, c2], [[c2]], new Set(['conv-deleted']));
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'conv-keep');
});

test('filters out deprecated and non-chat Gemini models while allowing active Gemini chat models', () => {
  assert.equal(isAllowedGeminiChatModel('gemini-4-hydrogen'), true);
  assert.equal(isAllowedGeminiChatModel('gemini-3.1-flash-lite'), true);
  assert.equal(isAllowedGeminiChatModel('gemini-4-neon'), true);
  assert.equal(isAllowedGeminiChatModel('gemini-2.5-flash'), true);
  assert.equal(isAllowedGeminiChatModel('gemini-1.5-pro'), false);
  assert.equal(isAllowedGeminiChatModel('gemini-2.0-flash'), false);
  assert.equal(isAllowedGeminiChatModel('gemini-pro'), false);
  assert.equal(isAllowedGeminiChatModel('imagen-3.0-generate-001'), false);
  assert.equal(isAllowedGeminiChatModel('gemini-embedding-2'), false);
  assert.equal(isAllowedGeminiChatModel('veo-3.0-generate'), false);

  assert.equal(isGemini4Model('gemini-4-hydrogen'), true);
  assert.equal(isGemini4Model('gemini-3.1-flash-lite'), false);
});

