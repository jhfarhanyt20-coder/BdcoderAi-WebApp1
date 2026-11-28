import test from 'node:test';
import assert from 'node:assert/strict';
import type { Conversation, CustomProvider } from '../types/provider';
import { DEMO_BASE_URL } from './modelMetadata';
import { createSeedProviders, mergeConversationLists, mergeProviderLists } from './storage';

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
