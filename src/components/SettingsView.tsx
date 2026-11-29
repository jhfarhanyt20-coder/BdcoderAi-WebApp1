import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Globe,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { AppLanguage, CustomProvider, ProviderModelInfo } from '../types/provider';
import { fetchProviderModels, verifyProviderWorkingModels } from '../utils/apiClient';
import { getCopy } from '../utils/i18n';
import { formatTokenCount, isManagedGeminiBaseUrl } from '../utils/modelMetadata';
import { unmarkModelDeleted } from '../utils/storage';
import { ProviderForm } from './ProviderForm';

interface SettingsViewProps {
  providers: CustomProvider[];
  language: AppLanguage;
  onSaveProvider: (provider: CustomProvider) => void;
  onDeleteProvider: (providerId: string) => void;
  onDeleteModel: (providerId: string, modelId: string) => void;
  onUpdateProviderModels: (providerId: string, updatedProvider: CustomProvider) => void;
  onBackToChat: () => void;
}

function isGeminiProvider(provider: CustomProvider): boolean {
  return (
    provider.apiFormat === 'gemini' ||
    isManagedGeminiBaseUrl(provider.baseUrl) ||
    provider.baseUrl.toLowerCase().includes('generativelanguage.googleapis.com')
  );
}

export function SettingsView({
  providers,
  language,
  onSaveProvider,
  onDeleteProvider,
  onDeleteModel,
  onUpdateProviderModels,
  onBackToChat,
}: SettingsViewProps) {
  const copy = getCopy(language);
  const [mode, setMode] = useState<'list' | 'add' | 'edit'>('list');
  const [editingProviderId, setEditingProviderId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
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

  const handleVerifyAndAddWorkingModels = async (provider: CustomProvider) => {
    setVerifyingId(provider.id);
    setSyncNotice(null);
    try {
      const result = await verifyProviderWorkingModels({
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        apiFormat: provider.apiFormat,
      });

      if (result.workingModels.length === 0) {
        setSyncNotice({
          providerId: provider.id,
          ok: false,
          message:
            result.failedModels[0]?.reason ||
            'No working models responded for this API key.',
        });
        return;
      }

      const byId = new Map<string, ProviderModelInfo>();
      for (const existing of provider.models) {
        byId.set(existing.id, existing);
      }
      for (const working of result.workingModels) {
        unmarkModelDeleted(provider.id, working.id);
        byId.set(working.id, working);
      }

      onUpdateProviderModels(provider.id, {
        ...provider,
        models: [...byId.values()],
        updatedAt: Date.now(),
      });

      setSyncNotice({
        providerId: provider.id,
        ok: true,
        message: `Verified ${result.workingModels.length}/${result.testedCount} working models and added them.`,
      });
    } catch (err) {
      setSyncNotice({
        providerId: provider.id,
        ok: false,
        message: err instanceof Error ? err.message : 'Could not verify working models.',
      });
    } finally {
      setVerifyingId(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 pt-6 pb-24 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Settings Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-50">
              {copy.providers}
            </h1>
            <p className="mt-1 text-sm text-slate-400">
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
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 transition-colors whitespace-nowrap shrink-0"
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
              <div className="rounded-xl border border-dashed border-slate-700 bg-[#111622] px-6 py-10 text-center">
                <Server className="mx-auto h-7 w-7 text-slate-400" />
                <h2 className="mt-3 text-sm font-semibold text-slate-100">
                  No custom providers configured
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Add your first custom API provider to start routing prompts.
                </p>
                <button
                  type="button"
                  onClick={() => setMode('add')}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500"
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
                const managedGemini = isManagedGeminiBaseUrl(provider.baseUrl);
                const supportsVerify = isGeminiProvider(provider);

                return (
                  <div
                    key={provider.id}
                    className={`rounded-xl border bg-[#111622] p-4 transition-colors ${
                      isSelectedForEdit
                        ? 'border-blue-500 ring-1 ring-blue-500/20'
                        : 'border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-semibold text-slate-100 truncate">
                          {provider.name}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-slate-400">
                          <span className="inline-flex items-center gap-1 truncate max-w-full">
                            <Globe className="h-3 w-3 shrink-0" />
                            <span className="truncate">{provider.baseUrl}</span>
                          </span>
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            <KeyRound className="h-3 w-3 shrink-0" />
                            <span>
                              {managedGemini
                                ? 'Server Secret'
                                : provider.apiKey
                                  ? `••••${provider.apiKey.slice(-4)}`
                                  : provider.isDemo
                                    ? 'Sandbox'
                                    : 'Missing key'}
                            </span>
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {supportsVerify && (
                          <button
                            type="button"
                            onClick={() => void handleVerifyAndAddWorkingModels(provider)}
                            disabled={verifyingId === provider.id}
                            aria-label={`Test and add working models for ${provider.name}`}
                            title="Test API key & auto-add working Gemini models"
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-700/80 bg-[#0D1119] px-2 text-[11px] font-medium text-blue-300 hover:border-blue-500/70 hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                          >
                            {verifyingId === provider.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Sparkles className="h-3 w-3" />
                            )}
                            <span>Check Models</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleSyncProviderMetadata(provider)}
                          disabled={syncingId === provider.id}
                          aria-label={`Sync models for ${provider.name}`}
                          title="Test connection & refresh model info"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition-colors"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${syncingId === provider.id ? 'animate-spin text-blue-400' : ''}`}
                          />
                        </button>
                        {!managedGemini && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProviderId(provider.id);
                              setMode('edit');
                            }}
                            aria-label={`Edit provider ${provider.name}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-slate-100 transition-colors"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        )}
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
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-red-950/40 hover:text-red-400 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Models summary line (unboxed metadata with per-model permanent delete) */}
                    <div className="mt-3 pt-3 border-t border-slate-800/80">
                      <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
                        <span className="font-medium text-slate-300">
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
                                className="group flex items-center justify-between gap-2 rounded px-1.5 py-1 text-xs hover:bg-slate-800/40"
                              >
                                <span className="font-mono text-slate-200 truncate">
                                  {m.id}
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
                                  {ctx && (
                                    <span className="font-mono tabular-nums text-slate-500">
                                      {ctx} ctx
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => onDeleteModel(provider.id, m.id)}
                                    aria-label={`Delete model ${m.id}`}
                                    title={`Delete ${m.id}`}
                                    className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-red-950/50 hover:text-red-400 transition-colors"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-500">
                          No models added yet — edit or click Check Models to add working models.
                        </p>
                      )}
                    </div>

                    {notice && (
                      <div
                        className={`mt-3 flex items-center gap-1.5 text-xs ${
                          notice.ok ? 'text-emerald-400' : 'text-red-400'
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
                className="w-full rounded-lg border border-slate-800 px-3.5 py-2 text-xs font-medium text-slate-400 hover:bg-slate-800 transition-colors"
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
