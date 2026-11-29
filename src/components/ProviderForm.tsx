import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  ApiFormat,
  AppLanguage,
  CustomProvider,
  ProviderModelInfo,
} from '../types/provider';
import {
  fetchProviderModels,
  fetchSingleModelInfo,
  verifyProviderWorkingModels,
} from '../utils/apiClient';
import { getCopy } from '../utils/i18n';
import {
  filterAndRankModels,
  formatPricingSummary,
  formatTokenCount,
  getCapabilityLabels,
  isDemoBaseUrl,
  mergeModelMetadata,
  normalizeBaseUrl,
  validateProviderDraft,
} from '../utils/modelMetadata';
import { PROVIDER_PRESETS } from '../utils/storage';

interface ProviderFormProps {
  initialProvider?: CustomProvider | null;
  language: AppLanguage;
  onSave: (provider: CustomProvider) => void;
  onCancel: () => void;
}

export function ProviderForm({
  initialProvider,
  language,
  onSave,
  onCancel,
}: ProviderFormProps) {
  const copy = getCopy(language);
  const isEditing = Boolean(initialProvider);

  const [name, setName] = useState(initialProvider?.name ?? '');
  const [baseUrl, setBaseUrl] = useState(initialProvider?.baseUrl ?? '');
  const [apiKey, setApiKey] = useState(initialProvider?.apiKey ?? '');
  const [apiFormat, setApiFormat] = useState<ApiFormat>(initialProvider?.apiFormat ?? 'auto');
  const [showApiKey, setShowApiKey] = useState(false);

  const [addedModels, setAddedModels] = useState<ProviderModelInfo[]>(
    initialProvider?.models ?? [],
  );

  // Live model auto-fetch state
  const [modelQuery, setModelQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [remoteModels, setRemoteModels] = useState<ProviderModelInfo[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [verifyingWorking, setVerifyingWorking] = useState(false);
  const [verifySummary, setVerifySummary] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fetchedSignature, setFetchedSignature] = useState<string>('');
  const [resolvedEndpoint, setResolvedEndpoint] = useState<string>('');

  const [validationErrors, setValidationErrors] = useState<{
    name?: string;
    baseUrl?: string;
    apiKey?: string;
  }>({});

  const abortRef = useRef<AbortController | null>(null);
  const dropdownContainerRef = useRef<HTMLDivElement | null>(null);

  const currentSignature = `${normalizeBaseUrl(baseUrl)}|${apiKey.trim()}|${apiFormat}`;

  const triggerFetchModels = useCallback(
    async (force = false) => {
      const normalizedUrl = normalizeBaseUrl(baseUrl);
      if (!normalizedUrl) {
        setFetchError('Enter a Base URL above to fetch models automatically.');
        return;
      }

      if (!force && fetchedSignature === currentSignature && remoteModels.length > 0) {
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setFetchingModels(true);
      setFetchError(null);

      try {
        const result = await fetchProviderModels({
          baseUrl: normalizedUrl,
          apiKey: apiKey.trim(),
          apiFormat,
          signal: controller.signal,
        });
        setRemoteModels(result.models);
        setFetchedSignature(currentSignature);
        setResolvedEndpoint(result.endpointUsed);
        if (result.models.length === 0) {
          setFetchError('Provider returned an empty model list. You can still add a custom model ID manually.');
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setFetchError(err instanceof Error ? err.message : 'Failed to fetch models from provider.');
      } finally {
        if (abortRef.current === controller) {
          setFetchingModels(false);
        }
      }
    },
    [apiFormat, apiKey, baseUrl, currentSignature, fetchedSignature, remoteModels.length],
  );

  // Close autocomplete dropdown on outside click
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (
        dropdownContainerRef.current &&
        !dropdownContainerRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  // Cleanup active fetch on unmount
  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  // Proactively pre-fetch live models once the user enters a valid Base URL + API Key (or sandbox URL)
  useEffect(() => {
    const normalizedUrl = normalizeBaseUrl(baseUrl);
    const hasValidHost =
      isDemoBaseUrl(normalizedUrl) ||
      (() => {
        try {
          const parsed = new URL(normalizedUrl);
          return parsed.protocol === 'https:' && parsed.hostname.includes('.');
        } catch {
          return false;
        }
      })();

    if (!hasValidHost) return;
    if (!isDemoBaseUrl(normalizedUrl) && apiKey.trim().length < 6) return;
    if (fetchedSignature === currentSignature) return;

    const timer = window.setTimeout(() => {
      void triggerFetchModels(false);
    }, 550);

    return () => window.clearTimeout(timer);
  }, [apiFormat, apiKey, baseUrl, currentSignature, fetchedSignature, triggerFetchModels]);

  // Automatically fetch models from provider as soon as the user types the very first letter
  const handleModelQueryChange = (value: string) => {
    setModelQuery(value);
    setHighlightedIdx(0);

    if (value.trim().length >= 1) {
      setDropdownOpen(true);
      const normalizedUrl = normalizeBaseUrl(baseUrl);
      if (normalizedUrl && fetchedSignature !== currentSignature && !fetchingModels) {
        void triggerFetchModels(false);
      }
    } else if (remoteModels.length > 0) {
      setDropdownOpen(true);
    } else {
      setDropdownOpen(false);
    }
  };

  const addedIdSet = useMemo(() => new Set(addedModels.map((m) => m.id)), [addedModels]);

  const filteredSuggestions = useMemo(() => {
    const ranked = filterAndRankModels(remoteModels, modelQuery);
    return ranked.slice(0, 30);
  }, [remoteModels, modelQuery]);

  const handleAddModelObject = (model: ProviderModelInfo) => {
    if (addedIdSet.has(model.id)) return;
    setAddedModels((prev) => [...prev, model]);
    setModelQuery('');
    setHighlightedIdx(0);
    setDropdownOpen(false);
  };

  const handleAddCustomModelId = () => {
    const trimmed = modelQuery.trim();
    if (!trimmed || addedIdSet.has(trimmed)) return;
    const manualModel: ProviderModelInfo = {
      id: trimmed,
      name: trimmed,
      capabilities: { streaming: true },
      fetchedAt: Date.now(),
    };
    setAddedModels((prev) => [...prev, manualModel]);
    setModelQuery('');
    setDropdownOpen(false);

    // Hydrate specs for the manually added model ID in the background
    const normalizedUrl = normalizeBaseUrl(baseUrl);
    if (normalizedUrl) {
      void fetchSingleModelInfo({
        baseUrl: normalizedUrl,
        apiKey: apiKey.trim(),
        apiFormat,
        modelId: trimmed,
      })
        .then((res) => {
          setAddedModels((prev) =>
            prev.map((m) => (m.id === trimmed ? mergeModelMetadata(res.model, m) : m)),
          );
          if (res.endpointUsed) {
            setResolvedEndpoint(res.endpointUsed);
          }
        })
        .catch(() => {
          // Keep manual model entry cleanly
        });
    }
  };

  const handleRemoveAddedModel = (modelId: string) => {
    setAddedModels((prev) => prev.filter((m) => m.id !== modelId));
  };

  const isGeminiTarget =
    apiFormat === 'gemini' ||
    baseUrl.toLowerCase().includes('generativelanguage.googleapis.com') ||
    baseUrl.trim().toLowerCase() === 'gemini://server-managed';

  const handleVerifyWorkingModels = async () => {
    const normalizedUrl = normalizeBaseUrl(baseUrl);
    if (!normalizedUrl) {
      setFetchError('Enter a Base URL and API key above first.');
      return;
    }
    setVerifyingWorking(true);
    setFetchError(null);
    setVerifySummary(null);
    try {
      const result = await verifyProviderWorkingModels({
        baseUrl: normalizedUrl,
        apiKey: apiKey.trim(),
        apiFormat,
      });
      if (result.workingModels.length === 0) {
        setFetchError(
          result.failedModels[0]?.reason || 'No working models responded for this API key.',
        );
      } else {
        setAddedModels((prev) => {
          const byId = new Map(prev.map((m) => [m.id, m]));
          for (const m of result.workingModels) {
            byId.set(m.id, m);
          }
          return [...byId.values()];
        });
        setRemoteModels((prev) => {
          const byId = new Map(prev.map((m) => [m.id, m]));
          for (const m of result.workingModels) {
            byId.set(m.id, m);
          }
          return [...byId.values()];
        });
        setVerifySummary(
          `Verified and added ${result.workingModels.length} working models (${result.testedCount} tested).`,
        );
      }
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Failed to verify working models.');
    } finally {
      setVerifyingWorking(false);
    }
  };

  const handleModelInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!dropdownOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      if (modelQuery.trim()) {
        setDropdownOpen(true);
      }
      return;
    }

    if (e.key === 'Escape') {
      setDropdownOpen(false);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((prev) =>
        filteredSuggestions.length > 0 ? (prev + 1) % filteredSuggestions.length : 0,
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((prev) =>
        filteredSuggestions.length > 0
          ? (prev - 1 + filteredSuggestions.length) % filteredSuggestions.length
          : 0,
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredSuggestions[highlightedIdx]) {
        handleAddModelObject(filteredSuggestions[highlightedIdx]);
      } else if (modelQuery.trim()) {
        handleAddCustomModelId();
      }
    }
  };

  const applyPreset = (preset: (typeof PROVIDER_PRESETS)[number]) => {
    setName(preset.name);
    setBaseUrl(preset.baseUrl);
    setApiFormat(preset.apiFormat);
    setValidationErrors({});
    setRemoteModels([]);
    setResolvedEndpoint('');
    setFetchedSignature('');
    setFetchError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const result = validateProviderDraft({ name, baseUrl, apiKey, apiFormat });
    if (!result.valid) {
      setValidationErrors(result.errors);
      return;
    }

    const now = Date.now();
    const normalizedUrl = normalizeBaseUrl(baseUrl);

    const provider: CustomProvider = {
      id: initialProvider?.id ?? `provider-${now}-${Math.random().toString(36).slice(2, 7)}`,
      name: name.trim(),
      baseUrl: normalizedUrl,
      apiKey: apiKey.trim(),
      apiFormat,
      models: addedModels,
      createdAt: initialProvider?.createdAt ?? now,
      updatedAt: now,
      isDemo: isDemoBaseUrl(normalizedUrl),
    };

    onSave(provider);
  };

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-6 py-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
            {isEditing ? copy.editProvider : copy.addCustomProvider}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Connect any OpenAI-compatible, Anthropic, Gemini, or custom API gateway.
          </p>
        </div>
      </div>

      <div className="p-6 space-y-5">
        {/* Quick presets row */}
        {!isEditing && (
          <div>
            <span className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
              {copy.quickTemplates}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {PROVIDER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 1. Provider Name */}
        <div>
          <label
            htmlFor="provider-name"
            className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5"
          >
            {copy.providerName}
          </label>
          <input
            id="provider-name"
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (validationErrors.name) {
                setValidationErrors((prev) => ({ ...prev, name: undefined }));
              }
            }}
            placeholder={copy.providerNamePlaceholder}
            className={`w-full rounded-lg border bg-white dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/25 ${
              validationErrors.name
                ? 'border-red-500 focus:border-red-500'
                : 'border-slate-300 dark:border-slate-700 focus:border-blue-500'
            }`}
          />
          {validationErrors.name && (
            <p className="mt-1.5 flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{validationErrors.name}</span>
            </p>
          )}
        </div>

        {/* 2. Base URL + API Format */}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_180px] gap-3">
          <div>
            <label
              htmlFor="provider-base-url"
              className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5"
            >
              {copy.baseUrl}
            </label>
            <input
              id="provider-base-url"
              type="url"
              value={baseUrl}
              onChange={(e) => {
                setBaseUrl(e.target.value);
                setRemoteModels([]);
                setResolvedEndpoint('');
                setFetchedSignature('');
                setFetchError(null);
                if (validationErrors.baseUrl) {
                  setValidationErrors((prev) => ({ ...prev, baseUrl: undefined }));
                }
              }}
              placeholder={copy.baseUrlPlaceholder}
              className={`w-full rounded-lg border bg-white dark:bg-[#090C12] px-3.5 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/25 ${
                validationErrors.baseUrl
                  ? 'border-red-500 focus:border-red-500'
                  : 'border-slate-300 dark:border-slate-700 focus:border-blue-500'
              }`}
            />
            {validationErrors.baseUrl && (
              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{validationErrors.baseUrl}</span>
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="provider-api-format"
              className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5"
            >
              {copy.apiFormat}
            </label>
            <select
              id="provider-api-format"
              value={apiFormat}
              onChange={(e) => {
                setApiFormat(e.target.value as ApiFormat);
                setRemoteModels([]);
                setResolvedEndpoint('');
                setFetchedSignature('');
                setFetchError(null);
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090C12] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/25"
            >
              <option value="auto">Auto-detect</option>
              <option value="openai">OpenAI Compatible</option>
              <option value="anthropic">Anthropic</option>
              <option value="gemini">Google Gemini</option>
            </select>
          </div>
        </div>

        {/* 3. API Key */}
        <div>
          <label
            htmlFor="provider-api-key"
            className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5"
          >
            {copy.apiKey}
          </label>
          <div className="relative">
            <input
              id="provider-api-key"
              type={showApiKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value);
                setRemoteModels([]);
                setResolvedEndpoint('');
                setFetchedSignature('');
                setFetchError(null);
                if (validationErrors.apiKey) {
                  setValidationErrors((prev) => ({ ...prev, apiKey: undefined }));
                }
              }}
              placeholder={
                isDemoBaseUrl(baseUrl) ? 'Not required for sandbox demo' : copy.apiKeyPlaceholder
              }
              autoComplete="off"
              className={`w-full rounded-lg border bg-white dark:bg-slate-950 pl-3.5 pr-10 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/25 ${
                validationErrors.apiKey
                  ? 'border-red-500 focus:border-red-500'
                  : 'border-slate-300 dark:border-slate-700 focus:border-blue-500'
              }`}
            />
            <button
              type="button"
              onClick={() => setShowApiKey((prev) => !prev)}
              aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
              className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {validationErrors.apiKey && (
            <p className="mt-1.5 flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{validationErrors.apiKey}</span>
            </p>
          )}
        </div>

        {/* 4. Add Model — auto-fetches on first letter */}
        <div className="pt-2 border-t border-slate-200 dark:border-slate-800" ref={dropdownContainerRef}>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label
              htmlFor="provider-add-model"
              className="text-sm font-medium text-slate-800 dark:text-slate-200"
            >
              {copy.addModel}
            </label>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              {remoteModels.length > 0 && (
                <span className="font-mono tabular-nums">
                  {remoteModels.length} {copy.modelsAvailable}
                </span>
              )}
              {isGeminiTarget && (
                <button
                  type="button"
                  onClick={() => void handleVerifyWorkingModels()}
                  disabled={verifyingWorking || (!apiKey.trim() && baseUrl.trim() !== 'gemini://server-managed')}
                  className="inline-flex items-center gap-1 rounded-md border border-blue-500/40 bg-blue-600/15 px-2 py-0.5 text-blue-300 hover:bg-blue-600/25 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  {verifyingWorking ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                  <span>Test &amp; Add Working</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setDropdownOpen(true);
                  void triggerFetchModels(true);
                }}
                disabled={fetchingModels || !baseUrl.trim()}
                aria-label="Fetch models from provider"
                className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${fetchingModels ? 'animate-spin' : ''}`} />
                <span>Fetch</span>
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="provider-add-model"
              type="text"
              value={modelQuery}
              onChange={(e) => handleModelQueryChange(e.target.value)}
              onFocus={() => {
                const normalizedUrl = normalizeBaseUrl(baseUrl);
                if (remoteModels.length > 0 || modelQuery.trim().length > 0) {
                  setDropdownOpen(true);
                } else if (normalizedUrl && fetchedSignature !== currentSignature && !fetchingModels) {
                  setDropdownOpen(true);
                  void triggerFetchModels(false);
                }
              }}
              onKeyDown={handleModelInputKeyDown}
              placeholder={copy.addModelPlaceholder}
              autoComplete="off"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090C12] pl-9 pr-10 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/25"
            />
            {fetchingModels && (
              <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-blue-600 dark:text-blue-400" />
            )}

            {/* Auto-fetched live model suggestions dropdown */}
            {dropdownOpen && (
              <div
                role="listbox"
                aria-label="Matching models from provider"
                className="absolute left-0 right-0 z-30 mt-1.5 max-h-72 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111622] shadow-2xl"
              >
                {fetchingModels && fetchedSignature !== currentSignature ? (
                  <div className="flex items-center gap-2 px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />
                    <span>{copy.fetchingModels}</span>
                  </div>
                ) : filteredSuggestions.length > 0 ? (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredSuggestions.map((model, idx) => {
                      const alreadyAdded = addedIdSet.has(model.id);
                      const ctx = formatTokenCount(model.contextLength);
                      const maxOut = formatTokenCount(model.maxOutputTokens);
                      const price = formatPricingSummary(model.pricing);
                      const caps = getCapabilityLabels(model.capabilities);
                      const metaParts = [
                        ctx ? `${ctx} ctx` : null,
                        maxOut ? `${maxOut} out` : null,
                        price,
                        caps.length > 0 ? caps.slice(0, 3).join(' · ') : null,
                      ].filter(Boolean);

                      return (
                        <button
                          key={model.id}
                          type="button"
                          role="option"
                          aria-selected={idx === highlightedIdx}
                          disabled={alreadyAdded}
                          onClick={() => handleAddModelObject(model)}
                          className={`flex w-full items-start justify-between gap-3 px-3.5 py-2.5 text-left transition-colors ${
                            alreadyAdded
                              ? 'bg-slate-50/70 dark:bg-slate-800/30 opacity-60 cursor-default'
                              : idx === highlightedIdx
                                ? 'bg-blue-50 dark:bg-blue-500/15'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline gap-2">
                              <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                {model.name}
                              </span>
                              {model.name !== model.id && (
                                <span className="font-mono text-xs text-slate-400 dark:text-slate-500 truncate">
                                  {model.id}
                                </span>
                              )}
                            </div>
                            {metaParts.length > 0 && (
                              <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                                {metaParts.join(' · ')}
                              </div>
                            )}
                          </div>
                          <span className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap shrink-0">
                            {alreadyAdded ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                <span className="text-emerald-600 dark:text-emerald-400">Added</span>
                              </>
                            ) : (
                              <>
                                <Plus className="h-3.5 w-3.5" />
                                <span>Add</span>
                              </>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 space-y-2">
                    <p>
                      {fetchError
                        ? fetchError
                        : `No fetched models matched "${modelQuery.trim()}".`}
                    </p>
                    {modelQuery.trim() && (
                      <button
                        type="button"
                        onClick={handleAddCustomModelId}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add custom model ID &ldquo;{modelQuery.trim()}&rdquo;</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {verifySummary
              ? verifySummary
              : resolvedEndpoint
                ? `Synced from ${resolvedEndpoint}`
                : copy.addModelHelper}
          </p>

          {fetchError && !dropdownOpen && (
            <div className="mt-2 flex items-start justify-between gap-3 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              <span>{fetchError}</span>
              {modelQuery.trim() && (
                <button
                  type="button"
                  onClick={handleAddCustomModelId}
                  className="font-medium underline whitespace-nowrap shrink-0"
                >
                  Add &ldquo;{modelQuery.trim()}&rdquo; manually
                </button>
              )}
            </div>
          )}

          {/* Added Models List */}
          <div className="mt-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                {copy.addedModels} ({addedModels.length})
              </span>
            </div>

            {addedModels.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-4 py-4 text-xs text-slate-500 dark:text-slate-400">
                {copy.noModelsAdded}
              </div>
            ) : (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                {addedModels.map((model) => {
                  const ctx = formatTokenCount(model.contextLength);
                  const maxOut = formatTokenCount(model.maxOutputTokens);
                  const price = formatPricingSummary(model.pricing);
                  const caps = getCapabilityLabels(model.capabilities);
                  const specLine = [
                    ctx ? `${ctx} ctx` : null,
                    maxOut ? `${maxOut} out` : null,
                    price,
                    caps.join(' · ') || null,
                  ]
                    .filter(Boolean)
                    .join(' · ');

                  return (
                    <li
                      key={model.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {model.name}
                          </span>
                          <span className="font-mono text-xs text-slate-400 dark:text-slate-500 truncate">
                            {model.id}
                          </span>
                        </div>
                        {specLine && (
                          <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                            {specLine}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveAddedModel(model.id)}
                        aria-label={`Remove model ${model.id}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-red-600 dark:hover:text-red-400 transition-colors shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* Form Footer */}
      <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 dark:border-slate-800 px-6 py-3.5 bg-slate-50/70 dark:bg-slate-900/70 rounded-b-xl">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          {copy.cancel}
        </button>
        <button
          type="submit"
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 transition-colors whitespace-nowrap shrink-0"
        >
          {isEditing ? copy.updateProvider : copy.saveProvider}
        </button>
      </div>
    </form>
  );
}
