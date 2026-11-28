import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { DEMO_MODELS } from './server/demoProvider';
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
