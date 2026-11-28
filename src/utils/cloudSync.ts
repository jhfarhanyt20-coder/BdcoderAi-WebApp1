import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  ApiFormat,
  AppLanguage,
  ChatMessage,
  Conversation,
  CustomProvider,
  ProviderModelInfo,
} from '../types/provider';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]+$/;
const VALID_FORMATS = new Set<ApiFormat>(['auto', 'openai', 'anthropic', 'gemini']);

export function sanitizeFirestoreId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  if (cleaned && SAFE_ID_RE.test(cleaned)) return cleaned;
  return `${fallbackPrefix}-${Date.now()}`;
}

function timestampToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return Date.now();
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object' && !(value instanceof Timestamp)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function compactModelsForCloud(models: ProviderModelInfo[]): Record<string, unknown>[] {
  return models.slice(0, 100).map((m) =>
    stripUndefinedDeep({
      id: String(m.id || '').slice(0, 160),
      name: String(m.name || m.id || '').slice(0, 160),
      ownedBy: m.ownedBy ? String(m.ownedBy).slice(0, 80) : undefined,
      description: m.description ? String(m.description).slice(0, 400) : undefined,
      contextLength: m.contextLength,
      maxOutputTokens: m.maxOutputTokens,
      pricing: m.pricing,
      capabilities: m.capabilities,
      inputModalities: m.inputModalities?.slice(0, 10),
      outputModalities: m.outputModalities?.slice(0, 10),
      fetchedAt: m.fetchedAt,
    }),
  );
}

function compactMessagesForCloud(messages: ChatMessage[]): Record<string, unknown>[] {
  return messages.slice(-200).map((msg) => {
    const compactAttachments = msg.attachments?.slice(0, 12).map((att) =>
      stripUndefinedDeep({
        id: att.id,
        name: att.name.slice(0, 160),
        mimeType: att.mimeType.slice(0, 80),
        size: att.size,
        kind: att.kind,
        // Keep metadata & small previews only so Firestore doc stays well under 1MB
        textContent: att.textContent ? att.textContent.slice(0, 1200) : undefined,
        zipEntries: att.zipEntries?.slice(0, 40).map((e) => ({
          path: e.path.slice(0, 200),
          size: e.size,
        })),
        truncated: att.truncated,
      }),
    );

    const compactDeliverables = msg.deliverables?.slice(0, 30).map((d) =>
      stripUndefinedDeep({
        path: d.path.slice(0, 200),
        content: d.content.slice(0, 4000),
        language: d.language,
      }),
    );

    return stripUndefinedDeep({
      id: msg.id.slice(0, 128),
      role: msg.role,
      content: msg.content.slice(0, 16000),
      reasoning: msg.reasoning ? msg.reasoning.slice(0, 4000) : undefined,
      providerName: msg.providerName?.slice(0, 80),
      modelId: msg.modelId?.slice(0, 160),
      createdAt: msg.createdAt,
      usage: msg.usage,
      error: msg.error,
      attachments: compactAttachments,
      deliverables: compactDeliverables,
      zipBundleName: msg.zipBundleName?.slice(0, 120),
      isCheckpoint: msg.isCheckpoint,
      compactionMeta: msg.compactionMeta,
    });
  });
}

export async function ensureUserProfile(user: User, language: AppLanguage): Promise<void> {
  const uid = sanitizeFirestoreId(user.uid, 'user');
  const profilePath = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  const displayName = (user.displayName || user.email?.split('@')[0] || 'User').slice(0, 120);
  const email = (user.email || 'user@example.com').slice(0, 254);
  const safeLang: AppLanguage = language === 'bn' ? 'bn' : 'en';

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        displayName,
        email,
        language: safeLang,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        language: safeLang,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }
}

export function subscribeUserProviders(
  uid: string,
  onProviders: (providers: CustomProvider[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const colPath = `users/${uid}/providers`;
  const q = query(collection(db, 'users', uid, 'providers'), where('ownerId', '==', uid));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: CustomProvider[] = snapshot.docs.map((d) => {
        const data = d.data();
        const apiFormat: ApiFormat = VALID_FORMATS.has(data.apiFormat) ? data.apiFormat : 'auto';
        return {
          id: typeof data.id === 'string' ? data.id : d.id,
          name: typeof data.name === 'string' ? data.name : 'Custom Provider',
          baseUrl: typeof data.baseUrl === 'string' ? data.baseUrl : '',
          apiKey: typeof data.apiKey === 'string' ? data.apiKey : '',
          apiFormat,
          isDemo: Boolean(data.isDemo),
          models: Array.isArray(data.models) ? (data.models as ProviderModelInfo[]) : [],
          createdAt: timestampToMs(data.createdAt),
          updatedAt: timestampToMs(data.updatedAt),
        };
      });
      list.sort((a, b) => {
        if (Boolean(a.isDemo) !== Boolean(b.isDemo)) return a.isDemo ? 1 : -1;
        return b.updatedAt - a.updatedAt;
      });
      onProviders(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function saveProviderToCloud(uid: string, provider: CustomProvider): Promise<void> {
  const safeId = sanitizeFirestoreId(provider.id, 'provider');
  const docPath = `users/${uid}/providers/${safeId}`;
  const ref = doc(db, 'users', uid, 'providers', safeId);

  const safeFormat: ApiFormat = VALID_FORMATS.has(provider.apiFormat) ? provider.apiFormat : 'auto';
  const commonFields = {
    name: (provider.name.trim() || 'Custom Provider').slice(0, 80),
    baseUrl: provider.baseUrl.trim().slice(0, 512),
    apiKey: (provider.apiKey ?? '').trim().slice(0, 512),
    apiFormat: safeFormat,
    isDemo: Boolean(provider.isDemo),
    models: compactModelsForCloud(provider.models),
    updatedAt: serverTimestamp(),
  };

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, commonFields);
    } else {
      await setDoc(ref, {
        id: safeId,
        ownerId: uid,
        ...commonFields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteProviderFromCloud(uid: string, providerId: string): Promise<void> {
  const safeId = sanitizeFirestoreId(providerId, 'provider');
  const docPath = `users/${uid}/providers/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'providers', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export function subscribeUserConversations(
  uid: string,
  onConversations: (conversations: Conversation[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const colPath = `users/${uid}/conversations`;
  const q = query(collection(db, 'users', uid, 'conversations'), where('ownerId', '==', uid));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: Conversation[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: typeof data.id === 'string' ? data.id : d.id,
          title: typeof data.title === 'string' ? data.title : 'Conversation',
          selectedProviderId:
            typeof data.selectedProviderId === 'string' && data.selectedProviderId
              ? data.selectedProviderId
              : undefined,
          selectedModelId:
            typeof data.selectedModelId === 'string' && data.selectedModelId
              ? data.selectedModelId
              : undefined,
          systemPrompt: typeof data.systemPrompt === 'string' ? data.systemPrompt : '',
          temperature: typeof data.temperature === 'number' ? data.temperature : 0.7,
          compactions: typeof data.compactionsCount === 'number' ? data.compactionsCount : 0,
          messages: Array.isArray(data.messages) ? (data.messages as ChatMessage[]) : [],
          createdAt: timestampToMs(data.createdAt),
          updatedAt: timestampToMs(data.updatedAt),
        };
      });
      list.sort((a, b) => b.updatedAt - a.updatedAt);
      onConversations(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function saveConversationToCloud(
  uid: string,
  conversation: Conversation,
): Promise<void> {
  const safeId = sanitizeFirestoreId(conversation.id, 'conv');
  const docPath = `users/${uid}/conversations/${safeId}`;
  const ref = doc(db, 'users', uid, 'conversations', safeId);

  const clampedTemp = Math.min(2, Math.max(0, Number(conversation.temperature) || 0.7));
  const clampedCompactions = Math.min(1000, Math.max(0, Number(conversation.compactions) || 0));

  const commonFields = {
    title: (conversation.title.trim() || 'New Chat').slice(0, 160),
    selectedProviderId: (conversation.selectedProviderId ?? '').slice(0, 128),
    selectedModelId: (conversation.selectedModelId ?? '').slice(0, 160),
    systemPrompt: (conversation.systemPrompt ?? '').slice(0, 8000),
    temperature: clampedTemp,
    compactionsCount: clampedCompactions,
    messages: compactMessagesForCloud(conversation.messages),
    updatedAt: serverTimestamp(),
  };

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, commonFields);
    } else {
      await setDoc(ref, {
        id: safeId,
        ownerId: uid,
        ...commonFields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteConversationFromCloud(
  uid: string,
  conversationId: string,
): Promise<void> {
  const safeId = sanitizeFirestoreId(conversationId, 'conv');
  const docPath = `users/${uid}/conversations/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'conversations', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
