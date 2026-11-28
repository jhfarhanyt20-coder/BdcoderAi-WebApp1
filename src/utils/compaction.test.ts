import test from 'node:test';
import assert from 'node:assert/strict';
import type { ChatMessage, Conversation } from '../types/provider';
import {
  applyCompactionAtomically,
  AUTO_COMPACT_RATIO,
  computeContextMetrics,
  MAX_ARCHIVES,
  mechanicalSummary,
  pickSummaryCut,
  renderTranscript,
  shouldAutoCompact,
  stripTemplateEcho,
  validSummary,
} from './compaction';

function makeMsg(id: string, role: 'user' | 'assistant', content: string): ChatMessage {
  return { id, role, content, createdAt: Date.now() };
}

test('computeContextMetrics calculates percentage and triggers auto-compact strictly at 85%', () => {
  const messages: ChatMessage[] = [
    makeMsg('1', 'user', 'Build a REST API in Express.'),
    makeMsg('2', 'assistant', 'I have created server.ts with health and auth routes.'),
    makeMsg('3', 'user', 'Now add rate limiting and unit tests.'),
    makeMsg('4', 'assistant', 'Added rate limiter middleware and tests.'),
  ];

  // Just under 85% -> must NOT compact
  const below = computeContextMetrics({
    systemPrompt: 'You are BdcoderAI.',
    messages,
    contextLimit: 10000,
    lastMeasuredInputTokens: 8400,
  });
  assert.equal(below.thresholdTokens, Math.floor(10000 * AUTO_COMPACT_RATIO));
  assert.equal(below.isAtCompactThreshold, false);
  assert.equal(
    shouldAutoCompact({
      systemPrompt: 'You are BdcoderAI.',
      messages,
      contextLimit: 10000,
      lastMeasuredInputTokens: 8400,
    }),
    false,
  );

  // At 85% -> MUST trigger auto-compact
  const atThreshold = computeContextMetrics({
    systemPrompt: 'You are BdcoderAI.',
    messages,
    contextLimit: 10000,
    lastMeasuredInputTokens: 8500,
  });
  assert.equal(atThreshold.isAtCompactThreshold, true);
  assert.equal(
    shouldAutoCompact({
      systemPrompt: 'You are BdcoderAI.',
      messages,
      contextLimit: 10000,
      lastMeasuredInputTokens: 8500,
    }),
    true,
  );
});

test('pickSummaryCut preserves the latest user exchange verbatim while summarizing older head', () => {
  const messages: ChatMessage[] = [
    makeMsg('1', 'user', 'Initial task: build BdcoderAI dashboard'),
    makeMsg('2', 'assistant', 'Created sidebar and theme'),
    makeMsg('3', 'user', 'Add file uploads and ZIP export'),
    makeMsg('4', 'assistant', 'Implemented ZIP packaging'),
    makeMsg('5', 'user', 'Now optimize the context ring'),
    makeMsg('6', 'assistant', 'Working on SVG context ring'),
  ];

  const cut = pickSummaryCut(messages, 80);
  assert.ok(cut >= 2 && cut <= 4, `Expected cut to preserve recent tail, got ${cut}`);
  assert.equal(messages[cut].role, 'user');
});

test('stripTemplateEcho and validSummary enforce structured OpenCode checkpoint headings', () => {
  const raw = `<template>
## Objective
- Build BdcoderAI dark coding workspace with ZIP export.
## Work State
Break the objective into smaller goals and report which are completed.
### Completed
- Added full dark theme and B icon.
## Next Move
1. Add 85% auto-compaction ring.
</template>`;

  const cleaned = stripTemplateEcho(raw);
  assert.equal(cleaned.includes('<template>'), false);
  assert.equal(cleaned.includes('Break the objective into smaller goals'), false);
  assert.equal(validSummary(cleaned), true);
  assert.equal(validSummary('Too short'), false);
});

test('mechanicalSummary produces a valid structured fallback preserving files and objective', () => {
  const head: ChatMessage[] = [
    {
      id: 'u1',
      role: 'user',
      content: 'Create a Node API and package it as zip.',
      attachments: [
        { id: 'a1', name: 'schema.sql', mimeType: 'text/plain', size: 120, kind: 'text' },
      ],
      createdAt: 1,
    },
    {
      id: 'a1',
      role: 'assistant',
      content: 'Created server.ts and schema.sql.',
      deliverables: [{ path: 'src/server.ts', content: 'export const ok = true;' }],
      createdAt: 2,
    },
  ];

  const fallback = mechanicalSummary(head);
  assert.equal(validSummary(fallback), true);
  assert.ok(fallback.includes('schema.sql'));
  assert.ok(fallback.includes('src/server.ts'));
});

test('applyCompactionAtomically replaces head with checkpoint and retains max 2 archives', () => {
  const head = [makeMsg('1', 'user', 'Old turn 1'), makeMsg('2', 'assistant', 'Old reply 1')];
  const tail = [makeMsg('3', 'user', 'Current turn'), makeMsg('4', 'assistant', 'Current reply')];

  const conv: Conversation = {
    id: 'c1',
    title: 'Test',
    messages: [...head, ...tail],
    temperature: 0.7,
    compactionArchives: [
      {
        id: 'old-1',
        at: 1,
        reason: 'auto',
        source: 'llm',
        beforeTokens: 1000,
        afterTokens: 200,
        summary: 's1',
        messageCount: 2,
      },
      {
        id: 'old-2',
        at: 2,
        reason: 'auto',
        source: 'llm',
        beforeTokens: 1000,
        afterTokens: 200,
        summary: 's2',
        messageCount: 2,
      },
    ],
    createdAt: 1,
    updatedAt: 1,
  };

  const updated = applyCompactionAtomically({
    conversation: conv,
    head,
    tail,
    summary: '## Objective\n- Test compaction\n\n## Work State\n### Completed\n- Turn 1',
    reason: 'auto',
    source: 'llm',
    systemPrompt: 'You are BdcoderAI.',
  });

  assert.equal(updated.messages.length, 3);
  assert.equal(updated.messages[0].isCheckpoint, true);
  assert.equal(updated.messages[1].id, '3');
  assert.equal(updated.compactions, 1);
  assert.equal(updated.compactionArchives?.length, MAX_ARCHIVES);
});

test('renderTranscript preserves head and tail while omitting only middle on long transcripts', () => {
  const msgs = [
    makeMsg('1', 'user', 'START_MARKER ' + 'a'.repeat(400)),
    makeMsg('2', 'assistant', 'MIDDLE_MARKER ' + 'b'.repeat(800)),
    makeMsg('3', 'user', 'c'.repeat(400) + ' END_MARKER'),
  ];

  const transcript = renderTranscript(msgs, 500);
  assert.ok(transcript.includes('START_MARKER'));
  assert.ok(transcript.includes('END_MARKER'));
  assert.ok(transcript.includes('middle of the conversation omitted'));
});
