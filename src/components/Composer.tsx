import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Check,
  ChevronDown,
  FileArchive,
  FileCode2,
  FileText,
  Info,
  Loader2,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import type {
  ActiveModelSelection,
  AppLanguage,
  ChatAttachment,
  CompactionArchive,
  CustomProvider,
} from '../types/provider';
import type { ContextWindowMetrics } from '../utils/compaction';
import { getCopy } from '../utils/i18n';
import {
  formatPricingSummary,
  formatTokenCount,
  getCapabilityLabels,
} from '../utils/modelMetadata';
import { formatFileSize, processUploadedFile } from '../utils/zipArtifacts';
import { ContextRing } from './ContextRing';

interface ComposerProps {
  providers: CustomProvider[];
  activeSelection: ActiveModelSelection | null;
  isStreaming: boolean;
  isCompacting: boolean;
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

export function Composer({
  providers,
  activeSelection,
  isStreaming,
  isCompacting,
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
}: ComposerProps) {
  const copy = getCopy(language);
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [infoOpen, setInfoOpen] = useState(false);
  const [paramsOpen, setParamsOpen] = useState(false);
  const [ringOpen, setRingOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [processingFiles, setProcessingFiles] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [expandedZipId, setExpandedZipId] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [draftText]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (composerRef.current && !composerRef.current.contains(e.target as Node)) {
        setSelectorOpen(false);
        setInfoOpen(false);
        setParamsOpen(false);
        setRingOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const groupedModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return providers
      .map((provider) => {
        const models = provider.models.filter((m) => {
          if (!q) return true;
          return (
            m.id.toLowerCase().includes(q) ||
            m.name.toLowerCase().includes(q) ||
            provider.name.toLowerCase().includes(q)
          );
        });
        return { provider, models };
      })
      .filter((group) => group.models.length > 0);
  }, [providers, modelSearch]);

  const activeModel = activeSelection?.model ?? null;
  const activeProvider = activeSelection?.provider ?? null;

  const inlineSpecs = useMemo(() => {
    if (!activeModel) return [];
    const ctx = formatTokenCount(activeModel.contextLength);
    const out = formatTokenCount(activeModel.maxOutputTokens);
    const price = formatPricingSummary(activeModel.pricing);
    const caps = getCapabilityLabels(activeModel.capabilities);

    const parts: string[] = [];
    if (ctx) parts.push(`${ctx} ctx`);
    if (out) parts.push(`${out} out`);
    if (price) parts.push(price);
    if (caps.length > 0) parts.push(caps.slice(0, 3).join(' · '));
    return parts;
  }, [activeModel]);

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setAttachError(null);
    setProcessingFiles(true);

    const nextAttachments: ChatAttachment[] = [...draftAttachments];
    const errors: string[] = [];

    for (const file of files) {
      if (nextAttachments.length >= 12) {
        errors.push('Maximum 12 attachments per message.');
        break;
      }
      try {
        const processed = await processUploadedFile(file);
        nextAttachments.push(processed);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : `Could not attach ${file.name}.`);
      }
    }

    onDraftAttachmentsChange(nextAttachments);
    if (errors.length > 0) {
      setAttachError(errors[0]);
    }
    setProcessingFiles(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRemoveAttachment = (attId: string) => {
    onDraftAttachmentsChange(draftAttachments.filter((a) => a.id !== attId));
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.files;
    if (items && items.length > 0) {
      e.preventDefault();
      void handleFilesSelected(items);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!composerRef.current?.contains(e.relatedTarget as Node)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) {
      void handleFilesSelected(e.dataTransfer.files);
    }
  };

  const handleSubmit = () => {
    const trimmed = draftText.trim();
    if ((!trimmed && draftAttachments.length === 0) || isStreaming || isCompacting || !activeSelection) {
      return;
    }
    const hasZip = draftAttachments.some((a) => a.kind === 'zip');
    const effectiveText =
      trimmed ||
      (hasZip
        ? `Inspect the auto-extracted ZIP archive (${draftAttachments
            .filter((a) => a.kind === 'zip')
            .map((a) => a.name)
            .join(', ')}), review the project files, and prepare the updated final ZIP.`
        : `Analyze the attached ${draftAttachments.length === 1 ? draftAttachments[0].name : `${draftAttachments.length} files`}.`);
    onSend(effectiveText, draftAttachments);
    onDraftTextChange('');
    onDraftAttachmentsChange([]);
    setExpandedZipId(null);
    setAttachError(null);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div
      ref={composerRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative mx-auto w-full max-w-3xl"
    >
      {/* Hidden universal file input — intentionally omits accept attribute so .zip files are never greyed out on Android/OS pickers */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        aria-label={copy.attachFiles}
        onChange={(e) => {
          if (e.target.files) void handleFilesSelected(e.target.files);
        }}
        className="sr-only"
      />

      {/* Model Selector Popover */}
      {selectorOpen && (
        <div
          role="dialog"
          aria-label="Select model"
          className="absolute bottom-full left-0 z-40 mb-2 w-full sm:w-[440px] rounded-xl border border-slate-700/80 bg-[#111622] shadow-2xl overflow-hidden"
        >
          <div className="flex items-center gap-2 border-b border-slate-800 px-3 py-2.5">
            <Search className="h-4 w-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={modelSearch}
              onChange={(e) => setModelSearch(e.target.value)}
              placeholder="Search models or providers..."
              aria-label="Search available models"
              autoFocus
              className="flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setSelectorOpen(false)}
              aria-label="Close model selector"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/80">
            {groupedModels.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-400">
                No matching models found. Add providers or models in Settings.
              </div>
            ) : (
              groupedModels.map(({ provider, models }) => (
                <div key={provider.id} className="py-1.5">
                  <div className="flex items-center justify-between px-3.5 py-1 text-xs font-medium text-slate-400">
                    <span>{provider.name}</span>
                    <span className="font-mono text-[11px] text-slate-500 truncate max-w-[180px]">
                      {provider.baseUrl}
                    </span>
                  </div>
                  {models.map((model) => {
                    const isCurrent =
                      activeProvider?.id === provider.id && activeModel?.id === model.id;
                    const ctx = formatTokenCount(model.contextLength);
                    const price = formatPricingSummary(model.pricing);
                    const meta = [ctx ? `${ctx} ctx` : null, price]
                      .filter(Boolean)
                      .join(' · ');

                    return (
                      <button
                        key={`${provider.id}:${model.id}`}
                        type="button"
                        onClick={() => {
                          onSelectModel(provider.id, model.id);
                          setSelectorOpen(false);
                          setModelSearch('');
                        }}
                        className={`flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left transition-colors ${
                          isCurrent
                            ? 'bg-blue-500/15'
                            : 'hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-slate-100 truncate">
                            {model.name}
                          </div>
                          <div className="text-xs font-mono tabular-nums text-slate-400 truncate">
                            {model.id}
                            {meta ? ` · ${meta}` : ''}
                          </div>
                        </div>
                        {isCurrent && (
                          <Check className="h-4 w-4 text-blue-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          <div className="border-t border-slate-800 bg-[#0D1119] px-3 py-2">
            <button
              type="button"
              onClick={() => {
                setSelectorOpen(false);
                onOpenSettings();
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium text-blue-400 hover:bg-blue-500/10 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{copy.addCustomProvider}</span>
            </button>
          </div>
        </div>
      )}

      {/* Auto-Fetched Model Info Inspector Popover */}
      {infoOpen && activeSelection && (
        <div
          role="dialog"
          aria-label="Provider model information"
          className="absolute bottom-full right-0 z-40 mb-2 w-full sm:w-[440px] max-h-[65vh] overflow-y-auto rounded-xl border border-slate-700/80 bg-[#111622] shadow-2xl p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-50 truncate">
                {activeSelection.model.name}
              </h3>
              <p className="font-mono text-xs text-slate-400 truncate">
                {activeSelection.model.id}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onRefreshModelInfo}
                disabled={isSyncingModelInfo}
                aria-label={copy.refreshInfo}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3 w-3 ${isSyncingModelInfo ? 'animate-spin text-blue-400' : ''}`}
                />
                <span>Sync</span>
              </button>
              <button
                type="button"
                onClick={() => setInfoOpen(false)}
                aria-label="Close model info"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:text-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {activeSelection.model.description && (
            <p className="text-xs leading-relaxed text-slate-300">
              {activeSelection.model.description}
            </p>
          )}

          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-slate-800 pt-3 text-xs">
            <div>
              <dt className="text-slate-500">Provider</dt>
              <dd className="mt-0.5 font-medium text-slate-100 truncate">
                {activeSelection.provider.name}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Agent Identity</dt>
              <dd className="mt-0.5 font-mono text-blue-300 truncate">BdcoderAI</dd>
            </div>
            <div>
              <dt className="text-slate-500">Context Window</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-slate-100">
                {activeSelection.model.contextLength
                  ? `${activeSelection.model.contextLength.toLocaleString()} tokens`
                  : '128,000 tokens'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Max Output</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-slate-100">
                {activeSelection.model.maxOutputTokens
                  ? `${activeSelection.model.maxOutputTokens.toLocaleString()} tokens`
                  : 'Provider default'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Pricing</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-slate-100">
                {formatPricingSummary(activeSelection.model.pricing) ?? 'Not reported'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Modalities</dt>
              <dd className="mt-0.5 text-slate-200">
                {activeSelection.model.inputModalities?.join(', ') || 'text, files, zip'}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-slate-500">Capabilities</dt>
              <dd className="mt-0.5 text-slate-200">
                {getCapabilityLabels(activeSelection.model.capabilities).join(' · ') || 'Text Chat · Streaming'}
              </dd>
            </div>
          </dl>

          {syncError && (
            <p className="text-xs text-amber-400 border-t border-slate-800 pt-2">
              {syncError}
            </p>
          )}
        </div>
      )}

      {/* Parameters Popover */}
      {paramsOpen && (
        <div
          role="dialog"
          aria-label="Generation parameters"
          className="absolute bottom-full right-0 z-40 mb-2 w-full sm:w-[380px] rounded-xl border border-slate-700/80 bg-[#111622] shadow-2xl p-4 space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-50">
              Request Parameters
            </h3>
            <button
              type="button"
              onClick={() => setParamsOpen(false)}
              aria-label="Close request parameters"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div>
            <label
              htmlFor="composer-system-prompt"
              className="block text-xs font-medium text-slate-400 mb-1"
            >
              {copy.systemPrompt}
            </label>
            <textarea
              id="composer-system-prompt"
              rows={3}
              value={systemPrompt}
              onChange={(e) =>
                onUpdateParameters({
                  systemPrompt: e.target.value,
                  temperature,
                  maxTokens,
                })
              }
              placeholder="Optional extra instructions (BdcoderAI identity is applied automatically)..."
              className="w-full rounded-lg border border-slate-700 bg-[#090C12] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="composer-temperature"
                className="flex items-center justify-between text-xs font-medium text-slate-400 mb-1"
              >
                <span>{copy.temperature}</span>
                <span className="font-mono tabular-nums text-slate-100">
                  {temperature.toFixed(1)}
                </span>
              </label>
              <input
                id="composer-temperature"
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={temperature}
                onChange={(e) =>
                  onUpdateParameters({
                    systemPrompt,
                    temperature: Number(e.target.value),
                    maxTokens,
                  })
                }
                className="w-full accent-blue-500"
              />
            </div>

            <div>
              <label
                htmlFor="composer-max-tokens"
                className="block text-xs font-medium text-slate-400 mb-1"
              >
                {copy.maxOutputTokens}
              </label>
              <input
                id="composer-max-tokens"
                type="number"
                min={64}
                max={128000}
                step={256}
                value={maxTokens ?? ''}
                placeholder="Auto"
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  onUpdateParameters({
                    systemPrompt,
                    temperature,
                    maxTokens: raw ? Number(raw) : undefined,
                  });
                }}
                className="w-full rounded-md border border-slate-700 bg-[#090C12] px-2.5 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>
        </div>
      )}

      {/* Main Composer Card */}
      <div
        className={`rounded-2xl border bg-[#111622] shadow-lg transition-colors ${
          isDragging
            ? 'border-blue-500 ring-2 ring-blue-500/25'
            : 'border-slate-800 focus-within:border-blue-500/70'
        }`}
      >
        {/* Top strip inside Composer: Live auto-fetched model metadata */}
        <div
          data-testid="composer-model-info-strip"
          className="flex items-center justify-between gap-3 border-b border-slate-800/80 px-4 py-2 text-xs"
        >
          {activeSelection ? (
            <div className="flex items-center gap-2 min-w-0 flex-1 text-slate-400">
              <span className="font-medium text-slate-200 whitespace-nowrap shrink-0">
                {activeSelection.provider.name}
              </span>
              <span aria-hidden="true" className="shrink-0">
                ·
              </span>
              {isSyncingModelInfo ? (
                <span className="inline-flex items-center gap-1 text-blue-400 truncate">
                  <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                  <span className="truncate">Syncing model info…</span>
                </span>
              ) : inlineSpecs.length > 0 ? (
                <span className="font-mono tabular-nums truncate">
                  {inlineSpecs.join(' · ')}
                </span>
              ) : (
                <span className="font-mono truncate">{activeSelection.model.id}</span>
              )}
            </div>
          ) : (
            <span className="text-slate-400 truncate">
              No model selected — add a custom provider in Settings to begin.
            </span>
          )}

          {activeSelection && (
            <button
              type="button"
              onClick={() => {
                setInfoOpen((prev) => !prev);
                setSelectorOpen(false);
                setParamsOpen(false);
                setRingOpen(false);
              }}
              aria-expanded={infoOpen}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Info className="h-3.5 w-3.5" />
              <span>{copy.modelInfo}</span>
            </button>
          )}
        </div>

        {/* Attached Files / Photos / ZIP Preview Tray */}
        {(draftAttachments.length > 0 || processingFiles || attachError) && (
          <div className="border-b border-slate-800/70 px-4 py-2.5 space-y-2">
            {draftAttachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {draftAttachments.map((att) => {
                  const isZipExpanded = att.kind === 'zip' && expandedZipId === att.id;
                  return (
                    <div
                      key={att.id}
                      className="flex items-center gap-2 rounded-lg border border-slate-700/80 bg-[#0B0F17] pl-2 pr-1.5 py-1.5 max-w-[270px]"
                    >
                      {att.kind === 'image' && att.dataUrl ? (
                        <img
                          src={att.dataUrl}
                          alt={att.name}
                          className="h-8 w-8 rounded object-cover shrink-0 border border-slate-700"
                        />
                      ) : att.kind === 'zip' ? (
                        <FileArchive className="h-4 w-4 text-amber-400 shrink-0" />
                      ) : att.kind === 'text' ? (
                        <FileCode2 className="h-4 w-4 text-blue-400 shrink-0" />
                      ) : (
                        <FileText className="h-4 w-4 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-slate-200 truncate">
                          {att.name}
                        </div>
                        <div className="text-[10px] font-mono tabular-nums text-slate-400 truncate">
                          {att.kind === 'zip' ? (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedZipId((prev) => (prev === att.id ? null : att.id))
                              }
                              className="text-amber-300/90 hover:text-amber-200 underline decoration-amber-500/40 underline-offset-2"
                            >
                              {att.zipEntries?.length ?? 0} files extracted · {formatFileSize(att.size)}
                              {isZipExpanded ? ' (hide)' : ' (view)'}
                            </button>
                          ) : (
                            formatFileSize(att.size)
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (expandedZipId === att.id) setExpandedZipId(null);
                          handleRemoveAttachment(att.id);
                        }}
                        aria-label={`Remove attachment ${att.name}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-800 hover:text-slate-100 shrink-0"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Expandable Auto-Extracted ZIP File List */}
            {expandedZipId &&
              (() => {
                const zipAtt = draftAttachments.find(
                  (a) => a.id === expandedZipId && a.kind === 'zip',
                );
                if (!zipAtt?.zipEntries?.length) return null;
                return (
                  <div
                    data-testid="composer-zip-preview"
                    className="rounded-lg border border-slate-800 bg-[#090C12] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 pb-1.5 text-[11px] text-slate-400">
                      <span className="font-medium text-slate-200 truncate">
                        Extracted from {zipAtt.name} ({zipAtt.zipEntries.length} files
                        {zipAtt.skippedCount ? ` · ${zipAtt.skippedCount} junk skipped` : ''})
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedZipId(null)}
                        className="text-slate-500 hover:text-slate-200 shrink-0"
                      >
                        Hide
                      </button>
                    </div>
                    <ul className="max-h-32 overflow-y-auto divide-y divide-slate-800/60 font-mono text-[11px] text-slate-300">
                      {zipAtt.zipEntries.map((entry) => (
                        <li
                          key={entry.path}
                          className="flex items-center justify-between gap-2 py-1"
                        >
                          <span className="truncate">{entry.path}</span>
                          <span className="text-slate-500 tabular-nums shrink-0">
                            {formatFileSize(entry.size)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })()}

            {processingFiles && (
              <div className="flex items-center gap-1.5 text-xs text-blue-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Extracting & reading attached files…</span>
              </div>
            )}

            {attachError && (
              <div className="flex items-center gap-1.5 text-xs text-red-400">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{attachError}</span>
              </div>
            )}
          </div>
        )}

        {/* Message Input Area */}
        <div className="px-4 pt-3 pb-2">
          <textarea
            ref={textareaRef}
            rows={2}
            value={draftText}
            onChange={(e) => onDraftTextChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            disabled={!activeSelection}
            aria-label="Message input"
            placeholder={
              isDragging
                ? 'Drop files, photos, or ZIP archives to attach...'
                : activeSelection
                  ? copy.composerPlaceholder
                  : 'Add a provider and model in Settings to start chatting...'
            }
            className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-slate-100 placeholder:text-slate-500 focus:outline-none disabled:opacity-60"
          />
        </div>

        {/* Bottom Controls Bar inside Composer: Attach + Model Selector + Context Ring + Params + Send */}
        <div className="flex items-center justify-between gap-2 px-3 pb-3 pt-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={!activeSelection || processingFiles}
              aria-label={copy.attachFiles}
              title={copy.attachFiles}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-[#0D1119] text-slate-300 hover:border-slate-700 hover:bg-slate-800/80 hover:text-slate-100 disabled:opacity-40 transition-colors shrink-0"
            >
              <Paperclip className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectorOpen((prev) => !prev);
                setInfoOpen(false);
                setParamsOpen(false);
                setRingOpen(false);
              }}
              aria-expanded={selectorOpen}
              aria-label="Select active model"
              className="inline-flex max-w-[160px] sm:max-w-[240px] items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0D1119] px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:border-slate-700 hover:bg-slate-800/80 transition-colors whitespace-nowrap"
            >
              <span className="truncate">
                {activeSelection ? activeSelection.model.name : copy.selectModel}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                setParamsOpen((prev) => !prev);
                setSelectorOpen(false);
                setInfoOpen(false);
                setRingOpen(false);
              }}
              aria-label="Configure request parameters"
              aria-expanded={paramsOpen}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition-colors shrink-0"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Live Context Window & Token Ring */}
            <ContextRing
              metrics={contextMetrics}
              isOpen={ringOpen}
              isCompacting={isCompacting}
              canCompact={canCompact}
              compactionsCount={compactionsCount}
              archives={compactionArchives}
              language={language}
              onToggle={() => {
                setRingOpen((prev) => !prev);
                setSelectorOpen(false);
                setInfoOpen(false);
                setParamsOpen(false);
              }}
              onClose={() => setRingOpen(false)}
              onCompactNow={() => {
                setRingOpen(false);
                onCompactNow();
              }}
            />

            {isStreaming ? (
              <button
                type="button"
                onClick={onStop}
                aria-label="Stop generating"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3.5 py-1.5 text-xs font-medium text-slate-900 hover:bg-white transition-colors whitespace-nowrap shrink-0"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>{copy.stop}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={
                  (!draftText.trim() && draftAttachments.length === 0) ||
                  !activeSelection ||
                  isCompacting
                }
                aria-label="Send message"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
              >
                <span>{copy.send}</span>
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
