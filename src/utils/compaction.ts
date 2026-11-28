import type {
  ChatAttachment,
  ChatMessage,
  CompactionArchive,
  Conversation,
} from '../types/provider';

/**
 * OpenCode-style professional conversation compaction engine for BdcoderAI.
 *
 * Automatically triggers at 85% context window utilization (or manually on demand),
 * preserves recent turns verbatim, generates a structured checkpoint summary without
 * dropping task state, falls back deterministically if the upstream LLM is unavailable,
 * and commits atomically while archiving replaced history.
 */

export const AUTO_COMPACT_RATIO = 0.85;
export const MAX_ARCHIVES = 2;
export const MESSAGE_OVERHEAD = 4;
export const IMAGE_TOKEN_ESTIMATE = 1000;
export const MIN_USEFUL_HEAD_TOKENS = 256;
export const SUMMARY_SILENCE_TIMEOUT_MS = 30000;

export const CHECKPOINT_PREFIX =
  '[Checkpoint: the earlier part of this conversation was compacted. Continue from this summary.]';

export const SUMMARY_SYSTEM =
  'You write checkpoint summaries so another agent can continue without the original messages. Be factual, evidence-aware, dense and exact. Never invent details or turn a suspicion into a confirmed finding.';

export const COMPACTION_TEMPLATE = `Summarize only what the user and the assistant said and did. Leave out instructions and setup the assistant was given rather than told by the user: repository conventions, instruction files such as AGENTS.md, and environment details like the session ID. The next agent receives current versions of all of these separately.

You MUST use this format for your response (you may omit sections that aren't applicable). Do not include the <template> tags in your response.
<template>
## Objective
- [one or two brief sentences describing what the user is trying to accomplish]

## Requirements
- [constraints, preferences, requirements, and scope boundaries stated by the user, or "(none)"]

## Decisions
- [decisions already made and why, or "(none)"]

## Work State
Break the objective into smaller goals and report which are completed, which are being worked on, and which are blocked.
### Completed
- [goals that have been completed; otherwise "(none)"]

### Active
- [goals currently being worked on; otherwise "(none)"]

### Blocked
- [anything blocking progress, and why; otherwise "(none)"]

## Next Move
1. [ordered list of next actions, or "(none)"]

## Relevant Files
List the files and directories, other than the current working directory, that another agent would need to open to continue this work. Include at most 15, most important first. Do not list every file that was read or changed. Include paths outside the current working directory when relevant. If none, write "(none)".
- \`[file or directory path]\`: [brief reason it matters]

## Important Context
- [facts the next agent cannot continue without and cannot easily find on its own; or "(none)"]
</template>

Rules:
- Keep each section concise. Use terse, single-line bullets, not prose paragraphs or nested lists.
- Prefer short references over detailed restatement.
- Preserve exact file paths, symbols, commands, error strings, URLs, and identifiers.
- Carry forward only user questions or requests that remain unanswered or require further action.
- Preserve consequential workflow state, including generated files, ZIP bundles, and pending edits.
- Do not mention the summary process or that context was compacted.
- Keep the headings exactly as written, but write their bullet content in the user's primary language.
- Preserve epistemic status exactly: distinguish observed facts, user-reported facts, assistant hypotheses, and unverified possibilities.
- Never call something a verified root cause, completed diagnosis, successful fix, or confirmed result unless the conversation contains direct conclusive evidence.
- Put unresolved verification in Active or Blocked.

Do not continue the task or call tools.

Return only the structured summary in the requested format. Do not include a preamble, explanation, or other commentary.`;

export interface ContextWindowMetrics {
  usedTokens: number;
  contextLimit: number;
  thresholdTokens: number;
  remainingTokens: number;
  percentUsed: number;
  systemTokens: number;
  messagesTokens: number;
  attachmentTokens: number;
  draftTokens: number;
  isNearLimit: boolean;
  isAtCompactThreshold: boolean;
}

export function estimateTokens(value: unknown): number {
  const str = String(value ?? '');
  if (!str) return 0;
  // Standard heuristic (~3.8 chars/token for mixed prose + code + Bengali UTF-8)
  return Math.ceil(str.length / 3.8);
}

export function estimateAttachmentTokens(attachment: ChatAttachment): number {
  if (attachment.kind === 'image') {
    return IMAGE_TOKEN_ESTIMATE + estimateTokens(attachment.name);
  }
  if (attachment.kind === 'zip') {
    const entriesText = (attachment.zipEntries ?? [])
      .map((e) => `${e.path}\n${e.textContent ?? ''}`)
      .join('\n');
    return estimateTokens(entriesText) + 24;
  }
  if (attachment.textContent) {
    return estimateTokens(attachment.textContent) + 12;
  }
  return estimateTokens(`${attachment.name} ${attachment.mimeType} ${attachment.size}`) + 12;
}

export function estimateMessageTokens(message: ChatMessage): number {
  if (!message) return 0;
  let total = MESSAGE_OVERHEAD + estimateTokens(message.content);
  if (message.attachments && message.attachments.length > 0) {
    for (const att of message.attachments) {
      total += estimateAttachmentTokens(att);
    }
  }
  return total;
}

export function estimateMessagesTokens(messages: ChatMessage[]): number {
  return messages.reduce((sum, msg) => sum + estimateMessageTokens(msg), 0);
}

export function computeContextMetrics(params: {
  systemPrompt: string;
  messages: ChatMessage[];
  draftText?: string;
  draftAttachments?: ChatAttachment[];
  contextLimit?: number;
  lastMeasuredInputTokens?: number;
}): ContextWindowMetrics {
  const contextLimit =
    params.contextLimit && Number.isFinite(params.contextLimit) && params.contextLimit > 0
      ? Math.floor(params.contextLimit)
      : 128000;

  const systemTokens = estimateTokens(params.systemPrompt);

  let msgTextTokens = 0;
  let msgAttachmentTokens = 0;
  for (const msg of params.messages) {
    msgTextTokens += MESSAGE_OVERHEAD + estimateTokens(msg.content);
    if (msg.attachments) {
      for (const att of msg.attachments) {
        msgAttachmentTokens += estimateAttachmentTokens(att);
      }
    }
  }

  let draftAttachmentTokens = 0;
  for (const att of params.draftAttachments ?? []) {
    draftAttachmentTokens += estimateAttachmentTokens(att);
  }
  const draftTokens = estimateTokens(params.draftText ?? '') + draftAttachmentTokens;

  const estimatedTotal = systemTokens + msgTextTokens + msgAttachmentTokens + draftTokens;
  const measured =
    params.lastMeasuredInputTokens &&
    Number.isFinite(params.lastMeasuredInputTokens) &&
    params.lastMeasuredInputTokens > 0
      ? params.lastMeasuredInputTokens + draftTokens
      : 0;

  const usedTokens = Math.max(estimatedTotal, measured);
  const thresholdTokens = Math.floor(contextLimit * AUTO_COMPACT_RATIO);
  const remainingTokens = Math.max(0, contextLimit - usedTokens);
  const percentUsed = Math.min(100, (usedTokens / contextLimit) * 100);

  return {
    usedTokens,
    contextLimit,
    thresholdTokens,
    remainingTokens,
    percentUsed,
    systemTokens,
    messagesTokens: msgTextTokens,
    attachmentTokens: msgAttachmentTokens + draftAttachmentTokens,
    draftTokens,
    isNearLimit: percentUsed >= 65,
    isAtCompactThreshold: usedTokens >= thresholdTokens,
  };
}

export function shouldAutoCompact(params: {
  systemPrompt: string;
  messages: ChatMessage[];
  draftText?: string;
  draftAttachments?: ChatAttachment[];
  contextLimit?: number;
  lastMeasuredInputTokens?: number;
}): boolean {
  const metrics = computeContextMetrics(params);
  if (!metrics.isAtCompactThreshold) return false;
  // Require at least 2 messages (or enough history beyond keep allowance) so compaction actually frees context
  const nonCheckpointCount = params.messages.filter((m) => !m.isCheckpoint).length;
  if (nonCheckpointCount < 2) return false;

  const keepTokens = Math.min(20000, Math.floor(metrics.thresholdTokens * 0.2));
  return metrics.messagesTokens + metrics.attachmentTokens > keepTokens + MIN_USEFUL_HEAD_TOKENS || nonCheckpointCount >= 4;
}

export function clipStr(value: unknown, maxChars: number): string {
  const source = String(value ?? '');
  const max = Math.max(0, Math.floor(maxChars));
  if (source.length <= max) return source;
  if (max === 0) return '';
  if (max <= 24) return source.slice(0, max);
  const marker = ` …[${source.length - (max - 24)} chars omitted]`;
  return source.slice(0, max - marker.length) + marker;
}

export function renderMessageForTranscript(message: ChatMessage): string {
  const roleLabel = message.isCheckpoint ? 'earlier summary' : message.role;
  const parts: string[] = [];

  if (message.content) {
    parts.push(`[${roleLabel}] ${clipStr(message.content, 8000)}`);
  }

  if (message.attachments && message.attachments.length > 0) {
    for (const att of message.attachments) {
      if (att.kind === 'image') {
        parts.push(`[image attached: ${att.name} (${att.mimeType})]`);
      } else if (att.kind === 'zip') {
        const files = (att.zipEntries ?? []).map((e) => e.path).slice(0, 15).join(', ');
        parts.push(`[zip attached: ${att.name}; entries: ${files || 'archive'}]`);
      } else {
        parts.push(
          `[file attached: ${att.name}] ${clipStr(att.textContent ?? `${att.size} bytes`, 1500)}`,
        );
      }
    }
  }

  if (message.deliverables && message.deliverables.length > 0) {
    parts.push(
      `[generated deliverable files: ${message.deliverables.map((f) => f.path).join(', ')}]`,
    );
  }

  return parts.join(' ');
}

function takeStart(blocks: string[], budget: number): string[] {
  const selected: string[] = [];
  let used = 0;
  const cap = Math.max(0, Math.floor(budget));
  for (let i = 0; i < blocks.length; i++) {
    const separator = selected.length ? 1 : 0;
    const room = cap - used - separator;
    if (room <= 0) break;
    if (blocks[i].length <= room) {
      selected.push(blocks[i]);
      used += separator + blocks[i].length;
    } else {
      if (!selected.length) selected.push(blocks[i].slice(0, room));
      break;
    }
  }
  return selected;
}

function takeEnd(blocks: string[], budget: number): string[] {
  const selected: string[] = [];
  let used = 0;
  const cap = Math.max(0, Math.floor(budget));
  for (let i = blocks.length - 1; i >= 0; i--) {
    const separator = selected.length ? 1 : 0;
    const room = cap - used - separator;
    if (room <= 0) break;
    if (blocks[i].length <= room) {
      selected.unshift(blocks[i]);
      used += separator + blocks[i].length;
    } else {
      if (!selected.length) selected.unshift(blocks[i].slice(-room));
      break;
    }
  }
  return selected;
}

/** Preserve the initial request and newest progress while omitting only the middle. */
export function renderTranscript(messages: ChatMessage[], maxChars: number): string {
  const blocks = messages.map(renderMessageForTranscript).filter(Boolean);
  if (!blocks.length) return '';
  const full = blocks.join('\n');
  const cap = Math.max(0, Math.floor(maxChars));
  if (full.length <= cap) return full;

  const marker = '\n[…middle of the conversation omitted…]\n';
  if (cap <= marker.length + 2) return clipStr(full, cap);
  const available = cap - marker.length;

  if (blocks.length === 1) {
    const headChars = Math.floor(available * 0.4);
    const tailChars = available - headChars;
    const result = `${blocks[0].slice(0, headChars)}${marker}${blocks[0].slice(-tailChars)}`;
    return result.length > cap ? result.slice(0, cap) : result;
  }

  const head = takeStart(blocks, Math.floor(available * 0.4));
  const tail = takeEnd(blocks.slice(head.length), available - Math.floor(available * 0.4));
  let result = `${head.join('\n')}${marker}${tail.join('\n')}`;
  if (result.length > cap) result = result.slice(0, cap);
  return result;
}

/** Drop the template's own instruction lines when a model copies them into its answer. */
export function stripTemplateEcho(text: string): string {
  return String(text || '')
    .replace(/<\/?template>/gi, '')
    .replace(/^[ \t]*Break the objective into smaller goals and report.*\n?/gim, '')
    .replace(
      /^[ \t]*List the files and directories, other than the current working directory.*\n?/gim,
      '',
    )
    .trim();
}

export function validSummary(summary: string): boolean {
  const s = String(summary || '').trim();
  const hasObjective = /##\s+(Goal|Objective)\b/i.test(s);
  const hasState = /##\s+(Accomplished|Discoveries|Work State|Next Move)\b/i.test(s);
  return s.length >= 40 && hasObjective && hasState;
}

export function mechanicalSummary(messages: ChatMessage[]): string {
  const users: string[] = [];
  const assistant: string[] = [];
  const files = new Set<string>();
  const errors: string[] = [];

  for (const message of messages) {
    if (message.role === 'user' && !message.isCheckpoint && message.content.trim()) {
      users.push(`- ${clipStr(message.content.replace(/\s+/g, ' '), 400)}`);
    }
    if (message.role === 'assistant' && message.content.trim()) {
      assistant.push(`- ${clipStr(message.content.replace(/\s+/g, ' '), 280)}`);
    }
    if (message.error) {
      errors.push(`- ${clipStr(message.error, 260)}`);
    }
    for (const att of message.attachments ?? []) {
      files.add(att.name);
      for (const entry of att.zipEntries ?? []) {
        files.add(`${att.name}/${entry.path}`);
      }
    }
    for (const deliv of message.deliverables ?? []) {
      files.add(deliv.path);
    }
  }

  return [
    '## Objective',
    users[0] || '- Continue the user\'s current task.',
    '## Requirements',
    users.slice(-5).join('\n') || '- (none)',
    '## Decisions',
    '- (none)',
    '## Work State',
    '### Completed',
    assistant.slice(-6).join('\n') || '- (none)',
    '### Active',
    users[users.length - 1] || '- (none)',
    '### Blocked',
    errors.slice(-5).join('\n') || '- (none)',
    '## Next Move',
    '1. Continue seamlessly from the latest retained user request and generated files.',
    '## Relevant Files',
    [...files]
      .slice(-15)
      .map((f) => `- \`${f}\`: referenced or generated in earlier turns`)
      .join('\n') || '- (none)',
    '## Important Context',
    '- Preserve the newest conversation state and generated deliverables over stale earlier details.',
  ].join('\n\n');
}

/**
 * OpenCode-style summary split: keep recent user exchanges verbatim (~keepTokens),
 * while guaranteeing meaningful older history is summarized into the head.
 */
export function pickSummaryCut(messages: ChatMessage[], keepTokens: number): number {
  if (!messages.length) return 0;

  const entries = messages
    .map((message, index) => ({
      message,
      index,
      tokens: estimateMessageTokens(message),
    }))
    .filter((entry) => !entry.message.isCheckpoint);

  if (entries.length <= 1) return 0;

  const keep = Math.max(0, Math.floor(keepTokens));
  let start = entries.length;
  let total = 0;

  while (start > 0) {
    const next = total + entries[start - 1].tokens;
    if (next > keep) break;
    total = next;
    start--;
  }

  const dropped = Math.min(start, entries.length - 1);
  const isUserEntry = (entry: (typeof entries)[number]) => entry.message.role === 'user';

  let boundary = -1;
  for (let i = 0; i <= dropped; i++) {
    if (isUserEntry(entries[i])) boundary = i;
  }

  // Ensure at least the latest user exchange is kept verbatim when possible
  if (boundary <= 0) {
    for (let i = entries.length - 1; i > 0; i--) {
      if (isUserEntry(entries[i])) {
        boundary = i;
        break;
      }
    }
  }

  if (boundary > 0) {
    return entries[boundary].index;
  }

  // Fallback: summarize everything except the final message
  return Math.max(1, messages.length - 1);
}

export function buildCompactionPrompt(head: ChatMessage[], previousSummary?: string, maxChars = 48000): string {
  const transcript = renderTranscript(head, maxChars);
  const hasEmbeddedCheckpoint = head.some((m) => m.isCheckpoint);
  const previousBlock =
    !hasEmbeddedCheckpoint && previousSummary
      ? `Previous checkpoint summary:\n${clipStr(previousSummary, 2400)}\n\n`
      : '';
  return `<conversation>\n${transcript}\n</conversation>\n\n${previousBlock}${COMPACTION_TEMPLATE}`;
}

export function createCheckpointMessage(params: {
  summary: string;
  reason: 'auto' | 'manual';
  source: 'llm' | 'fallback';
  beforeTokens: number;
  afterTokens: number;
  summarizedCount: number;
  displayAfter: number;
  summaryModel?: string;
  warning?: string;
}): ChatMessage {
  const now = Date.now();
  const sourceNote =
    params.source === 'fallback'
      ? '[Automatic fallback summary; the LLM summary was unavailable.]\n\n'
      : '';

  return {
    id: `checkpoint-${now}-${Math.random().toString(36).slice(2, 6)}`,
    role: 'user',
    isCheckpoint: true,
    content: `${CHECKPOINT_PREFIX}\n\n${sourceNote}${params.summary}`,
    createdAt: now,
    compactionMeta: {
      reason: params.reason,
      source: params.source,
      beforeTokens: params.beforeTokens,
      afterTokens: params.afterTokens,
      summarizedCount: params.summarizedCount,
      summaryModel: params.summaryModel,
      warning: params.warning,
      compactedAt: now,
      displayAfter: params.displayAfter,
    },
  };
}

export function applyCompactionAtomically(params: {
  conversation: Conversation;
  head: ChatMessage[];
  tail: ChatMessage[];
  summary: string;
  reason: 'auto' | 'manual';
  source: 'llm' | 'fallback';
  systemPrompt: string;
  summaryModel?: string;
  warning?: string;
}): Conversation {
  const beforeTokens =
    estimateTokens(params.systemPrompt) + estimateMessagesTokens(params.conversation.messages);

  const preliminaryCheckpoint = createCheckpointMessage({
    summary: params.summary,
    reason: params.reason,
    source: params.source,
    beforeTokens,
    afterTokens: 0,
    summarizedCount: params.head.length,
    displayAfter: params.tail.length,
    summaryModel: params.summaryModel,
    warning: params.warning,
  });

  const nextMessages = [preliminaryCheckpoint, ...params.tail];
  const afterTokens = estimateTokens(params.systemPrompt) + estimateMessagesTokens(nextMessages);
  preliminaryCheckpoint.compactionMeta!.afterTokens = afterTokens;

  const newArchive: CompactionArchive = {
    id: `arch-${Date.now()}`,
    at: Date.now(),
    reason: params.reason,
    source: params.source,
    beforeTokens,
    afterTokens,
    summary: params.summary,
    messageCount: params.head.length,
    summaryModel: params.summaryModel,
  };

  const prevArchives = params.conversation.compactionArchives ?? [];

  return {
    ...params.conversation,
    messages: nextMessages,
    compactions: (params.conversation.compactions ?? 0) + 1,
    compactedSummary: params.summary,
    compactionArchives: [newArchive, ...prevArchives].slice(0, MAX_ARCHIVES),
    lastMeasuredInputTokens: afterTokens,
    updatedAt: Date.now(),
  };
}
