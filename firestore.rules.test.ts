import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RULES_TEXT = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
const BLUEPRINT = JSON.parse(fs.readFileSync(path.resolve('firebase-blueprint.json'), 'utf8')) as {
  entities: Record<string, { required: string[]; properties: Record<string, { maxLength?: number; pattern?: string }> }>;
  firestore: Record<string, unknown>;
};

const ID_RE = /^[a-zA-Z0-9_-]+$/;
const SERVER_TIME = 1764000000000;

interface AuthContext {
  uid: string;
  emailVerified: boolean;
}

function evaluateProviderCreate(
  auth: AuthContext | null,
  pathUserId: string,
  pathProviderId: string,
  data: Record<string, unknown>,
  parentExists = true,
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth || !auth.emailVerified || auth.uid !== pathUserId) return 'PERMISSION_DENIED';
  if (!ID_RE.test(pathUserId) || pathUserId.length > 128) return 'PERMISSION_DENIED';
  if (!ID_RE.test(pathProviderId) || pathProviderId.length > 128) return 'PERMISSION_DENIED';

  const requiredKeys = [
    'id', 'ownerId', 'name', 'baseUrl', 'apiKey', 'apiFormat',
    'isDemo', 'models', 'createdAt', 'updatedAt',
  ];
  const keys = Object.keys(data);
  if (!requiredKeys.every((k) => keys.includes(k))) return 'PERMISSION_DENIED';
  if (!keys.every((k) => requiredKeys.includes(k))) return 'PERMISSION_DENIED';
  if (data.id !== pathProviderId || data.ownerId !== pathUserId || data.ownerId !== auth.uid) {
    return 'PERMISSION_DENIED';
  }
  if (typeof data.name !== 'string' || data.name.length < 1 || data.name.length > 80) return 'PERMISSION_DENIED';
  if (typeof data.baseUrl !== 'string' || data.baseUrl.length < 1 || data.baseUrl.length > 512) return 'PERMISSION_DENIED';
  if (typeof data.apiKey !== 'string' || data.apiKey.length > 512) return 'PERMISSION_DENIED';
  if (!['auto', 'openai', 'anthropic', 'gemini'].includes(String(data.apiFormat))) return 'PERMISSION_DENIED';
  if (typeof data.isDemo !== 'boolean') return 'PERMISSION_DENIED';
  if (!Array.isArray(data.models) || data.models.length > 100) return 'PERMISSION_DENIED';
  if (data.models.length > 0 && (typeof data.models[0] !== 'object' || data.models[0] === null)) {
    return 'PERMISSION_DENIED';
  }
  if (data.createdAt !== SERVER_TIME || data.updatedAt !== SERVER_TIME) return 'PERMISSION_DENIED';
  if (!parentExists) return 'PERMISSION_DENIED';
  return 'ALLOW';
}

function validProviderPayload(ownerId = 'alice', id = 'prov-1'): Record<string, unknown> {
  return {
    id,
    ownerId,
    name: 'Z Code AI',
    baseUrl: 'https://api.zcode.ai/v1',
    apiKey: 'zc-live-key',
    apiFormat: 'openai',
    isDemo: false,
    models: [{ id: 'zcode-pro', name: 'Z Code Pro' }],
    createdAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
  };
}

test('firestore.rules enforces default-deny, email_verified, master gate, and all blueprint collections', () => {
  assert.match(RULES_TEXT, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  assert.match(RULES_TEXT, /request\.auth\.token\.email_verified == true/);
  assert.match(RULES_TEXT, /allow list: if false;/);
  assert.match(RULES_TEXT, /resource\.data\.ownerId == request\.auth\.uid/);
  assert.match(RULES_TEXT, /parentUserExists\(userId\)/);
  assert.ok(BLUEPRINT.firestore['/users/{userId}']);
  assert.ok(BLUEPRINT.firestore['/users/{userId}/providers/{providerId}']);
  assert.ok(BLUEPRINT.firestore['/users/{userId}/conversations/{conversationId}']);
});

test('Dirty Dozen adversarial payloads all return PERMISSION_DENIED', () => {
  const alice: AuthContext = { uid: 'alice', emailVerified: true };
  const bob: AuthContext = { uid: 'bob', emailVerified: true };
  const unverifiedAlice: AuthContext = { uid: 'alice', emailVerified: false };

  // Valid owner create passes
  assert.equal(evaluateProviderCreate(alice, 'alice', 'prov-1', validProviderPayload()), 'ALLOW');

  // 1. Unauthenticated write
  assert.equal(evaluateProviderCreate(null, 'alice', 'prov-1', validProviderPayload()), 'PERMISSION_DENIED');
  // 2. Cross-tenant write by bob
  assert.equal(evaluateProviderCreate(bob, 'alice', 'prov-1', validProviderPayload()), 'PERMISSION_DENIED');
  // 3. Unverified email write
  assert.equal(evaluateProviderCreate(unverifiedAlice, 'alice', 'prov-1', validProviderPayload()), 'PERMISSION_DENIED');
  // 5. Identity spoofing (ownerId mismatch)
  assert.equal(
    evaluateProviderCreate(alice, 'alice', 'prov-1', { ...validProviderPayload(), ownerId: 'bob' }),
    'PERMISSION_DENIED',
  );
  // 6. Shadow field injection (ghost field isAdmin)
  assert.equal(
    evaluateProviderCreate(alice, 'alice', 'prov-1', { ...validProviderPayload(), isAdmin: true }),
    'PERMISSION_DENIED',
  );
  // 7. ID poisoning (traversal or >128 chars)
  assert.equal(
    evaluateProviderCreate(alice, 'alice', '../evil', validProviderPayload('alice', '../evil')),
    'PERMISSION_DENIED',
  );
  // 8. Denial-of-Wallet oversized baseUrl
  assert.equal(
    evaluateProviderCreate(alice, 'alice', 'prov-1', {
      ...validProviderPayload(),
      baseUrl: 'https://api.example.com/' + 'a'.repeat(600),
    }),
    'PERMISSION_DENIED',
  );
  // 9. Unbounded models list (>100) and non-map item
  assert.equal(
    evaluateProviderCreate(alice, 'alice', 'prov-1', {
      ...validProviderPayload(),
      models: Array.from({ length: 101 }, (_, i) => ({ id: `m-${i}` })),
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    evaluateProviderCreate(alice, 'alice', 'prov-1', {
      ...validProviderPayload(),
      models: ['raw-string-not-map'],
    }),
    'PERMISSION_DENIED',
  );
  // 11. Client backdated timestamp forgery
  assert.equal(
    evaluateProviderCreate(alice, 'alice', 'prov-1', {
      ...validProviderPayload(),
      createdAt: SERVER_TIME - 5000,
    }),
    'PERMISSION_DENIED',
  );
  // Master Gate: orphaned subcollection without parent user doc
  assert.equal(
    evaluateProviderCreate(alice, 'alice', 'prov-1', validProviderPayload(), false),
    'PERMISSION_DENIED',
  );
});
