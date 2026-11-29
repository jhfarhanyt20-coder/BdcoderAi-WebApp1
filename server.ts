import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { DEMO_MODELS } from './server/demoProvider';
import { discoverWorkingGeminiModels } from './server/geminiService';
import {
  fetchModelsFromProvider,
  fetchSingleModelFromProvider,
  streamChatFromProvider,
  type ProxyChatMessage,
} from './server/providerAdapter';
import type { ApiFormat } from './src/types/provider';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VALID_FORMATS = new Set<ApiFormat>(['auto', 'openai', 'anthropic', 'gemini']);

function parseFormat(value: unknown): ApiFormat {
  return typeof value === 'string' && VALID_FORMATS.has(value as ApiFormat)
    ? (value as ApiFormat)
    : 'auto';
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.disable('x-powered-by');
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Built-in demo models endpoint for sandbox testing
  app.get('/api/demo/v1/models', (_req, res) => {
    res.json({ object: 'list', data: DEMO_MODELS });
  });

  // Live probe of working Gemini models for the server-configured GEMINI_API_KEY
  app.get('/api/gemini/working-models', async (req, res) => {
    try {
      const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const result = await discoverWorkingGeminiModels(undefined, refresh);
      res.json(result);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to verify server Gemini models.';
      res.status(502).json({ error: message });
    }
  });

  // Live probe of working models for a user-provided Gemini API key in Settings
  app.post('/api/proxy/verify-models', async (req, res) => {
    const { baseUrl, apiKey, apiFormat } = req.body ?? {};
    const urlStr = typeof baseUrl === 'string' ? baseUrl.trim() : '';
    const keyStr = typeof apiKey === 'string' ? apiKey.trim() : '';
    const format = parseFormat(apiFormat);

    if (urlStr === 'gemini://server-managed') {
      try {
        const result = await discoverWorkingGeminiModels(undefined, true);
        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to verify Gemini models.';
        res.status(502).json({ error: message });
      }
      return;
    }

    const isGeminiEndpoint =
      format === 'gemini' || urlStr.toLowerCase().includes('generativelanguage.googleapis.com');

    if (isGeminiEndpoint) {
      if (!keyStr) {
        res.status(400).json({ error: 'Gemini API key is required to verify working models.' });
        return;
      }
      try {
        const result = await discoverWorkingGeminiModels(keyStr, true);
        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to verify Gemini models.';
        res.status(502).json({ error: message });
      }
      return;
    }

    // For non-Gemini providers, return live fetched models
    if (!urlStr) {
      res.status(400).json({ error: 'Base URL is required.' });
      return;
    }
    try {
      const fetched = await fetchModelsFromProvider({
        baseUrl: urlStr,
        apiKey: keyStr,
        apiFormat: format,
      });
      res.json({
        configured: true,
        workingModels: fetched.models.slice(0, 20),
        failedModels: [],
        testedCount: fetched.models.length,
        checkedAt: Date.now(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to verify provider models.';
      res.status(502).json({ error: message });
    }
  });

  // Proxy route to fetch & normalize models from any custom provider
  app.post('/api/proxy/models', async (req, res) => {
    const { baseUrl, apiKey, apiFormat } = req.body ?? {};
    if (typeof baseUrl !== 'string' || !baseUrl.trim()) {
      res.status(400).json({ error: 'Base URL is required.' });
      return;
    }

    try {
      const result = await fetchModelsFromProvider({
        baseUrl: baseUrl.trim(),
        apiKey: typeof apiKey === 'string' ? apiKey.trim() : '',
        apiFormat: parseFormat(apiFormat),
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch models from provider.';
      res.status(502).json({ error: message });
    }
  });

  // Proxy route to fetch & enrich metadata for a single model ID
  app.post('/api/proxy/model-info', async (req, res) => {
    const { baseUrl, apiKey, apiFormat, modelId } = req.body ?? {};
    if (typeof baseUrl !== 'string' || !baseUrl.trim()) {
      res.status(400).json({ error: 'Base URL is required.' });
      return;
    }
    if (typeof modelId !== 'string' || !modelId.trim()) {
      res.status(400).json({ error: 'Model ID is required.' });
      return;
    }

    try {
      const result = await fetchSingleModelFromProvider({
        baseUrl: baseUrl.trim(),
        apiKey: typeof apiKey === 'string' ? apiKey.trim() : '',
        apiFormat: parseFormat(apiFormat),
        modelId: modelId.trim(),
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch model info from provider.';
      res.status(502).json({ error: message });
    }
  });

  // Proxy route to stream chat completions from any custom provider
  app.post('/api/proxy/chat', async (req, res) => {
    const { baseUrl, apiKey, apiFormat, providerName, model, messages, temperature, maxTokens } =
      req.body ?? {};

    if (typeof baseUrl !== 'string' || !baseUrl.trim()) {
      res.status(400).json({ error: 'Base URL is required.' });
      return;
    }
    if (typeof model !== 'string' || !model.trim()) {
      res.status(400).json({ error: 'Model ID is required.' });
      return;
    }
    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'At least one message is required.' });
      return;
    }

    const sanitizedMessages: ProxyChatMessage[] = [];
    for (const rawMsg of messages) {
      if (
        rawMsg &&
        typeof rawMsg === 'object' &&
        (rawMsg.role === 'user' || rawMsg.role === 'assistant' || rawMsg.role === 'system') &&
        typeof rawMsg.content === 'string'
      ) {
        const rawAttachments = Array.isArray(rawMsg.attachments) ? rawMsg.attachments.slice(0, 12) : undefined;
        sanitizedMessages.push({
          role: rawMsg.role,
          content: rawMsg.content,
          ...(rawAttachments && rawAttachments.length > 0 ? { attachments: rawAttachments } : {}),
        });
      }
    }

    if (sanitizedMessages.length === 0) {
      res.status(400).json({ error: 'No valid messages provided.' });
      return;
    }

    await streamChatFromProvider(res, {
      baseUrl: baseUrl.trim(),
      apiKey: typeof apiKey === 'string' ? apiKey.trim() : '',
      apiFormat: parseFormat(apiFormat),
      providerName: typeof providerName === 'string' ? providerName.slice(0, 80) : undefined,
      model: model.trim(),
      messages: sanitizedMessages,
      temperature: typeof temperature === 'number' ? temperature : undefined,
      maxTokens: typeof maxTokens === 'number' ? maxTokens : undefined,
    });
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BdcoderAI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
