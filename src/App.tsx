import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { ArrowLeft, Download, Menu, Settings } from 'lucide-react';
import { auth, signInWithGoogle, signOutUser } from './firebase';
import type {
  ActiveModelSelection,
  AppLanguage,
  ChatAttachment,
  ChatMessage,
  Conversation,
  CustomProvider,
  DeliverableFile,
} from './types/provider';
import {
  fetchProviderModels,
  fetchServerGeminiWorkingModels,
  fetchSingleModelInfo,
  streamProviderChat,
} from './utils/apiClient';
import {
  deleteConversationFromCloud,
  deleteProviderFromCloud,
  ensureUserProfile,
  saveConversationToCloud,
  saveProviderToCloud,
  subscribeUserConversations,
  subscribeUserProviders,
} from './utils/cloudSync';
import {
  GEMINI_MANAGED_BASE_URL,
  isManagedGeminiBaseUrl,
  mergeModelMetadata,
} from './utils/modelMetadata';
import {
  applyCompactionAtomically,
  buildCompactionPrompt,
  computeContextMetrics,
  mechanicalSummary,
  pickSummaryCut,
  shouldAutoCompact,
  stripTemplateEcho,
  SUMMARY_SILENCE_TIMEOUT_MS,
  SUMMARY_SYSTEM,
  validSummary,
} from './utils/compaction';
import { getCopy } from './utils/i18n';
import {
  applyDeletedModelFilters,
  BDCODERAI_IDENTITY_DIRECTIVE,
  createSeedProviders,
  DEMO_PROVIDER_ID,
  getDeletedConversationIds,
  getDeletedModelsMap,
  getDeletedProviderIds,
  loadConversations,
  loadLanguage,
  loadProviders,
  markConversationDeleted,
  markModelDeleted,
  markProviderDeleted,
  saveConversations,
  saveLanguage,
  saveProviders,
  unmarkModelDeleted,
  unmarkProviderDeleted,
} from './utils/storage';
import {
  buildZipBlob,
  extractDeliverableFiles,
  mergeDeliverablesWithSourceZips,
  triggerBlobDownload,
} from './utils/zipArtifacts';
import { BdcoderLogo } from './components/BdcoderLogo';
import { ChatView } from './components/ChatView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';

const GEMINI_MANAGED_PROVIDER_ID = 'provider-gemini-managed';

function findDefaultSelection(providers: CustomProvider[]): {
  providerId?: string;
  modelId?: string;
} {
  for (const p of providers) {
    if (p.models.length > 0) {
      return { providerId: p.id, modelId: p.models[0].id };
    }
  }
  return {};
}

function isDemoProvider(provider: CustomProvider): boolean {
  return Boolean(provider.isDemo) || provider.baseUrl.trim().toLowerCase().startsWith('demo://');
}

function isLocalOnlyProvider(provider: CustomProvider): boolean {
  return isDemoProvider(provider) || isManagedGeminiBaseUrl(provider.baseUrl);
}

export default function App() {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [providers, setProviders] = useState<CustomProvider[]>(() => loadProviders());
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations());
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<'chat' | 'settings'>('chat');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [language, setLanguage] = useState<AppLanguage>(() => loadLanguage());

  const initialDefault = useMemo(() => findDefaultSelection(providers), []);
  const [selectedProviderId, setSelectedProviderId] = useState<string | undefined>(
    initialDefault.providerId,
  );
  const [selectedModelId, setSelectedModelId] = useState<string | undefined>(
    initialDefault.modelId,
  );
  const [draftSystemPrompt, setDraftSystemPrompt] = useState('');
  const [draftTemperature, setDraftTemperature] = useState(0.7);
  const [draftMaxTokens, setDraftMaxTokens] = useState<number | undefined>(undefined);
  const [draftText, setDraftText] = useState('');
  const [draftAttachments, setDraftAttachments] = useState<ChatAttachment[]>([]);

  const [isStreaming, setIsStreaming] = useState(false);
  const [isCompacting, setIsCompacting] = useState(false);
  const [compactionLiveText, setCompactionLiveText] = useState('');
  const [isSyncingModelInfo, setIsSyncingModelInfo] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const streamAbortRef = useRef<AbortController | null>(null);
  const syncedKeysRef = useRef<Set<string>>(new Set());
  const migratedCloudUidRef = useRef<string | null>(null);
  const authUserRef = useRef<User | null>(null);
  const languageRef = useRef<AppLanguage>(language);
  const isStreamingRef = useRef(false);
  const managedGeminiRef = useRef<CustomProvider | null>(null);

  const copy = getCopy(language);

  useEffect(() => {
    authUserRef.current = authUser;
  }, [authUser]);

  useEffect(() => {
    languageRef.current = language;
  }, [language]);

  useEffect(() => {
    isStreamingRef.current = isStreaming;
  }, [isStreaming]);

  // Enforce full dark theme always
  useEffect(() => {
    document.documentElement.classList.add('dark');
  }, []);

  useEffect(() => {
    saveLanguage(language);
  }, [language]);

  // Only persist to browser localStorage when NOT signed into Cloud Vault,
  // so private cloud API keys never leak into localStorage on shared devices.
  useEffect(() => {
    if (!authUser) {
      saveProviders(providers);
    }
  }, [providers, authUser]);

  useEffect(() => {
    if (!authUser) {
      saveConversations(conversations);
    }
  }, [conversations, authUser]);

  // Auto-discover working models for the server-configured GEMINI_API_KEY (Settings > Secrets)
  // while strictly honoring any provider or individual model the user has deleted.
  useEffect(() => {
    let cancelled = false;
    const deletedProviders = getDeletedProviderIds();
    if (deletedProviders.has(GEMINI_MANAGED_PROVIDER_ID)) {
      return;
    }

    void fetchServerGeminiWorkingModels(false)
      .then((res) => {
        if (cancelled || !res.configured || res.workingModels.length === 0) return;
        if (getDeletedProviderIds().has(GEMINI_MANAGED_PROVIDER_ID)) return;

        const deletedModels = new Set(getDeletedModelsMap()[GEMINI_MANAGED_PROVIDER_ID] ?? []);
        const filteredWorking = res.workingModels.filter((m) => !deletedModels.has(m.id));
        const now = Date.now();
        const geminiProvider: CustomProvider = {
          id: GEMINI_MANAGED_PROVIDER_ID,
          name: 'Google Gemini',
          baseUrl: GEMINI_MANAGED_BASE_URL,
          apiKey: '',
          apiFormat: 'gemini',
          models: filteredWorking,
          createdAt: now,
          updatedAt: now,
          isDemo: false,
        };
        managedGeminiRef.current = geminiProvider;

        setProviders((prev) => {
          const exists = prev.some((p) => p.id === GEMINI_MANAGED_PROVIDER_ID);
          if (exists) {
            return prev.map((p) =>
              p.id === GEMINI_MANAGED_PROVIDER_ID
                ? {
                    ...p,
                    models: filteredWorking.length > 0 ? filteredWorking : p.models,
                    updatedAt: now,
                  }
                : p,
            );
          }
          return [geminiProvider, ...prev];
        });

        // Select first working Gemini model automatically if currently only on demo or empty
        if (filteredWorking.length > 0) {
          setSelectedProviderId((curr) => {
            if (!curr || curr === DEMO_PROVIDER_ID) {
              setSelectedModelId(filteredWorking[0].id);
              return GEMINI_MANAGED_PROVIDER_ID;
            }
            return curr;
          });
        }
      })
      .catch(() => {
        // Server GEMINI_API_KEY not configured or unreachable — keep user providers untouched
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Private per-user Firebase Auth + Firestore real-time Cloud Vault sync
  useEffect(() => {
    let unsubProviders: (() => void) | null = null;
    let unsubConversations: (() => void) | null = null;
    let cancelled = false;

    const cleanupSubscriptions = () => {
      unsubProviders?.();
      unsubProviders = null;
      unsubConversations?.();
      unsubConversations = null;
    };

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      cleanupSubscriptions();

      if (!user || !user.emailVerified) {
        setAuthUser(null);
        migratedCloudUidRef.current = null;
        return;
      }

      setAuthUser(user);
      setAuthError(null);

      try {
        // Step 1: Ensure Master Gate `/users/{uid}` profile exists before subcollection reads/writes
        await ensureUserProfile(user, languageRef.current);
        if (cancelled) return;

        // Step 2: Subscribe to user's private providers vault
        unsubProviders = subscribeUserProviders(
          user.uid,
          (cloudProviders) => {
            if (cancelled) return;

            const deletedProviders = getDeletedProviderIds();
            const deletedModelsMap = getDeletedModelsMap();
            const cleanedCloud = applyDeletedModelFilters(
              cloudProviders,
              deletedProviders,
              deletedModelsMap,
            );

            // One-time migration on sign-in: upload any local real providers not yet in cloud vault
            // (strictly excluding anything the user deleted)
            if (migratedCloudUidRef.current !== user.uid) {
              migratedCloudUidRef.current = user.uid;
              const localReal = loadProviders().filter(
                (p) => !isLocalOnlyProvider(p) && !deletedProviders.has(p.id),
              );
              const existingKeys = new Set(
                cleanedCloud.map(
                  (p) => `${p.baseUrl.trim().toLowerCase()}|${(p.apiKey ?? '').trim()}`,
                ),
              );
              for (const localProv of localReal) {
                const key = `${localProv.baseUrl.trim().toLowerCase()}|${(localProv.apiKey ?? '').trim()}`;
                if (!existingKeys.has(key)) {
                  void saveProviderToCloud(user.uid, localProv).catch(() => {});
                }
              }
            }

            const merged: CustomProvider[] = [...cleanedCloud];

            // Keep server-managed Gemini provider if configured and NOT deleted by user
            const managedGemini = managedGeminiRef.current;
            if (
              managedGemini &&
              !deletedProviders.has(GEMINI_MANAGED_PROVIDER_ID) &&
              !merged.some((p) => p.id === GEMINI_MANAGED_PROVIDER_ID)
            ) {
              const filtered = applyDeletedModelFilters(
                [managedGemini],
                deletedProviders,
                deletedModelsMap,
              );
              if (filtered.length > 0) {
                merged.unshift(filtered[0]);
              }
            }

            // NEVER resurrect Sandbox if the user deleted it or already has providers
            if (merged.length === 0 && !deletedProviders.has(DEMO_PROVIDER_ID)) {
              const seeded = applyDeletedModelFilters(
                createSeedProviders(),
                deletedProviders,
                deletedModelsMap,
              );
              merged.push(...seeded);
            }

            setProviders(merged);
          },
          () => {
            if (!cancelled) {
              setAuthError('Could not sync cloud providers.');
            }
          },
        );

        // Step 3: Subscribe to user's private conversations (strictly honoring deleted sessions)
        unsubConversations = subscribeUserConversations(
          user.uid,
          (cloudConvs) => {
            if (cancelled || isStreamingRef.current) return;
            const deletedConvIds = getDeletedConversationIds();
            const filteredCloud = cloudConvs.filter((c) => !deletedConvIds.has(c.id));

            setConversations((prevLocal) => {
              const localById = new Map(prevLocal.map((c) => [c.id, c]));
              return filteredCloud.map((cloudConv) => {
                const local = localById.get(cloudConv.id);
                if (!local) return cloudConv;
                return {
                  ...cloudConv,
                  compactedSummary: local.compactedSummary ?? cloudConv.compactedSummary,
                  compactionArchives: local.compactionArchives ?? cloudConv.compactionArchives,
                  lastMeasuredInputTokens:
                    local.lastMeasuredInputTokens ?? cloudConv.lastMeasuredInputTokens,
                  messages: cloudConv.messages.map((cloudMsg) => {
                    const localMsg = local.messages.find((m) => m.id === cloudMsg.id);
                    if (!localMsg) return cloudMsg;
                    return {
                      ...cloudMsg,
                      attachments: localMsg.attachments ?? cloudMsg.attachments,
                      deliverables: localMsg.deliverables ?? cloudMsg.deliverables,
                    };
                  }),
                };
              });
            });
          },
          () => {
            if (!cancelled) {
              setAuthError('Could not sync cloud conversations.');
            }
          },
        );
      } catch {
        if (!cancelled) {
          setAuthError('Cloud Vault connection error. Please try signing in again.');
        }
      }
    });

    return () => {
      cancelled = true;
      cleanupSubscriptions();
      unsubAuth();
    };
  }, []);

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError(null);
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Sign-in popup was blocked by your browser.');
      } else {
        setAuthError('Could not complete Google Sign-In.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    streamAbortRef.current?.abort();
    setIsStreaming(false);
    setAuthError(null);
    try {
      await signOutUser();
    } finally {
      setAuthUser(null);
      migratedCloudUidRef.current = null;
      const localProviders = loadProviders();
      setProviders(localProviders);
      setConversations(loadConversations());
      setActiveConversationId(null);
      setActiveView('chat');
    }
  };

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId],
  );

  const activeSelection: ActiveModelSelection | null = useMemo(() => {
    const targetProviderId = activeConversation?.selectedProviderId ?? selectedProviderId;
    const targetModelId = activeConversation?.selectedModelId ?? selectedModelId;

    if (targetProviderId && targetModelId) {
      const provider = providers.find((p) => p.id === targetProviderId);
      const model = provider?.models.find((m) => m.id === targetModelId);
      if (provider && model) {
        return { provider, model };
      }
    }

    for (const provider of providers) {
      if (provider.models.length > 0) {
        return { provider, model: provider.models[0] };
      }
    }

    return null;
  }, [activeConversation, providers, selectedModelId, selectedProviderId]);

  const totalModelCount = useMemo(
    () => providers.reduce((acc, p) => acc + p.models.length, 0),
    [providers],
  );

  const effectiveSystemPrompt = useMemo(() => {
    const custom = (activeConversation?.systemPrompt ?? draftSystemPrompt).trim();
    return custom
      ? `${BDCODERAI_IDENTITY_DIRECTIVE}\n\n${custom}`
      : BDCODERAI_IDENTITY_DIRECTIVE;
  }, [activeConversation?.systemPrompt, draftSystemPrompt]);

  // Live Context Window Metrics for the SVG Ring
  const contextMetrics = useMemo(
    () =>
      computeContextMetrics({
        systemPrompt: effectiveSystemPrompt,
        messages: activeConversation?.messages ?? [],
        draftText,
        draftAttachments,
        contextLimit: activeSelection?.model.contextLength ?? 128000,
        lastMeasuredInputTokens: activeConversation?.lastMeasuredInputTokens,
      }),
    [
      activeConversation?.lastMeasuredInputTokens,
      activeConversation?.messages,
      activeSelection?.model.contextLength,
      draftAttachments,
      draftText,
      effectiveSystemPrompt,
    ],
  );

  // Aggregate generated deliverable files across the active conversation,
  // merging onto any uploaded source ZIP files so Export ZIP produces a complete project archive.
  const conversationDeliverables = useMemo(() => {
    const msgs = activeConversation?.messages ?? [];
    const byPath = new Map<string, DeliverableFile>();
    for (const msg of msgs) {
      for (const file of msg.deliverables ?? []) {
        byPath.set(file.path, file);
      }
    }
    const rawDeliverables = [...byPath.values()];
    if (rawDeliverables.length === 0) return [];
    return mergeDeliverablesWithSourceZips(rawDeliverables, msgs).files;
  }, [activeConversation?.messages]);

  const syncModelInfoFromProvider = useCallback(
    async (provider: CustomProvider, modelId: string, force = false) => {
      const cacheKey = `${provider.id}:${provider.baseUrl}:${provider.apiKey.slice(-6)}:${modelId}`;
      if (!force && syncedKeysRef.current.has(cacheKey)) {
        return;
      }

      setIsSyncingModelInfo(true);
      setSyncError(null);

      try {
        let matchedSelectedModel = false;
        let selectedHasContext = false;
        let updatedProviderSnapshot: CustomProvider | null = null;

        try {
          const result = await fetchProviderModels({
            baseUrl: provider.baseUrl,
            apiKey: provider.apiKey,
            apiFormat: provider.apiFormat,
          });

          const remoteMap = new Map(result.models.map((m) => [m.id.toLowerCase(), m]));
          const selectedFresh = remoteMap.get(modelId.toLowerCase());
          matchedSelectedModel = Boolean(selectedFresh);
          selectedHasContext = Boolean(selectedFresh?.contextLength);

          setProviders((prev) =>
            prev.map((p) => {
              if (p.id !== provider.id) return p;
              const next: CustomProvider = {
                ...p,
                models: p.models.map((existing) => {
                  const fresh = remoteMap.get(existing.id.toLowerCase());
                  return fresh ? mergeModelMetadata(fresh, existing) : existing;
                }),
              };
              updatedProviderSnapshot = next;
              return next;
            }),
          );
        } catch (listErr) {
          try {
            const single = await fetchSingleModelInfo({
              baseUrl: provider.baseUrl,
              apiKey: provider.apiKey,
              apiFormat: provider.apiFormat,
              modelId,
            });
            matchedSelectedModel = true;
            selectedHasContext = Boolean(single.model.contextLength);
            setProviders((prev) =>
              prev.map((p) => {
                if (p.id !== provider.id) return p;
                const next: CustomProvider = {
                  ...p,
                  models: p.models.map((existing) =>
                    existing.id === modelId ? mergeModelMetadata(single.model, existing) : existing,
                  ),
                };
                updatedProviderSnapshot = next;
                return next;
              }),
            );
          } catch {
            throw listErr;
          }
        }

        if (!matchedSelectedModel || !selectedHasContext) {
          try {
            const single = await fetchSingleModelInfo({
              baseUrl: provider.baseUrl,
              apiKey: provider.apiKey,
              apiFormat: provider.apiFormat,
              modelId,
            });
            setProviders((prev) =>
              prev.map((p) => {
                if (p.id !== provider.id) return p;
                const next: CustomProvider = {
                  ...p,
                  models: p.models.map((existing) =>
                    existing.id === modelId ? mergeModelMetadata(single.model, existing) : existing,
                  ),
                };
                updatedProviderSnapshot = next;
                return next;
              }),
            );
          } catch {
            // Keep list results cleanly
          }
        }

        const uid = authUserRef.current?.uid;
        if (uid && updatedProviderSnapshot && !isLocalOnlyProvider(updatedProviderSnapshot)) {
          void saveProviderToCloud(uid, updatedProviderSnapshot).catch(() => {});
        }

        syncedKeysRef.current.add(cacheKey);
      } catch (err) {
        setSyncError(
          err instanceof Error
            ? err.message
            : 'Could not refresh live model specs from provider.',
        );
      } finally {
        setIsSyncingModelInfo(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!activeSelection) return;
    const { provider, model } = activeSelection;
    const needsEnrichment = !model.contextLength || !model.fetchedAt;
    if (needsEnrichment) {
      void syncModelInfoFromProvider(provider, model.id, false);
    }
  }, [activeSelection?.provider.id, activeSelection?.model.id, syncModelInfoFromProvider]);

  const handleSelectModel = (providerId: string, modelId: string) => {
    setSelectedProviderId(providerId);
    setSelectedModelId(modelId);
    setSyncError(null);

    if (activeConversationId) {
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === activeConversationId
            ? {
                ...conv,
                selectedProviderId: providerId,
                selectedModelId: modelId,
                updatedAt: Date.now(),
              }
            : conv,
        ),
      );
    }

    const provider = providers.find((p) => p.id === providerId);
    if (provider) {
      void syncModelInfoFromProvider(provider, modelId, false);
    }
  };

  const handleSaveProvider = (savedProvider: CustomProvider) => {
    // Invalidate cached sync entries for this provider so updated URL/API key always re-syncs
    for (const key of [...syncedKeysRef.current]) {
      if (key.startsWith(`${savedProvider.id}:`)) {
        syncedKeysRef.current.delete(key);
      }
    }

    // Track explicit model removals permanently and unmark explicitly saved provider/models
    unmarkProviderDeleted(savedProvider.id);
    const prevProvider = providers.find((p) => p.id === savedProvider.id);
    const nextModelIds = new Set(savedProvider.models.map((m) => m.id));
    for (const model of savedProvider.models) {
      unmarkModelDeleted(savedProvider.id, model.id);
    }
    if (prevProvider) {
      for (const oldModel of prevProvider.models) {
        if (!nextModelIds.has(oldModel.id)) {
          markModelDeleted(savedProvider.id, oldModel.id);
        }
      }
    }

    setProviders((prev) => {
      const exists = prev.some((p) => p.id === savedProvider.id);
      if (exists) {
        return prev.map((p) => (p.id === savedProvider.id ? savedProvider : p));
      }
      return [savedProvider, ...prev];
    });

    if (authUser && !isLocalOnlyProvider(savedProvider)) {
      void saveProviderToCloud(authUser.uid, savedProvider).catch(() => {
        setAuthError('Could not save provider to Cloud Vault.');
      });
    }

    if (savedProvider.models.length > 0) {
      setSelectedProviderId(savedProvider.id);
      setSelectedModelId(savedProvider.models[0].id);
      void syncModelInfoFromProvider(savedProvider, savedProvider.models[0].id, false);
    }
  };

  const handleDeleteProvider = (providerId: string) => {
    // Permanently record deletion tombstone & purge from localStorage/legacy keys
    markProviderDeleted(providerId);
    if (providerId === GEMINI_MANAGED_PROVIDER_ID) {
      managedGeminiRef.current = null;
    }

    setProviders((prev) => {
      const remaining = prev.filter((p) => p.id !== providerId);
      if (selectedProviderId === providerId) {
        const fallback = findDefaultSelection(remaining);
        setSelectedProviderId(fallback.providerId);
        setSelectedModelId(fallback.modelId);
      }
      return remaining;
    });

    if (authUser) {
      void deleteProviderFromCloud(authUser.uid, providerId).catch(() => {});
    }
  };

  const handleDeleteModel = (providerId: string, modelId: string) => {
    // Permanently record model deletion tombstone so it never resurrects on sync or reload
    markModelDeleted(providerId, modelId);

    let updatedTarget: CustomProvider | null = null;
    setProviders((prev) => {
      const next = prev.map((p) => {
        if (p.id !== providerId) return p;
        const updated: CustomProvider = {
          ...p,
          models: p.models.filter((m) => m.id !== modelId),
          updatedAt: Date.now(),
        };
        updatedTarget = updated;
        return updated;
      });

      if (providerId === GEMINI_MANAGED_PROVIDER_ID && updatedTarget) {
        managedGeminiRef.current = updatedTarget;
      }

      if (selectedProviderId === providerId && selectedModelId === modelId) {
        const fallback = findDefaultSelection(next);
        setSelectedProviderId(fallback.providerId);
        setSelectedModelId(fallback.modelId);
      }
      return next;
    });

    if (authUser && updatedTarget && !isLocalOnlyProvider(updatedTarget)) {
      void saveProviderToCloud(authUser.uid, updatedTarget).catch(() => {});
    }
  };

  const handleUpdateProviderModels = (providerId: string, updatedProvider: CustomProvider) => {
    setProviders((prev) => prev.map((p) => (p.id === providerId ? updatedProvider : p)));
    if (providerId === GEMINI_MANAGED_PROVIDER_ID) {
      managedGeminiRef.current = updatedProvider;
    }
    if (authUser && !isLocalOnlyProvider(updatedProvider)) {
      void saveProviderToCloud(authUser.uid, updatedProvider).catch(() => {});
    }
  };

  const handleNewChat = () => {
    streamAbortRef.current?.abort();
    setIsStreaming(false);
    setActiveConversationId(null);
    setDraftText('');
    setDraftAttachments([]);
    setActiveView('chat');
  };

  const handleDeleteConversation = (id: string) => {
    // Permanently tombstone & purge from localStorage/legacy keys so deleted sessions never return
    markConversationDeleted(id);
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConversationId === id) {
      setActiveConversationId(null);
    }
    if (authUser) {
      void deleteConversationFromCloud(authUser.uid, id).catch(() => {});
    }
  };

  const handleUpdateParameters = (params: {
    systemPrompt: string;
    temperature: number;
    maxTokens?: number;
  }) => {
    setDraftSystemPrompt(params.systemPrompt);
    setDraftTemperature(params.temperature);
    setDraftMaxTokens(params.maxTokens);

    if (activeConversationId) {
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === activeConversationId
            ? {
                ...conv,
                systemPrompt: params.systemPrompt,
                temperature: params.temperature,
                maxTokens: params.maxTokens,
              }
            : conv,
        ),
      );
    }
  };

  const handleStopStreaming = () => {
    streamAbortRef.current?.abort();
    setIsStreaming(false);
  };

  /**
   * Professional OpenCode-style context compaction runner.
   * Never mutates original history until summary is ready (LLM or deterministic fallback).
   */
  const runCompaction = useCallback(
    async (
      targetConversation: Conversation,
      selection: ActiveModelSelection,
      reason: 'auto' | 'manual',
    ): Promise<Conversation> => {
      const contextLimit = selection.model.contextLength ?? 128000;
      const keepTokens = Math.min(20000, Math.floor(contextLimit * 0.2));
      const cut = pickSummaryCut(targetConversation.messages, keepTokens);
      if (cut <= 0) return targetConversation;

      const head = targetConversation.messages.slice(0, cut);
      const tail = targetConversation.messages.slice(cut);
      if (head.length === 0) return targetConversation;

      setIsCompacting(true);
      setCompactionLiveText('');

      const promptText = buildCompactionPrompt(head, targetConversation.compactedSummary);
      const ctl = new AbortController();
      let silenceTimer: number | undefined;
      let timedOut = false;

      const resetSilenceWatchdog = () => {
        if (silenceTimer !== undefined) window.clearTimeout(silenceTimer);
        silenceTimer = window.setTimeout(() => {
          timedOut = true;
          ctl.abort();
        }, SUMMARY_SILENCE_TIMEOUT_MS);
      };

      resetSilenceWatchdog();

      let rawSummary = '';
      let streamError: string | undefined;

      try {
        await streamProviderChat(
          {
            baseUrl: selection.provider.baseUrl,
            apiKey: selection.provider.apiKey,
            apiFormat: selection.provider.apiFormat,
            providerName: selection.provider.name,
            model: selection.model.id,
            messages: [
              { role: 'system', content: SUMMARY_SYSTEM },
              { role: 'user', content: promptText },
            ],
            temperature: 0.2,
            maxTokens: 2048,
            signal: ctl.signal,
          },
          {
            onDelta: (chunk) => {
              resetSilenceWatchdog();
              rawSummary += chunk;
              setCompactionLiveText(stripTemplateEcho(rawSummary));
            },
            onDone: () => {
              if (silenceTimer !== undefined) window.clearTimeout(silenceTimer);
            },
            onError: (err) => {
              streamError = err;
            },
          },
        );
      } catch (err) {
        streamError = timedOut
          ? 'Summary provider timed out; used structured fallback checkpoint.'
          : err instanceof Error
            ? err.message
            : 'Summary failed.';
      } finally {
        if (silenceTimer !== undefined) window.clearTimeout(silenceTimer);
      }

      const cleaned = stripTemplateEcho(rawSummary);
      let finalSummary = cleaned;
      let source: 'llm' | 'fallback' = 'llm';
      let warning: string | undefined;

      if (!validSummary(cleaned)) {
        finalSummary = mechanicalSummary(head);
        source = 'fallback';
        warning =
          streamError ||
          'Model returned an incomplete summary; preserved task state using deterministic fallback.';
      }

      const compacted = applyCompactionAtomically({
        conversation: targetConversation,
        head,
        tail,
        summary: finalSummary,
        reason,
        source,
        systemPrompt: effectiveSystemPrompt,
        summaryModel: `${selection.provider.name}/${selection.model.id}`,
        warning,
      });

      setConversations((prev) =>
        prev.map((c) => (c.id === compacted.id ? compacted : c)),
      );

      const uid = authUserRef.current?.uid;
      if (uid) {
        void saveConversationToCloud(uid, compacted).catch(() => {});
      }

      setIsCompacting(false);
      setCompactionLiveText('');
      return compacted;
    },
    [effectiveSystemPrompt],
  );

  const handleManualCompact = () => {
    if (!activeConversation || !activeSelection || isStreaming || isCompacting) return;
    void runCompaction(activeConversation, activeSelection, 'manual');
  };

  const handleExportWorkspaceZip = async () => {
    if (conversationDeliverables.length === 0) return;
    const blob = await buildZipBlob(conversationDeliverables);
    triggerBlobDownload(blob, 'bdcoderai-workspace.zip');
  };

  const handleSendMessage = async (text: string, attachments: ChatAttachment[]) => {
    if (!activeSelection || isStreaming || isCompacting) return;
    const { provider, model } = activeSelection;

    // Step 1: Check 85% Auto-Compaction before appending/sending if conversation exists
    let workingConv = activeConversation;
    if (
      workingConv &&
      shouldAutoCompact({
        systemPrompt: effectiveSystemPrompt,
        messages: workingConv.messages,
        draftText: text,
        draftAttachments: attachments,
        contextLimit: model.contextLength ?? 128000,
        lastMeasuredInputTokens: workingConv.lastMeasuredInputTokens,
      })
    ) {
      workingConv = await runCompaction(workingConv, activeSelection, 'auto');
    }

    const now = Date.now();
    const userMsg: ChatMessage = {
      id: `msg-u-${now}`,
      role: 'user',
      content: text,
      ...(attachments.length > 0 ? { attachments } : {}),
      createdAt: now,
    };

    const assistantMsgId = `msg-a-${now + 1}`;
    const assistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      modelId: model.id,
      providerName: provider.name,
      createdAt: now + 1,
    };

    let convId = workingConv?.id ?? null;
    let historyBefore: ChatMessage[] = [];
    const customSys = workingConv?.systemPrompt ?? draftSystemPrompt;
    const combinedSystem = customSys.trim()
      ? `${BDCODERAI_IDENTITY_DIRECTIVE}\n\n${customSys.trim()}`
      : BDCODERAI_IDENTITY_DIRECTIVE;
    const effectiveTemperature = workingConv?.temperature ?? draftTemperature;
    const effectiveMaxTokens = workingConv?.maxTokens ?? draftMaxTokens;

    if (!convId) {
      convId = `conv-${now}`;
      const newConv: Conversation = {
        id: convId,
        title: text.slice(0, 48) + (text.length > 48 ? '…' : ''),
        messages: [userMsg, assistantMsg],
        selectedProviderId: provider.id,
        selectedModelId: model.id,
        systemPrompt: customSys,
        temperature: effectiveTemperature,
        maxTokens: effectiveMaxTokens,
        createdAt: now,
        updatedAt: now,
      };
      setConversations((prev) => [newConv, ...prev]);
      setActiveConversationId(convId);
    } else {
      historyBefore = workingConv?.messages ?? [];
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === convId
            ? {
                ...conv,
                messages: [...conv.messages, userMsg, assistantMsg],
                selectedProviderId: provider.id,
                selectedModelId: model.id,
                updatedAt: now,
              }
            : conv,
        ),
      );
    }

    const requestMessages: Array<{
      role: 'system' | 'user' | 'assistant';
      content: string;
      attachments?: ChatAttachment[];
    }> = [{ role: 'system', content: combinedSystem }];

    for (const msg of historyBefore) {
      if (!msg.error && (msg.content || (msg.attachments && msg.attachments.length > 0))) {
        requestMessages.push({
          role: msg.role,
          content: msg.content,
          ...(msg.attachments && msg.attachments.length > 0 ? { attachments: msg.attachments } : {}),
        });
      }
    }
    requestMessages.push({
      role: 'user',
      content: text,
      ...(attachments.length > 0 ? { attachments } : {}),
    });

    const targetConvId = convId;
    const controller = new AbortController();
    streamAbortRef.current = controller;
    setIsStreaming(true);

    let accumulatedResponse = '';

    try {
      await streamProviderChat(
        {
          baseUrl: provider.baseUrl,
          apiKey: provider.apiKey,
          apiFormat: provider.apiFormat,
          providerName: provider.name,
          model: model.id,
          messages: requestMessages,
          temperature: effectiveTemperature,
          maxTokens: effectiveMaxTokens,
          signal: controller.signal,
        },
        {
          onDelta: (chunk) => {
            accumulatedResponse += chunk;
            setConversations((prev) =>
              prev.map((conv) => {
                if (conv.id !== targetConvId) return conv;
                return {
                  ...conv,
                  messages: conv.messages.map((m) =>
                    m.id === assistantMsgId ? { ...m, content: m.content + chunk } : m,
                  ),
                };
              }),
            );
          },
          onReasoning: (chunk) => {
            setConversations((prev) =>
              prev.map((conv) => {
                if (conv.id !== targetConvId) return conv;
                return {
                  ...conv,
                  messages: conv.messages.map((m) =>
                    m.id === assistantMsgId
                      ? { ...m, reasoning: (m.reasoning ?? '') + chunk }
                      : m,
                  ),
                };
              }),
            );
          },
          onDone: (usage) => {
            const { files, bundleName } = extractDeliverableFiles(accumulatedResponse);
            let completedConv: Conversation | null = null;
            setConversations((prev) =>
              prev.map((conv) => {
                if (conv.id !== targetConvId) return conv;
                const updated: Conversation = {
                  ...conv,
                  updatedAt: Date.now(),
                  lastMeasuredInputTokens:
                    usage?.promptTokens !== undefined
                      ? usage.promptTokens + (usage.completionTokens ?? 0)
                      : conv.lastMeasuredInputTokens,
                  messages: conv.messages.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          usage,
                          ...(files.length > 0 ? { deliverables: files, zipBundleName: bundleName } : {}),
                        }
                      : m,
                  ),
                };
                completedConv = updated;
                return updated;
              }),
            );
            const uid = authUserRef.current?.uid;
            if (uid && completedConv && !getDeletedConversationIds().has(targetConvId)) {
              void saveConversationToCloud(uid, completedConv).catch(() => {});
            }
          },
          onError: (errorMsg) => {
            setConversations((prev) =>
              prev.map((conv) => {
                if (conv.id !== targetConvId) return conv;
                return {
                  ...conv,
                  messages: conv.messages.map((m) =>
                    m.id === assistantMsgId ? { ...m, error: errorMsg } : m,
                  ),
                };
              }),
            );
          },
        },
      );
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        const msg = err.message || 'Connection interrupted.';
        setConversations((prev) =>
          prev.map((conv) => {
            if (conv.id !== targetConvId) return conv;
            return {
              ...conv,
              messages: conv.messages.map((m) =>
                m.id === assistantMsgId ? { ...m, error: msg } : m,
              ),
            };
          }),
        );
      }
    } finally {
      if (streamAbortRef.current === controller) {
        setIsStreaming(false);
        streamAbortRef.current = null;
      }
    }
  };

  const canCompact =
    Boolean(activeConversation) &&
    (activeConversation?.messages.filter((m) => !m.isCheckpoint).length ?? 0) >= 2 &&
    !isStreaming &&
    !isCompacting;

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#090C12] text-slate-100">
      <Sidebar
        conversations={conversations}
        activeConversationId={activeConversationId}
        activeView={activeView}
        providerCount={providers.length}
        modelCount={totalModelCount}
        language={language}
        mobileOpen={mobileMenuOpen}
        authUser={authUser}
        authLoading={authLoading}
        authError={authError}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void handleSignOut()}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onNewChat={handleNewChat}
        onSelectConversation={(id) => {
          setActiveConversationId(id);
          setActiveView('chat');
        }}
        onDeleteConversation={handleDeleteConversation}
        onOpenSettings={() => setActiveView('settings')}
        onToggleLanguage={() => setLanguage((prev) => (prev === 'en' ? 'bn' : 'en'))}
      />

      {/* Main Workspace Area */}
      <div className="flex flex-1 flex-col min-w-0 h-full">
        {/* Top Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-800/90 bg-[#0D1119] px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="md:hidden flex items-center gap-2 shrink-0">
              <BdcoderLogo size={22} />
            </div>

            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap">
                BdcoderAI
              </span>
              <span className="text-slate-700 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-slate-100 truncate">
                {activeView === 'settings'
                  ? copy.settings
                  : activeConversation?.title ?? copy.newChat}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeView === 'chat' && conversationDeliverables.length > 0 && (
              <button
                type="button"
                onClick={() => void handleExportWorkspaceZip()}
                aria-label="Export all generated files as ZIP"
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/15 px-3 py-1.5 text-xs font-medium text-blue-300 hover:bg-blue-600/25 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  Export ZIP ({conversationDeliverables.length})
                </span>
                <span className="sm:hidden">ZIP</span>
              </button>
            )}

            {activeView === 'settings' ? (
              <button
                type="button"
                onClick={() => setActiveView('chat')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#111622] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{copy.backToChat}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveView('settings')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#111622] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>{copy.settings}</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex flex-1 flex-col min-h-0">
          {activeView === 'settings' ? (
            <SettingsView
              providers={providers}
              language={language}
              onSaveProvider={handleSaveProvider}
              onDeleteProvider={handleDeleteProvider}
              onDeleteModel={handleDeleteModel}
              onUpdateProviderModels={handleUpdateProviderModels}
              onBackToChat={() => setActiveView('chat')}
            />
          ) : (
            <ChatView
              messages={activeConversation?.messages ?? []}
              providers={providers}
              activeSelection={activeSelection}
              isStreaming={isStreaming}
              isCompacting={isCompacting}
              compactionLiveText={compactionLiveText}
              isSyncingModelInfo={isSyncingModelInfo}
              syncError={syncError}
              systemPrompt={activeConversation?.systemPrompt ?? draftSystemPrompt}
              temperature={activeConversation?.temperature ?? draftTemperature}
              maxTokens={activeConversation?.maxTokens ?? draftMaxTokens}
              language={language}
              contextMetrics={contextMetrics}
              canCompact={canCompact}
              compactionsCount={activeConversation?.compactions ?? 0}
              compactionArchives={activeConversation?.compactionArchives ?? []}
              draftText={draftText}
              draftAttachments={draftAttachments}
              onDraftTextChange={setDraftText}
              onDraftAttachmentsChange={setDraftAttachments}
              onSelectModel={handleSelectModel}
              onRefreshModelInfo={() => {
                if (activeSelection) {
                  void syncModelInfoFromProvider(
                    activeSelection.provider,
                    activeSelection.model.id,
                    true,
                  );
                }
              }}
              onCompactNow={handleManualCompact}
              onUpdateParameters={handleUpdateParameters}
              onSend={handleSendMessage}
              onStop={handleStopStreaming}
              onOpenSettings={() => setActiveView('settings')}
            />
          )}
        </main>
      </div>
    </div>
  );
}
