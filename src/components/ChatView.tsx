import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileArchive,
  FileCode2,
  FileText,
  Layers,
  Loader2,
  Settings,
} from 'lucide-react';
import type {
  ActiveModelSelection,
  AppLanguage,
  ChatAttachment,
  ChatMessage,
  CompactionArchive,
  CustomProvider,
  DeliverableFile,
} from '../types/provider';
import type { ContextWindowMetrics } from '../utils/compaction';
import { getCopy } from '../utils/i18n';
import { formatTokenCount } from '../utils/modelMetadata';
import {
  buildZipBlob,
  formatFileSize,
  mergeDeliverablesWithSourceZips,
  triggerBlobDownload,
} from '../utils/zipArtifacts';
import { BdcoderLogo } from './BdcoderLogo';
import { Composer } from './Composer';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ChatViewProps {
  messages: ChatMessage[];
  providers: CustomProvider[];
  activeSelection: ActiveModelSelection | null;
  isStreaming: boolean;
  isCompacting: boolean;
  compactionLiveText: string;
  isSyncingModelInfo: boolean;
  syncError: string | null;
  systemPrompt: string;
  temperature: number;
  maxTokens?: number;
  language: AppLanguage;
  contextMetrics: ContextWindowMetrics;
  canCompact: boolean;
  compactionsCount: number;
  compactionArchives: CompactionArchive[];
  draftText: string;
  draftAttachments: ChatAttachment[];
  onDraftTextChange: (text: string) => void;
  onDraftAttachmentsChange: (attachments: ChatAttachment[]) => void;
  onSelectModel: (providerId: string, modelId: string) => void;
  onRefreshModelInfo: () => void;
  onCompactNow: () => void;
  onUpdateParameters: (params: {
    systemPrompt: string;
    temperature: number;
    maxTokens?: number;
  }) => void;
  onSend: (text: string, attachments: ChatAttachment[]) => void;
  onStop: () => void;
  onOpenSettings: () => void;
}

const STARTER_PROMPTS = [
  'What is your name and what can you build for me?',
  'Create a TypeScript API client starter with README and package it as a ZIP.',
  'Explain how 85% automatic context compaction preserves project state without losing files.',
];

function DeliverableZipBar({
  files,
  conversationMessages,
  bundleName,
  language,
}: {
  files: DeliverableFile[];
  conversationMessages: ChatMessage[];
  bundleName?: string;
  language: AppLanguage;
}) {
  const copy = getCopy(language);
  const [expanded, setExpanded] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const merged = useMemo(
    () => mergeDeliverablesWithSourceZips(files, conversationMessages),
    [files, conversationMessages],
  );
  const updatedSet = useMemo(() => new Set(merged.updatedPaths), [merged.updatedPaths]);
  const finalFiles = merged.files;
  const zipName =
    bundleName ||
    (merged.sourceZipName ? `updated-${merged.sourceZipName}` : 'bdcoderai-deliverable.zip');

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const blob = await buildZipBlob(finalFiles);
      triggerBlobDownload(blob, zipName);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      data-testid="deliverable-zip-bar"
      className="mt-3 rounded-xl border border-slate-800 bg-[#0D121D] overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <FileArchive className="h-4 w-4 text-blue-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-100 truncate font-mono">
              {zipName}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-400">
              {finalFiles.length} {finalFiles.length === 1 ? 'file' : 'files'} packaged
              {merged.mergedFromZip
                ? ` (${merged.updatedPaths.length} updated · merged with uploaded ZIP)`
                : ' by BdcoderAI'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <span>Files</span>
          </button>

          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={downloading}
            aria-label={`Download ${zipName}`}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {downloading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>{copy.downloadZip}</span>
          </button>
        </div>
      </div>

      {expanded && (
        <ul className="border-t border-slate-800/80 divide-y divide-slate-800/60 bg-[#090C12] px-3.5 py-1.5 max-h-56 overflow-y-auto">
          {finalFiles.map((f) => {
            const isUpdated = merged.mergedFromZip && updatedSet.has(f.path);
            return (
              <li
                key={f.path}
                className="flex items-center justify-between gap-2 py-1.5 text-xs font-mono text-slate-300"
              >
                <span className="truncate">
                  {f.path}
                  {isUpdated && (
                    <span className="ml-2 text-[10px] text-blue-400">updated</span>
                  )}
                </span>
                <span className="text-[11px] tabular-nums text-slate-500 shrink-0">
                  {f.isBase64 ? 'binary' : formatFileSize(new Blob([f.content]).size)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function CheckpointRow({ message }: { message: ChatMessage }) {
  const [expanded, setExpanded] = useState(false);
  const meta = message.compactionMeta;
  const beforeLabel = meta ? formatTokenCount(meta.beforeTokens) ?? `${meta.beforeTokens}` : '';
  const afterLabel = meta ? formatTokenCount(meta.afterTokens) ?? `${meta.afterTokens}` : '';

  return (
    <div
      data-testid="compaction-checkpoint"
      className="rounded-xl border border-blue-500/30 bg-[#0D1322] overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-blue-500/5 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Layers className="h-4 w-4 text-blue-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-100">
              Context Compacted — Structured Checkpoint
            </div>
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-400 truncate">
              {meta?.reason === 'auto' ? '85% Auto-Compact' : 'Manual Compact'}
              {meta ? ` · ${meta.summarizedCount} earlier turns` : ''}
              {beforeLabel && afterLabel ? ` · ${beforeLabel} → ${afterLabel} tokens` : ''}
              {meta?.source === 'fallback' ? ' · Deterministic fallback' : ''}
            </div>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-xs text-blue-300 whitespace-nowrap shrink-0">
          <span>{expanded ? 'Hide summary' : 'Inspect'}</span>
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-slate-800/90 bg-[#090D16] px-4 py-3.5 text-xs">
          {meta?.warning && (
            <p className="mb-2.5 text-amber-400">{meta.warning}</p>
          )}
          <MarkdownRenderer content={message.content} />
        </div>
      )}
    </div>
  );
}

function MessageRow({
  message,
  conversationMessages,
  isStreamingThis,
  language,
}: {
  message: ChatMessage;
  conversationMessages: ChatMessage[];
  isStreamingThis: boolean;
  language: AppLanguage;
}) {
  const [copied, setCopied] = useState(false);
  const [showReasoning, setShowReasoning] = useState(false);
  const [expandedZipAttId, setExpandedZipAttId] = useState<string | null>(null);

  if (message.isCheckpoint) {
    return <CheckpointRow message={message} />;
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore
    }
  };

  if (message.role === 'user') {
    return (
      <div className="flex flex-col items-end gap-2">
        {message.attachments && message.attachments.length > 0 && (
          <div className="flex flex-col items-end gap-2 max-w-[85%]">
            <div className="flex flex-wrap justify-end gap-2">
              {message.attachments.map((att) => {
                const isZipOpen = att.kind === 'zip' && expandedZipAttId === att.id;
                return (
                  <div
                    key={att.id}
                    className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#111622] px-2.5 py-1.5 text-xs text-slate-200"
                  >
                    {att.kind === 'image' && att.dataUrl ? (
                      <img
                        src={att.dataUrl}
                        alt={att.name}
                        className="h-10 w-10 rounded object-cover border border-slate-700"
                      />
                    ) : att.kind === 'zip' ? (
                      <FileArchive className="h-4 w-4 text-amber-400 shrink-0" />
                    ) : att.kind === 'text' ? (
                      <FileCode2 className="h-4 w-4 text-blue-400 shrink-0" />
                    ) : (
                      <FileText className="h-4 w-4 text-slate-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="font-medium truncate max-w-[200px]">{att.name}</div>
                      <div className="text-[10px] font-mono tabular-nums text-slate-400">
                        {att.kind === 'zip' ? (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedZipAttId((prev) => (prev === att.id ? null : att.id))
                            }
                            className="text-amber-300/90 hover:text-amber-200 underline decoration-amber-500/40 underline-offset-2"
                          >
                            {att.zipEntries?.length ?? 0} files extracted · {formatFileSize(att.size)}
                            {isZipOpen ? ' (hide)' : ' (inspect)'}
                          </button>
                        ) : (
                          formatFileSize(att.size)
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {expandedZipAttId &&
              (() => {
                const zipAtt = message.attachments?.find(
                  (a) => a.id === expandedZipAttId && a.kind === 'zip',
                );
                if (!zipAtt?.zipEntries?.length) return null;
                return (
                  <div className="w-full min-w-[260px] rounded-lg border border-slate-800 bg-[#0D1119] px-3 py-2 text-xs">
                    <div className="pb-1 text-[11px] font-medium text-slate-300">
                      Auto-extracted from {zipAtt.name}
                    </div>
                    <ul className="max-h-36 overflow-y-auto divide-y divide-slate-800/60 font-mono text-[11px] text-slate-400">
                      {zipAtt.zipEntries.map((entry) => (
                        <li key={entry.path} className="flex items-center justify-between gap-3 py-1">
                          <span className="truncate">{entry.path}</span>
                          <span className="shrink-0 tabular-nums text-slate-500">
                            {formatFileSize(entry.size)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })()}
          </div>
        )}

        <div className="max-w-[85%] rounded-2xl bg-blue-600 px-4 py-2.5 text-[15px] leading-relaxed text-white whitespace-pre-wrap break-words">
          {message.content}
        </div>
      </div>
    );
  }

  return (
    <article className="space-y-2">
      {/* Unboxed model attribution line */}
      <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-semibold text-slate-100 whitespace-nowrap">BdcoderAI</span>
          {message.modelId && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-400 truncate">{message.modelId}</span>
            </>
          )}
          {message.providerName && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{message.providerName}</span>
            </>
          )}
        </div>

        {message.content && !isStreamingThis && (
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy response"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition-colors"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        )}
      </div>

      {message.reasoning && (
        <div className="rounded-lg border border-slate-800 bg-[#0D1119] px-3 py-2">
          <button
            type="button"
            onClick={() => setShowReasoning((prev) => !prev)}
            className="flex items-center gap-1.5 text-xs font-medium text-slate-400"
          >
            {showReasoning ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <span>Reasoning trace</span>
          </button>
          {showReasoning && (
            <p className="mt-2 text-xs leading-relaxed text-slate-400 whitespace-pre-wrap font-mono">
              {message.reasoning}
            </p>
          )}
        </div>
      )}

      {message.error ? (
        <div className="flex items-start gap-2 rounded-lg border border-red-900/70 bg-red-950/35 px-3.5 py-2.5 text-sm text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{message.error}</span>
        </div>
      ) : message.content ? (
        <MarkdownRenderer content={message.content} />
      ) : isStreamingThis ? (
        <div className="text-sm text-slate-400">BdcoderAI is thinking…</div>
      ) : null}

      {/* Deliverable ZIP Bar when agent produced files */}
      {!isStreamingThis && message.deliverables && message.deliverables.length > 0 && (
        <DeliverableZipBar
          files={message.deliverables}
          conversationMessages={conversationMessages}
          bundleName={message.zipBundleName}
          language={language}
        />
      )}

      {message.usage && !isStreamingThis && (
        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] font-mono tabular-nums text-slate-500">
          {message.usage.totalTokens !== undefined && (
            <span>{message.usage.totalTokens.toLocaleString()} tokens</span>
          )}
          {message.usage.promptTokens !== undefined &&
            message.usage.completionTokens !== undefined && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {message.usage.promptTokens.toLocaleString()} in /{' '}
                  {message.usage.completionTokens.toLocaleString()} out
                </span>
              </>
            )}
          {message.usage.latencyMs !== undefined && (
            <>
              <span aria-hidden="true">·</span>
              <span>{(message.usage.latencyMs / 1000).toFixed(2)}s</span>
            </>
          )}
        </div>
      )}
    </article>
  );
}

export function ChatView({
  messages,
  providers,
  activeSelection,
  isStreaming,
  isCompacting,
  compactionLiveText,
  isSyncingModelInfo,
  syncError,
  systemPrompt,
  temperature,
  maxTokens,
  language,
  contextMetrics,
  canCompact,
  compactionsCount,
  compactionArchives,
  draftText,
  draftAttachments,
  onDraftTextChange,
  onDraftAttachmentsChange,
  onSelectModel,
  onRefreshModelInfo,
  onCompactNow,
  onUpdateParameters,
  onSend,
  onStop,
  onOpenSettings,
}: ChatViewProps) {
  const copy = getCopy(language);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Place the checkpoint visually where compaction occurred (OpenCode displayAfter parity)
  const orderedMessages = useMemo(() => {
    if (messages.length > 0 && messages[0].isCheckpoint) {
      const checkpoint = messages[0];
      const displayAfter = checkpoint.compactionMeta?.displayAfter ?? 0;
      if (displayAfter > 0) {
        const rest = messages.slice(1);
        const insertAt = Math.min(displayAfter, rest.length);
        return [...rest.slice(0, insertAt), checkpoint, ...rest.slice(insertAt)];
      }
    }
    return messages;
  }, [messages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isStreaming, isCompacting]);

  const isEmpty = orderedMessages.length === 0;

  return (
    <div className="flex flex-1 flex-col min-h-0">
      {/* Scrollable Message Viewport */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6">
        {isEmpty ? (
          <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center py-12">
            <div className="max-w-xl">
              <div className="flex items-center gap-3">
                <BdcoderLogo size={40} />
                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-50 [text-wrap:balance]">
                  {copy.welcomeTitle}
                </h1>
              </div>
              <p className="mt-3.5 text-[15px] leading-relaxed text-slate-400">
                {copy.welcomeSubtitle}
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-700/90 bg-[#111622] px-3.5 py-2 text-sm font-medium text-slate-100 hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  <Settings className="h-4 w-4 text-slate-400" />
                  <span>{copy.addCustomProvider}</span>
                </button>
              </div>
            </div>

            {activeSelection && (
              <div className="mt-10 border-t border-slate-800/90 pt-6">
                <p className="text-xs font-medium text-slate-400 mb-3">
                  Try a prompt with BdcoderAI ({activeSelection.model.name})
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => onSend(prompt, [])}
                      className="rounded-xl border border-slate-800 bg-[#111622] p-3.5 text-left text-xs leading-relaxed text-slate-300 hover:border-blue-500/70 hover:text-slate-100 transition-colors"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="mx-auto max-w-3xl py-6 space-y-6">
            {orderedMessages.map((msg, index) => (
              <MessageRow
                key={msg.id}
                message={msg}
                conversationMessages={messages}
                language={language}
                isStreamingThis={
                  isStreaming && index === orderedMessages.length - 1 && msg.role === 'assistant'
                }
              />
            ))}

            {isCompacting && (
              <div className="rounded-xl border border-blue-500/40 bg-[#0D1322] p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-medium text-blue-300">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Compacting context window into a structured checkpoint…</span>
                </div>
                {compactionLiveText && (
                  <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] text-slate-400">
                    {compactionLiveText}
                  </pre>
                )}
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Bottom Composer Region */}
      <div className="shrink-0 px-4 pb-4 pt-2 sm:px-6 bg-gradient-to-t from-[#090C12] via-[#090C12] to-transparent">
        <Composer
          providers={providers}
          activeSelection={activeSelection}
          isStreaming={isStreaming}
          isCompacting={isCompacting}
          isSyncingModelInfo={isSyncingModelInfo}
          syncError={syncError}
          systemPrompt={systemPrompt}
          temperature={temperature}
          maxTokens={maxTokens}
          language={language}
          contextMetrics={contextMetrics}
          canCompact={canCompact}
          compactionsCount={compactionsCount}
          compactionArchives={compactionArchives}
          draftText={draftText}
          draftAttachments={draftAttachments}
          onDraftTextChange={onDraftTextChange}
          onDraftAttachmentsChange={onDraftAttachmentsChange}
          onSelectModel={onSelectModel}
          onRefreshModelInfo={onRefreshModelInfo}
          onCompactNow={onCompactNow}
          onUpdateParameters={onUpdateParameters}
          onSend={onSend}
          onStop={onStop}
          onOpenSettings={onOpenSettings}
        />
      </div>
    </div>
  );
}
