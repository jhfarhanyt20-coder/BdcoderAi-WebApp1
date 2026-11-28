import { Loader2, Minimize2, X } from 'lucide-react';
import type { AppLanguage, CompactionArchive } from '../types/provider';
import { AUTO_COMPACT_RATIO, type ContextWindowMetrics } from '../utils/compaction';
import { getCopy } from '../utils/i18n';
import { formatTokenCount } from '../utils/modelMetadata';

interface ContextRingProps {
  metrics: ContextWindowMetrics;
  isOpen: boolean;
  isCompacting: boolean;
  canCompact: boolean;
  compactionsCount: number;
  archives: CompactionArchive[];
  language: AppLanguage;
  onToggle: () => void;
  onClose: () => void;
  onCompactNow: () => void;
}

export function ContextRing({
  metrics,
  isOpen,
  isCompacting,
  canCompact,
  compactionsCount,
  archives,
  language,
  onToggle,
  onClose,
  onCompactNow,
}: ContextRingProps) {
  const copy = getCopy(language);
  const radius = 9;
  const circumference = 2 * Math.PI * radius;
  const clampedPct = Math.max(0, Math.min(100, metrics.percentUsed));
  const strokeDashoffset = circumference - (clampedPct / 100) * circumference;

  const ringStrokeClass =
    clampedPct >= AUTO_COMPACT_RATIO * 100
      ? 'stroke-red-500'
      : clampedPct >= 65
        ? 'stroke-amber-400'
        : 'stroke-blue-500';

  const usedLabel = formatTokenCount(metrics.usedTokens) ?? String(metrics.usedTokens);
  const limitLabel = formatTokenCount(metrics.contextLimit) ?? String(metrics.contextLimit);
  const thresholdLabel =
    formatTokenCount(metrics.thresholdTokens) ?? String(metrics.thresholdTokens);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        aria-label={`Context window usage ${Math.round(clampedPct)}% (${metrics.usedTokens.toLocaleString()} of ${metrics.contextLimit.toLocaleString()} tokens)`}
        title={`Context: ${metrics.usedTokens.toLocaleString()} / ${metrics.contextLimit.toLocaleString()} tokens (auto-compacts at 85%)`}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1119] px-2.5 py-1 text-xs text-slate-300 hover:border-slate-700 hover:bg-slate-800/80 transition-colors whitespace-nowrap shrink-0"
      >
        <span className="relative inline-flex h-5 w-5 items-center justify-center shrink-0">
          {isCompacting ? (
            <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
          ) : (
            <svg width="22" height="22" viewBox="0 0 24 24" className="-rotate-90" aria-hidden="true">
              <circle
                cx="12"
                cy="12"
                r={radius}
                fill="none"
                strokeWidth="2.5"
                className="stroke-slate-800"
              />
              <circle
                cx="12"
                cy="12"
                r={radius}
                fill="none"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                className={`${ringStrokeClass} transition-all duration-300`}
              />
            </svg>
          )}
        </span>
        <span className="font-mono tabular-nums text-[11px] text-slate-200">
          {clampedPct < 1 && metrics.usedTokens > 0
            ? '<1%'
            : `${Math.round(clampedPct)}%`}
        </span>
        <span className="hidden sm:inline font-mono tabular-nums text-[11px] text-slate-400">
          {usedLabel}/{limitLabel}
        </span>
      </button>

      {/* Popover Inspector */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="Context window and compaction status"
          className="absolute bottom-full right-0 z-40 mb-2 w-[310px] sm:w-[370px] max-h-[68vh] overflow-y-auto rounded-xl border border-slate-700/80 bg-[#111622] shadow-2xl p-4 space-y-3.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">{copy.contextWindow}</h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Auto-compacts into a structured checkpoint at 85% ({thresholdLabel}).
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close context window details"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Ring + headline metrics */}
          <div className="flex items-center gap-4 rounded-lg border border-slate-800 bg-[#0B0F17] p-3">
            <div className="relative h-14 w-14 shrink-0">
              <svg width="56" height="56" viewBox="0 0 56 56" className="-rotate-90">
                <circle
                  cx="28"
                  cy="28"
                  r="22"
                  fill="none"
                  strokeWidth="5"
                  className="stroke-slate-800"
                />
                <circle
                  cx="28"
                  cy="28"
                  r="22"
                  fill="none"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 22}
                  strokeDashoffset={2 * Math.PI * 22 - (clampedPct / 100) * 2 * Math.PI * 22}
                  className={`${ringStrokeClass} transition-all duration-300`}
                />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center font-mono text-xs font-semibold tabular-nums text-slate-100">
                {Math.round(clampedPct)}%
              </span>
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="font-mono text-sm font-semibold tabular-nums text-slate-100">
                {metrics.usedTokens.toLocaleString()}{' '}
                <span className="text-xs font-normal text-slate-400">
                  / {metrics.contextLimit.toLocaleString()} tokens
                </span>
              </div>
              <div className="text-xs text-slate-400 font-mono tabular-nums">
                {metrics.remainingTokens.toLocaleString()} tokens remaining
              </div>
              {/* Progress bar with 85% trigger marker */}
              <div className="relative h-1.5 w-full rounded-full bg-slate-800 overflow-hidden mt-1.5">
                <div
                  className={`h-full transition-all duration-300 ${
                    clampedPct >= 85
                      ? 'bg-red-500'
                      : clampedPct >= 65
                        ? 'bg-amber-400'
                        : 'bg-blue-500'
                  }`}
                  style={{ width: `${Math.min(100, clampedPct)}%` }}
                />
                <div
                  aria-hidden="true"
                  title="85% Auto-compact threshold"
                  className="absolute top-0 bottom-0 w-0.5 bg-amber-300/90"
                  style={{ left: '85%' }}
                />
              </div>
            </div>
          </div>

          {/* Token breakdown */}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-1.5">
              <dt className="text-slate-400">System</dt>
              <dd className="font-mono tabular-nums text-slate-200">
                {metrics.systemTokens.toLocaleString()}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-1.5">
              <dt className="text-slate-400">History</dt>
              <dd className="font-mono tabular-nums text-slate-200">
                {metrics.messagesTokens.toLocaleString()}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-1.5">
              <dt className="text-slate-400">Attachments</dt>
              <dd className="font-mono tabular-nums text-slate-200">
                {metrics.attachmentTokens.toLocaleString()}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-1.5">
              <dt className="text-slate-400">Compactions</dt>
              <dd className="font-mono tabular-nums text-slate-200">{compactionsCount}</dd>
            </div>
          </dl>

          {/* Manual compact trigger */}
          <button
            type="button"
            onClick={onCompactNow}
            disabled={!canCompact || isCompacting}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-blue-500/40 bg-blue-600/15 px-3 py-2 text-xs font-medium text-blue-300 hover:bg-blue-600/25 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            {isCompacting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Minimize2 className="h-3.5 w-3.5" />
            )}
            <span>{isCompacting ? copy.compacting : copy.compactNow}</span>
          </button>

          {/* Recent compaction archives */}
          {archives.length > 0 && (
            <div className="border-t border-slate-800 pt-2.5 space-y-1.5">
              <span className="block text-[11px] font-medium text-slate-400">
                Saved Checkpoint Archives ({archives.length})
              </span>
              {archives.map((arch) => (
                <div
                  key={arch.id}
                  className="rounded-md border border-slate-800 bg-[#0B0F17] px-2.5 py-1.5 text-[11px] text-slate-400 font-mono tabular-nums flex items-center justify-between gap-2"
                >
                  <span>
                    {arch.reason === 'auto' ? '85% Auto' : 'Manual'} · {arch.messageCount} msgs
                  </span>
                  <span className="text-slate-300">
                    {formatTokenCount(arch.beforeTokens) ?? arch.beforeTokens} →{' '}
                    {formatTokenCount(arch.afterTokens) ?? arch.afterTokens}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
