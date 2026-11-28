import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_BASE_URL,
  isPrivateOrReservedIp,
  validateExternalBaseUrlSync,
} from './security';

test('accepts valid HTTPS public API URLs, bare public domains, and demo sandbox URL', () => {
  assert.equal(validateExternalBaseUrlSync('https://api.zcode.ai/v1').ok, true);
  assert.equal(validateExternalBaseUrlSync('https://openrouter.ai/api/v1/').normalizedUrl, 'https://openrouter.ai/api/v1');
  assert.equal(validateExternalBaseUrlSync('openrouter.ai/api/v1').normalizedUrl, 'https://openrouter.ai/api/v1');
  assert.equal(validateExternalBaseUrlSync('127.0.0.1:3000/v1').ok, false);
  assert.equal(validateExternalBaseUrlSync('internal.local/v1').ok, false);
  const demo = validateExternalBaseUrlSync(DEMO_BASE_URL);
  assert.equal(demo.ok, true);
  assert.equal(demo.isDemo, true);
});

test('blocks SSRF targets, private networks, metadata IPs, and non-HTTPS schemes', () => {
  const blockedUrls = [
    'http://api.openai.com/v1',
    'http://127.0.0.1:3000/v1',
    'https://localhost:8080/v1',
    'https://169.254.169.254/latest/meta-data',
    'https://metadata.google.internal/computeMetadata/v1',
    'https://10.0.0.1/v1',
    'https://172.16.0.5/v1',
    'https://192.168.1.10/v1',
    'https://[::1]/v1',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@api.zcode.ai/v1',
    'https://internal.local/v1',
  ];

  for (const url of blockedUrls) {
    const res = validateExternalBaseUrlSync(url);
    assert.equal(res.ok, false, `Expected ${url} to be blocked`);
  }
});

test('classifies private and public IPv4/IPv6 addresses accurately', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.24.0.1'), true);
  assert.equal(isPrivateOrReservedIp('172.20.10.1'), true);
  assert.equal(isPrivateOrReservedIp('192.168.0.1'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1'), true);
  assert.equal(isPrivateOrReservedIp('fc00::1'), true);

  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
  assert.equal(isPrivateOrReservedIp('1.1.1.1'), false);
  assert.equal(isPrivateOrReservedIp('2606:4700:4700::1111'), false);
});
