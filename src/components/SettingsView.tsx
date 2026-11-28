import { useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Globe,
  KeyRound,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  AlertCircle,
} from 'lucide-react';
import type { AppLanguage, CustomProvider } from '../types/provider';
import { fetchProviderModels } from '../utils/apiClient';
import { getCopy } from '../utils/i18n';
import { formatTokenCount } from '../utils/modelMetadata';
import { ProviderForm } from './ProviderForm';

interface SettingsViewProps {
  providers: CustomProvider[];
  language: AppLanguage;
  onSaveProvider: (provider: CustomProvider) => void;
  onDeleteProvider: (providerId: string) => void;
  onUpdateProviderModels: (providerId: string, updatedProvider: CustomProvider) => void;
  onBackToChat: () => void;
}

export function SettingsView({
  providers,
  language,
  onSaveProvider,
  onDeleteProvider,
  onUpdateProviderModels,
  onBackToChat,
}: SettingsViewProps) {
  const copy = getCopy(language);
  const [mode, setMode] = useState<'list' | 'add' | 'edit'>('list');
  const [editingProviderId, setEditingProviderId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<{
    providerId: string;
    ok: boolean;
    message: string;
  } | null>(null);

  const editingProvider =
    mode === 'edit' ? providers.find((p) => p.id === editingProviderId) ?? null : null;

  const handleSyncProviderMetadata = async (provider: CustomProvider) => {
    setSyncingId(provider.id);
    setSyncNotice(null);
    try {
      const result = await fetchProviderModels({
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        apiFormat: provider.apiFormat,
      });

      const remoteById = new Map(result.models.map((m) => [m.id, m]));
      const mergedModels = provider.models.map((existing) => {
        const fresh = remoteById.get(existing.id);
        return fresh ? { ...existing, ...fresh } : existing;
      });

      onUpdateProviderModels(provider.id, {
        ...provider,
        models: mergedModels,
        updatedAt: Date.now(),
      });

      setSyncNotice({
        providerId: provider.id,
        ok: true,
        message: `Connected (${result.models.length} models available from provider).`,
      });
    } catch (err) {
      setSyncNotice({
        providerId: provider.id,
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to connect to provider.',
      });
    } finally {
      setSyncingId(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 pt-6 pb-24 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Settings Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              {copy.providers}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Configure custom API endpoints like Z Code AI, OpenRouter, OpenAI, Anthropic, or Gemini.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            {mode === 'list' && (
              <button
                type="button"
                onClick={() => {
                  setEditingProviderId(null);
                  setMode('add');
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>{copy.addCustomProvider}</span>
              </button>
            )}
          </div>
        </div>

        {/* Main 2-column workspace on desktop when adding/editing, or full provider grid */}
        <div
          className={
            mode !== 'list'
              ? 'grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-6 items-start'
              : 'space-y-4'
          }
        >
          {/* Configured Providers List */}
          <section aria-label="Configured providers" className="space-y-3">
            {providers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-6 py-10 text-center">
                <Server className="mx-auto h-7 w-7 text-slate-400" />
                <h2 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  No custom providers configured
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Add your first custom API provider to start routing prompts.
                </p>
                <button
                  type="button"
                  onClick={() => setMode('add')}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
                >
                  <Plus className="h-4 w-4" />
                  <span>{copy.addCustomProvider}</span>
                </button>
              </div>
            ) : (
              providers.map((provider) => {
                const isSelectedForEdit = mode === 'edit' && editingProviderId === provider.id;
                const notice =
                  syncNotice && syncNotice.providerId === provider.id ? syncNotice : null;

                return (
                  <div
                    key={provider.id}
                    className={`rounded-xl border bg-white dark:bg-slate-900 p-4 transition-colors ${
                      isSelectedForEdit
                        ? 'border-blue-500 ring-1 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {provider.name}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1 truncate max-w-full">
                            <Globe className="h-3 w-3 shrink-0" />
                            <span className="truncate">{provider.baseUrl}</span>
                          </span>
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            <KeyRound className="h-3 w-3 shrink-0" />
                            <span>
                              {provider.apiKey
                                ? `••••${provider.apiKey.slice(-4)}`
                                : provider.isDemo
                                  ? 'Sandbox'
                                  : 'Missing key'}
                            </span>
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleSyncProviderMetadata(provider)}
                          disabled={syncingId === provider.id}
                          aria-label={`Sync models for ${provider.name}`}
                          title="Test connection & refresh model info"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${syncingId === provider.id ? 'animate-spin text-blue-600' : ''}`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProviderId(provider.id);
                            setMode('edit');
                          }}
                          aria-label={`Edit provider ${provider.name}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (editingProviderId === provider.id) {
                              setEditingProviderId(null);
                              setMode('list');
                            }
                            onDeleteProvider(provider.id);
                          }}
                          aria-label={`Delete provider ${provider.name}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Models summary line (unboxed metadata) */}
                    <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80">
                      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {provider.models.length} {provider.models.length === 1 ? 'model' : 'models'}
                        </span>
                        <span className="font-mono">{provider.apiFormat}</span>
                      </div>

                      {provider.models.length > 0 ? (
                        <ul className="space-y-1">
                          {provider.models.map((m) => {
                            const ctx = formatTokenCount(m.contextLength);
                            return (
                              <li
                                key={m.id}
                                className="flex items-center justify-between gap-2 text-xs"
                              >
                                <span className="font-mono text-slate-800 dark:text-slate-200 truncate">
                                  {m.id}
                                </span>
                                {ctx && (
                                  <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                                    {ctx} ctx
                                  </span>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-400 dark:text-slate-500">
                          No models added yet — edit to add models.
                        </p>
                      )}
                    </div>

                    {notice && (
                      <div
                        className={`mt-3 flex items-center gap-1.5 text-xs ${
                          notice.ok
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {notice.ok ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{notice.message}</span>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {mode !== 'list' && (
              <button
                type="button"
                onClick={onBackToChat}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {copy.backToChat}
              </button>
            )}
          </section>

          {/* Add / Edit Form Panel */}
          {mode !== 'list' && (
            <ProviderForm
              key={editingProvider?.id ?? 'new-provider'}
              initialProvider={editingProvider}
              language={language}
              onSave={(saved) => {
                onSaveProvider(saved);
                setMode('list');
                setEditingProviderId(null);
              }}
              onCancel={() => {
                setMode('list');
                setEditingProviderId(null);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
