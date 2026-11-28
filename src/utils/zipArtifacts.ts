import JSZip from 'jszip';
import type {
  ChatAttachment,
  ChatMessage,
  DeliverableFile,
  ZipEntryPreview,
} from '../types/provider';

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024; // 20 MB per regular file
const MAX_ZIP_BYTES = 50 * 1024 * 1024; // 50 MB for ZIP archives (extracted client-side)
const MAX_TEXT_PREVIEW_CHARS = 48000;
const MAX_ZIP_ENTRIES = 120;
const MAX_ZIP_ENTRY_TEXT_CHARS = 12000;
const MAX_ZIP_TOTAL_TEXT_CHARS = 120000;
const MAX_ZIP_BINARY_CARRYOVER_BYTES = 512 * 1024; // Preserve binary assets <= 512KB for merged ZIP export

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'mdx', 'json', 'jsonc', 'yaml', 'yml', 'toml', 'xml', 'csv', 'tsv',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'py', 'rb', 'go', 'rs', 'java', 'kt',
  'kts', 'c', 'h', 'cpp', 'cc', 'cxx', 'hpp', 'cs', 'php', 'swift', 'sh', 'bash', 'zsh', 'fish',
  'ps1', 'bat', 'cmd', 'sql', 'html', 'htm', 'css', 'scss', 'sass', 'less', 'svg', 'vue',
  'svelte', 'astro', 'dart', 'lua', 'r', 'scala', 'ex', 'exs', 'zig', 'nix', 'tf', 'hcl',
  'gradle', 'properties', 'env', 'gitignore', 'dockerfile', 'ini', 'conf', 'cfg', 'log',
  'prisma', 'graphql', 'gql', 'rules', 'proto', 'editorconfig', 'npmrc', 'nvmrc',
]);

const EXTENSIONLESS_TEXT_NAMES = new Set([
  'makefile',
  'dockerfile',
  'procfile',
  'readme',
  'license',
  'changelog',
  'authors',
  'gemfile',
  'rakefile',
  'vagrantfile',
  'justfile',
  '.gitignore',
  '.gitattributes',
  '.env',
  '.env.example',
  '.env.local',
  '.dockerignore',
  '.eslintrc',
  '.prettierrc',
  '.babelrc',
  '.npmrc',
  '.nvmrc',
  '.browserslistrc',
]);

const SKIPPED_ZIP_SEGMENTS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.nuxt',
  'out',
  '.cache',
  '__macosx',
  '.venv',
  'venv',
  '__pycache__',
  '.pytest_cache',
  'vendor',
  'target',
  '.gradle',
  '.idea',
]);

const SKIPPED_ZIP_FILENAMES = new Set([
  '.ds_store',
  'thumbs.db',
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  'bun.lockb',
]);

/**
 * Strictly sanitize a path before writing into or reading from a ZIP archive.
 * Blocks zip-slip path traversal (`..`), absolute paths, backslashes, drive letters, and null bytes.
 */
export function sanitizeZipEntryPath(rawPath: string): string | null {
  const cleaned = String(rawPath || '')
    .replace(/\0/g, '')
    .replace(/\\/g, '/')
    .replace(/^[a-zA-Z]:/, '')
    .replace(/^\/+/, '')
    .trim();

  if (!cleaned) return null;

  const segments = cleaned
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '.');

  if (segments.length === 0) return null;
  if (segments.some((s) => s === '..' || s.includes('..'))) return null;

  const normalized = segments.join('/');
  return normalized.length <= 240 ? normalized : normalized.slice(-240);
}

export function shouldSkipZipPath(safePath: string): boolean {
  const parts = safePath.split('/').map((s) => s.toLowerCase());
  const fileName = parts[parts.length - 1] ?? '';
  if (SKIPPED_ZIP_FILENAMES.has(fileName) || fileName.startsWith('._')) {
    return true;
  }
  for (let i = 0; i < parts.length - 1; i++) {
    if (SKIPPED_ZIP_SEGMENTS.has(parts[i])) {
      return true;
    }
  }
  return false;
}

export function isLikelyTextFile(filename: string, mimeType: string): boolean {
  const lowerMime = (mimeType || '').toLowerCase();
  if (
    lowerMime.startsWith('text/') ||
    lowerMime.includes('json') ||
    lowerMime.includes('javascript') ||
    lowerMime.includes('typescript') ||
    lowerMime.includes('xml') ||
    lowerMime.includes('yaml') ||
    lowerMime.includes('svg')
  ) {
    return true;
  }
  const baseName = filename.split('/').pop()?.toLowerCase() ?? '';
  if (EXTENSIONLESS_TEXT_NAMES.has(baseName)) {
    return true;
  }
  const ext = baseName.includes('.') ? baseName.split('.').pop() ?? '' : '';
  return TEXT_EXTENSIONS.has(ext);
}

/**
 * Sniffs raw bytes to detect UTF-8 text files even when their extension is unknown.
 */
function isLikelyUtf8Bytes(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return true;
  const sampleLen = Math.min(bytes.length, 4096);
  let suspicious = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0) return false; // Null byte indicates binary
    if (b < 7 || (b > 14 && b < 32 && b !== 27)) {
      suspicious++;
    }
  }
  return suspicious / sampleLen < 0.05;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const LANG_TO_EXT: Record<string, string> = {
  ts: 'ts',
  typescript: 'ts',
  tsx: 'tsx',
  js: 'js',
  javascript: 'js',
  jsx: 'jsx',
  py: 'py',
  python: 'py',
  html: 'html',
  css: 'css',
  json: 'json',
  sql: 'sql',
  sh: 'sh',
  bash: 'sh',
  md: 'md',
  yaml: 'yml',
  yml: 'yml',
  go: 'go',
  rust: 'rs',
  rs: 'rs',
  java: 'java',
  php: 'php',
};

/**
 * Extracts downloadable deliverable files from an assistant response.
 * Supports explicit ` ```file:path/to/file.ext ` or ` ```lang:path/to/file.ext ` blocks,
 * comment header paths (`// path/to/file.ts`), and standard code blocks as fallback when
 * the model includes a `[ZIP_BUNDLE:name.zip]` marker or multiple files.
 */
export function extractDeliverableFiles(markdown: string): {
  files: DeliverableFile[];
  bundleName?: string;
} {
  const bundleMatch = /\[ZIP_BUNDLE:([a-zA-Z0-9._-]+(?:\.zip)?)\]/i.exec(markdown);
  const bundleName = bundleMatch
    ? bundleMatch[1].endsWith('.zip')
      ? bundleMatch[1]
      : `${bundleMatch[1]}.zip`
    : undefined;

  const filesByPath = new Map<string, DeliverableFile>();
  const unnamedBlocks: Array<{ language: string; content: string }> = [];

  const fenceRegex = /```([^\n]*)\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(markdown)) !== null) {
    const info = match[1].trim();
    const content = match[2];
    if (!content.trim()) continue;

    let detectedPath: string | null = null;
    let language = info.split(/\s+/)[0] || '';

    // Pattern 1: ```file:src/app.ts or ```ts:src/app.ts or ```typescript title="src/app.ts"
    const filePrefix = /^(?:file:|path:)([^\s]+)$/i.exec(info);
    const langColonPath = /^([a-zA-Z0-9_+-]+):([^\s]+)$/.exec(info);
    const titleAttr = /(?:title|file|filename)=["']?([^"'\s]+)["']?/i.exec(info);

    if (filePrefix) {
      detectedPath = sanitizeZipEntryPath(filePrefix[1]);
      language = detectedPath?.split('.').pop() ?? '';
    } else if (langColonPath) {
      language = langColonPath[1];
      detectedPath = sanitizeZipEntryPath(langColonPath[2]);
    } else if (titleAttr) {
      detectedPath = sanitizeZipEntryPath(titleAttr[1]);
    } else {
      // Pattern 2: first line comment like `// src/index.ts` or `# app.py` or `<!-- index.html -->`
      const firstLine = content.split('\n')[0]?.trim() ?? '';
      const commentPath =
        /^(?:\/\/|#|--|\/\*|<!--)\s*(?:file:\s*)?([a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*\.[a-zA-Z0-9]{1,8})\s*(?:\*\/|-->)?$/.exec(
          firstLine,
        );
      if (commentPath) {
        detectedPath = sanitizeZipEntryPath(commentPath[1]);
      }
    }

    if (detectedPath) {
      filesByPath.set(detectedPath, {
        path: detectedPath,
        content,
        language,
      });
    } else {
      unnamedBlocks.push({ language, content });
    }
  }

  // If no explicit paths were found but a ZIP bundle was requested or code blocks exist
  if (filesByPath.size === 0 && unnamedBlocks.length > 0 && (bundleName || unnamedBlocks.length >= 1)) {
    unnamedBlocks.forEach((blk, idx) => {
      const ext = LANG_TO_EXT[blk.language.toLowerCase()] || 'txt';
      const defaultName =
        unnamedBlocks.length === 1 ? `output.${ext}` : `file-${idx + 1}.${ext}`;
      filesByPath.set(defaultName, {
        path: defaultName,
        content: blk.content,
        language: blk.language,
      });
    });
  }

  return {
    files: [...filesByPath.values()],
    bundleName,
  };
}

/**
 * Detects if all paths share a single top-level wrapper folder (e.g. `my-project/src/index.ts`).
 */
function detectCommonRootFolder(paths: string[]): string | null {
  if (paths.length === 0) return null;
  const firstSlash = paths[0].indexOf('/');
  if (firstSlash <= 0) return null;
  const prefix = paths[0].slice(0, firstSlash + 1);
  return paths.every((p) => p.startsWith(prefix)) ? prefix : null;
}

/**
 * Merges agent-generated/edited deliverable files on top of the untouched files extracted
 * from uploaded `.zip` archives in the conversation so the downloaded final `.zip` is a
 * complete, ready-to-run project archive rather than only isolated changed snippets.
 */
export function mergeDeliverablesWithSourceZips(
  deliverables: DeliverableFile[],
  messages: ChatMessage[],
): {
  files: DeliverableFile[];
  mergedFromZip: boolean;
  sourceZipName?: string;
  updatedPaths: string[];
} {
  const sourceEntries: ZipEntryPreview[] = [];
  let sourceZipName: string | undefined;

  for (const msg of messages) {
    if (msg.role !== 'user' || !msg.attachments) continue;
    for (const att of msg.attachments) {
      if (att.kind === 'zip' && att.zipEntries && att.zipEntries.length > 0) {
        sourceZipName = att.name;
        sourceEntries.push(...att.zipEntries);
      }
    }
  }

  if (sourceEntries.length === 0) {
    return {
      files: deliverables,
      mergedFromZip: false,
      updatedPaths: deliverables.map((d) => d.path),
    };
  }

  const byPath = new Map<string, DeliverableFile>();
  for (const entry of sourceEntries) {
    const safePath = sanitizeZipEntryPath(entry.path);
    if (!safePath) continue;
    if (entry.textContent !== undefined) {
      byPath.set(safePath, {
        path: safePath,
        content: entry.textContent,
      });
    } else if (entry.base64Data) {
      byPath.set(safePath, {
        path: safePath,
        content: entry.base64Data,
        isBase64: true,
      });
    }
  }

  const sourcePaths = [...byPath.keys()];
  const commonRoot = detectCommonRootFolder(sourcePaths);
  const updatedPaths: string[] = [];

  for (const file of deliverables) {
    const safePath = sanitizeZipEntryPath(file.path);
    if (!safePath) continue;

    // If the source ZIP has a single root folder (e.g. `app/`) and the agent wrote `src/index.ts`,
    // check whether `app/src/index.ts` exists and update it in place to prevent duplicates.
    let targetPath = safePath;
    if (commonRoot && !safePath.startsWith(commonRoot) && byPath.has(`${commonRoot}${safePath}`)) {
      targetPath = `${commonRoot}${safePath}`;
    }

    byPath.set(targetPath, {
      ...file,
      path: targetPath,
    });
    updatedPaths.push(targetPath);
  }

  return {
    files: [...byPath.values()],
    mergedFromZip: true,
    sourceZipName,
    updatedPaths,
  };
}

export async function buildZipBlob(files: DeliverableFile[]): Promise<Blob> {
  const zip = new JSZip();
  let added = 0;

  for (const file of files) {
    const safePath = sanitizeZipEntryPath(file.path);
    if (!safePath) continue;
    if (file.isBase64) {
      zip.file(safePath, file.content, { base64: true });
    } else {
      zip.file(safePath, file.content);
    }
    added++;
  }

  if (added === 0) {
    zip.file('README.txt', 'BdcoderAI deliverable archive (no files included).\n');
  }

  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_') || 'bdcoderai-bundle.zip';
  const finalName = safeName.endsWith('.zip') ? safeName : `${safeName}.zip`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = finalName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 2500);
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

/**
 * Safely auto-extracts a ZIP archive buffer, skipping build/junk directories
 * (`node_modules`, `.git`, `dist`, `__MACOSX`, lockfiles, etc.) and preserving
 * source text plus small binary assets for complete final ZIP re-packaging.
 */
export async function extractZipBuffer(
  buffer: ArrayBuffer | Uint8Array,
): Promise<{ entries: ZipEntryPreview[]; truncated: boolean; skippedCount: number }> {
  const zip = await JSZip.loadAsync(buffer);
  const entries: ZipEntryPreview[] = [];
  let totalExtractedChars = 0;
  let truncated = false;
  let skippedCount = 0;

  const allFiles = Object.values(zip.files).filter((entry) => !entry.dir);
  const validFiles: Array<{ entry: JSZip.JSZipObject; safePath: string }> = [];

  for (const entry of allFiles) {
    const safePath = sanitizeZipEntryPath(entry.name);
    if (!safePath || shouldSkipZipPath(safePath)) {
      skippedCount++;
      continue;
    }
    validFiles.push({ entry, safePath });
  }

  // Sort source files first (shallow paths & known code/text files first)
  validFiles.sort((a, b) => {
    const aText = isLikelyTextFile(a.safePath, '') ? 0 : 1;
    const bText = isLikelyTextFile(b.safePath, '') ? 0 : 1;
    if (aText !== bText) return aText - bText;
    return a.safePath.localeCompare(b.safePath);
  });

  for (const { entry, safePath } of validFiles.slice(0, MAX_ZIP_ENTRIES)) {
    const bytes = await entry.async('uint8array');
    const uncompressedSize = bytes.byteLength;
    let textContent: string | undefined;
    let base64Data: string | undefined;

    const treatAsText =
      isLikelyTextFile(safePath, '') ||
      (uncompressedSize <= 200 * 1024 && isLikelyUtf8Bytes(bytes));

    if (treatAsText && totalExtractedChars < MAX_ZIP_TOTAL_TEXT_CHARS) {
      try {
        const raw = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        const allowed = Math.min(
          MAX_ZIP_ENTRY_TEXT_CHARS,
          MAX_ZIP_TOTAL_TEXT_CHARS - totalExtractedChars,
        );
        if (raw.length > allowed) {
          textContent = raw.slice(0, allowed) + '\n…[truncated]';
          truncated = true;
        } else {
          textContent = raw;
        }
        totalExtractedChars += textContent.length;
      } catch {
        // Fallback to binary carryover below
      }
    }

    if (textContent === undefined && uncompressedSize <= MAX_ZIP_BINARY_CARRYOVER_BYTES) {
      try {
        base64Data = await entry.async('base64');
      } catch {
        // Ignore unreadable binary
      }
    }

    entries.push({
      path: safePath,
      size: uncompressedSize,
      textContent,
      base64Data,
    });
  }

  if (validFiles.length > MAX_ZIP_ENTRIES) {
    truncated = true;
  }

  return { entries, truncated, skippedCount };
}

export async function processUploadedFile(file: File): Promise<ChatAttachment> {
  const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const mimeType = file.type || 'application/octet-stream';
  const lowerName = file.name.toLowerCase();
  const isZip =
    lowerName.endsWith('.zip') ||
    mimeType.includes('zip') ||
    mimeType === 'application/x-zip-compressed' ||
    mimeType === 'multipart/x-zip';

  const maxAllowed = isZip ? MAX_ZIP_BYTES : MAX_ATTACHMENT_BYTES;
  if (file.size > maxAllowed) {
    throw new Error(
      `"${file.name}" exceeds the ${Math.round(maxAllowed / (1024 * 1024))} MB limit.`,
    );
  }

  // 1. Photos / Images
  if (mimeType.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(lowerName)) {
    const dataUrl = await readAsDataUrl(file);
    return {
      id,
      name: file.name,
      mimeType: mimeType.startsWith('image/') ? mimeType : 'image/png',
      size: file.size,
      kind: 'image',
      dataUrl,
    };
  }

  // 2. ZIP archives — auto-extract project files skipping build/junk directories
  if (isZip) {
    try {
      const buffer = await file.arrayBuffer();
      const { entries, truncated, skippedCount } = await extractZipBuffer(buffer);
      return {
        id,
        name: file.name,
        mimeType: 'application/zip',
        size: file.size,
        kind: 'zip',
        zipEntries: entries,
        skippedCount,
        truncated,
      };
    } catch {
      throw new Error(`Could not extract "${file.name}". Please ensure it is a valid .zip archive.`);
    }
  }

  // 3. Text, code, config, JSON, CSV, Markdown, SVG
  if (isLikelyTextFile(file.name, mimeType)) {
    const raw = await file.text();
    const truncated = raw.length > MAX_TEXT_PREVIEW_CHARS;
    return {
      id,
      name: file.name,
      mimeType,
      size: file.size,
      kind: 'text',
      textContent: truncated ? raw.slice(0, MAX_TEXT_PREVIEW_CHARS) + '\n…[truncated]' : raw,
      truncated,
    };
  }

  // 4. Any other binary file (PDF, DOCX, XLSX, audio, video, archives, executables, etc.)
  return {
    id,
    name: file.name,
    mimeType,
    size: file.size,
    kind: 'file',
    textContent: `[Binary file attached: ${file.name} · type: ${mimeType} · size: ${formatFileSize(file.size)}]`,
  };
}
