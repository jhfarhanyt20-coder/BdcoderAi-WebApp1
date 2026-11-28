# BdcoderAI

**BdcoderAI** is a full-dark, universal AI coding and multimodal workspace that lets you connect any custom AI API provider (such as Z Code AI, OpenRouter, OpenAI, Anthropic, Google Gemini, DeepSeek, Groq, or your own gateway), attach any file, photo, or `.zip` project archive, and automatically package completed work into a downloadable final `.zip`.

---

## Features

- **Universal Custom Provider Support**
  - Add any custom provider from **Settings → Add Custom Provider** with a Provider Name, Base URL, API Key, and auto-detected API format (OpenAI-compatible, Anthropic, or Gemini).
  - Type the first character of a model name to automatically fetch and filter matching models live from the provider.
  - Live model specifications—context window, max output tokens, pricing, modalities, and capabilities—are automatically fetched and displayed directly inside the composer.

- **All-File, Photo & Smart `.zip` Auto-Extract Workflow**
  - Attach code files, documents, photos/images, or `.zip` project archives (up to 50 MB) via file picker, drag-and-drop, or clipboard paste.
  - Uploaded `.zip` archives are automatically extracted client-side while skipping build/junk directories (`node_modules/`, `.git/`, `dist/`, `build/`, `__MACOSX/`, lockfiles).
  - When BdcoderAI edits your project or generates new files, it automatically merges modified and newly created files with all untouched original files from your uploaded `.zip` into a ready-to-download **Final `.zip`** archive.

- **85% Automatic Context Compaction & Live Token Ring**
  - A real-time SVG ring in the composer tracks token usage against the active model's context window.
  - When usage reaches **85%**, BdcoderAI automatically summarizes earlier turns into a structured checkpoint (preserving objectives, decisions, active work state, and relevant files) while keeping recent turns verbatim so long tasks stay accurate without losing context.
  - Also supports one-click manual compaction at any time.

- **Private Per-User Cloud Vault (Firebase Auth + Firestore)**
  - Sign in with Google from the sidebar to securely save your custom providers, API keys, models, and conversations across devices and browser sessions.
  - Strictly isolated per user: when deployed publicly, every visitor starts with a fresh empty workspace and connects their own API keys—no user can ever read or access another user's credentials or chats.

- **Dark Obsidian UI & Bilingual Support**
  - Designed in a distraction-free full dark theme with instant switching between **English** and **বাংলা (Bengali)** interfaces.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **Backend Proxy:** Express (`server.ts`) with SSRF-safe external provider routing & SSE streaming
- **Archive Engine:** JSZip (safe zip-slip-protected extraction & merged final ZIP generation)
- **Cloud Persistence:** Firebase Authentication (Google Sign-In) & Cloud Firestore with owner-scoped security rules

---

## Getting Started

### Prerequisites

- Node.js 20+
- npm (or Bun)

### Installation

```bash
git clone https://github.com/jhfarhanyt20-coder/BdcoderAi-WebApp1.git
cd BdcoderAi-WebApp1
npm install
```

### Run Locally

```bash
npm run dev
```

The app runs on `http://localhost:3000`.

### Build & Type-Check

```bash
npm run lint
npm run build
```

---

## Using Custom Providers

1. Open **Settings** and click **Add Custom Provider**.
2. Enter your **Provider Name**, **Base URL** (e.g. `https://api.zcode.ai/v1` or `https://openrouter.ai/api/v1`), and **API Key**.
3. Start typing in the **Add Model** input—matching models are fetched automatically from your provider.
4. Save the provider and select any model directly from the **Composer** to see live specs and start chatting.

---

## Security Highlights

- **Per-User Data Isolation:** Firestore security rules enforce verified authentication and strict owner-only access (`request.auth.uid == userId`) on all user profiles, provider vaults, and conversations.
- **No Leaked Cloud Keys:** Signed-in cloud provider credentials are not written to browser `localStorage` and are cleared from memory immediately on sign-out.
- **Safe Proxy & Archive Handling:** Upstream API requests validate external URLs against SSRF/private-network targets, and ZIP extraction/creation blocks path-traversal (`../`) entries.

---

## License

MIT
