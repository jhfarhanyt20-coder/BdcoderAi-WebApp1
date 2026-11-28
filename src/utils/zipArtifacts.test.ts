import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import type { ChatMessage } from '../types/provider';
import {
  buildZipBlob,
  extractDeliverableFiles,
  extractZipBuffer,
  mergeDeliverablesWithSourceZips,
  sanitizeZipEntryPath,
  shouldSkipZipPath,
} from './zipArtifacts';

test('sanitizeZipEntryPath blocks zip-slip traversal and normalizes safe paths', () => {
  assert.equal(sanitizeZipEntryPath('src/index.ts'), 'src/index.ts');
  assert.equal(sanitizeZipEntryPath('/src/components/App.tsx'), 'src/components/App.tsx');
  assert.equal(sanitizeZipEntryPath('folder\\nested\\file.json'), 'folder/nested/file.json');

  assert.equal(sanitizeZipEntryPath('../etc/passwd'), null);
  assert.equal(sanitizeZipEntryPath('src/../../secret.env'), null);
  assert.equal(sanitizeZipEntryPath('..'), null);
  assert.equal(sanitizeZipEntryPath(''), null);
});

test('shouldSkipZipPath filters node_modules, .git, dist, __MACOSX, and lockfiles', () => {
  assert.equal(shouldSkipZipPath('node_modules/react/index.js'), true);
  assert.equal(shouldSkipZipPath('my-app/node_modules/lodash/fp.js'), true);
  assert.equal(shouldSkipZipPath('.git/HEAD'), true);
  assert.equal(shouldSkipZipPath('__MACOSX/._README.md'), true);
  assert.equal(shouldSkipZipPath('my-app/dist/bundle.js'), true);
  assert.equal(shouldSkipZipPath('package-lock.json'), true);

  assert.equal(shouldSkipZipPath('src/index.ts'), false);
  assert.equal(shouldSkipZipPath('my-app/Makefile'), false);
  assert.equal(shouldSkipZipPath('package.json'), false);
});

test('extractZipBuffer auto-extracts project files and skips junk directories', async () => {
  const zip = new JSZip();
  zip.file('my-app/src/index.ts', 'export const version = "1.0.0";\n');
  zip.file('my-app/README.md', '# My App\n');
  zip.file('my-app/Makefile', 'build:\n\techo ok\n');
  zip.file('my-app/node_modules/pkg/index.js', 'module.exports = {};');
  zip.file('__MACOSX/my-app/._README.md', 'junk');
  zip.file('.git/config', '[core]');

  const buf = await zip.generateAsync({ type: 'uint8array' });
  const extracted = await extractZipBuffer(buf);

  assert.equal(extracted.skippedCount, 3);
  assert.equal(extracted.entries.length, 3);
  assert.ok(extracted.entries.some((e) => e.path === 'my-app/src/index.ts' && e.textContent?.includes('1.0.0')));
  assert.ok(extracted.entries.some((e) => e.path === 'my-app/Makefile' && e.textContent?.includes('echo ok')));
});

test('mergeDeliverablesWithSourceZips overlays agent edits onto original uploaded ZIP files', async () => {
  const messages: ChatMessage[] = [
    {
      id: 'u1',
      role: 'user',
      content: 'Update version to 2.0.0 and return final ZIP',
      createdAt: 1000,
      attachments: [
        {
          id: 'zip1',
          name: 'my-app.zip',
          mimeType: 'application/zip',
          size: 512,
          kind: 'zip',
          zipEntries: [
            { path: 'my-app/src/index.ts', size: 32, textContent: 'export const version = "1.0.0";\n' },
            { path: 'my-app/README.md', size: 10, textContent: '# My App\n' },
          ],
        },
      ],
    },
  ];

  // Agent outputs relative path without root wrapper folder + a brand new file
  const merged = mergeDeliverablesWithSourceZips(
    [
      { path: 'src/index.ts', content: 'export const version = "2.0.0";\n' },
      { path: 'my-app/CHANGELOG.md', content: '## 2.0.0\nUpdated version.\n' },
    ],
    messages,
  );

  assert.equal(merged.mergedFromZip, true);
  assert.equal(merged.sourceZipName, 'my-app.zip');
  assert.equal(merged.files.length, 3);

  const blob = await buildZipBlob(merged.files);
  const loaded = await JSZip.loadAsync(await blob.arrayBuffer());
  assert.equal(await loaded.files['my-app/src/index.ts'].async('string'), 'export const version = "2.0.0";\n');
  assert.equal(await loaded.files['my-app/README.md'].async('string'), '# My App\n');
  assert.equal(await loaded.files['my-app/CHANGELOG.md'].async('string'), '## 2.0.0\nUpdated version.\n');
});

test('extractDeliverableFiles extracts explicit file: blocks, comment headers, and ZIP bundle name', () => {
  const md = [
    'Here is your finished project package [ZIP_BUNDLE:bdcoder-starter.zip]:',
    '',
    '```file:src/index.ts',
    'export function greet() { return "Hello from BdcoderAI"; }',
    '```',
    '',
    '```json:package.json',
    '{"name":"demo","version":"1.0.0"}',
    '```',
  ].join('\n');

  const result = extractDeliverableFiles(md);
  assert.equal(result.bundleName, 'bdcoder-starter.zip');
  assert.equal(result.files.length, 2);
  assert.equal(result.files[0].path, 'src/index.ts');
  assert.equal(result.files[1].path, 'package.json');
});

test('buildZipBlob creates a valid readable ZIP archive excluding unsafe paths', async () => {
  const blob = await buildZipBlob([
    { path: 'index.html', content: '<h1>BdcoderAI</h1>' },
    { path: 'src/app.js', content: 'console.log("BdcoderAI");' },
    { path: '../../evil.sh', content: 'echo nope' },
  ]);

  const loaded = await JSZip.loadAsync(await blob.arrayBuffer());
  assert.ok(loaded.files['index.html']);
  assert.ok(loaded.files['src/app.js']);
  assert.equal(loaded.files['../../evil.sh'], undefined);
  assert.equal(await loaded.files['index.html'].async('string'), '<h1>BdcoderAI</h1>');
});
