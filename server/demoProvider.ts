export interface DemoRawModel {
  id: string;
  name: string;
  owned_by: string;
  context_length: number;
  max_output_tokens: number;
  description: string;
  created: number;
  pricing: {
    prompt: string;
    completion: string;
  };
  architecture: {
    input_modalities: string[];
    output_modalities: string[];
  };
  supported_parameters: string[];
}

export const DEMO_MODELS: DemoRawModel[] = [
  {
    id: 'bdcoder-ai-pro',
    name: 'BdcoderAI Pro',
    owned_by: 'bdcoderai',
    context_length: 256000,
    max_output_tokens: 32768,
    description:
      'Flagship BdcoderAI coding & multimodal agent tuned for full-stack architecture, file/photo/ZIP analysis, deliverable ZIP packaging, and long-horizon tasks.',
    created: 1762000000,
    pricing: { prompt: '0.0000015', completion: '0.000006' },
    architecture: { input_modalities: ['text', 'image', 'file'], output_modalities: ['text'] },
    supported_parameters: ['temperature', 'max_tokens', 'tools', 'response_format', 'reasoning'],
  },
  {
    id: 'zcode-coder-pro',
    name: 'Z Code Coder Pro',
    owned_by: 'zcode-ai',
    context_length: 256000,
    max_output_tokens: 32768,
    description:
      'Flagship Z Code AI software engineering model tuned for full-stack architecture, refactoring, and multi-file tool calling.',
    created: 1759276800,
    pricing: { prompt: '0.0000018', completion: '0.0000072' },
    architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
    supported_parameters: ['temperature', 'max_tokens', 'tools', 'response_format', 'reasoning'],
  },
  {
    id: 'zcode-omni-2.5',
    name: 'Z Code Omni 2.5',
    owned_by: 'zcode-ai',
    context_length: 128000,
    max_output_tokens: 16384,
    description:
      'Low-latency multimodal model from Z Code AI for rapid interactive coding, UI analysis, and daily workflows.',
    created: 1756684800,
    pricing: { prompt: '0.0000005', completion: '0.000002' },
    architecture: { input_modalities: ['text', 'image', 'audio'], output_modalities: ['text'] },
    supported_parameters: ['temperature', 'max_tokens', 'tools', 'response_format'],
  },
  {
    id: 'zcode-reasoner-r2',
    name: 'Z Code Reasoner R2',
    owned_by: 'zcode-ai',
    context_length: 200000,
    max_output_tokens: 65536,
    description:
      'Extended step-by-step reasoning model built for complex debugging, systems design, and formal verification.',
    created: 1761955200,
    pricing: { prompt: '0.000003', completion: '0.000012' },
    architecture: { input_modalities: ['text'], output_modalities: ['text'] },
    supported_parameters: ['temperature', 'max_tokens', 'reasoning', 'tools'],
  },
  {
    id: 'claude-sonnet-4.5',
    name: 'Claude Sonnet 4.5',
    owned_by: 'anthropic',
    context_length: 200000,
    max_output_tokens: 16384,
    description:
      'Balanced frontier intelligence for coding agents, nuanced prose, and reliable structured tool use.',
    created: 1758000000,
    pricing: { prompt: '0.000003', completion: '0.000015' },
    architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
    supported_parameters: ['temperature', 'max_tokens', 'tools', 'reasoning'],
  },
  {
    id: 'claude-opus-4.1',
    name: 'Claude Opus 4.1',
    owned_by: 'anthropic',
    context_length: 200000,
    max_output_tokens: 32768,
    description:
      'Deep reasoning model designed for hard architectural decisions, research synthesis, and long-horizon tasks.',
    created: 1755000000,
    pricing: { prompt: '0.000015', completion: '0.000075' },
    architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
    supported_parameters: ['temperature', 'max_tokens', 'tools', 'reasoning'],
  },
  {
    id: 'gpt-4.1',
    name: 'GPT-4.1',
    owned_by: 'openai',
    context_length: 1000000,
    max_output_tokens: 32768,
    description:
      '1M-context flagship general and coding model with strong instruction following and structured output reliability.',
    created: 1750000000,
    pricing: { prompt: '0.000002', completion: '0.000008' },
    architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
    supported_parameters: ['temperature', 'max_tokens', 'tools', 'response_format'],
  },
  {
    id: 'gpt-4o-mini',
    name: 'GPT-4o Mini',
    owned_by: 'openai',
    context_length: 128000,
    max_output_tokens: 16384,
    description:
      'Compact multimodal model optimized for high-volume queries, quick edits, and cost-efficient routing.',
    created: 1745000000,
    pricing: { prompt: '0.00000015', completion: '0.0000006' },
    architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
    supported_parameters: ['temperature', 'max_tokens', 'tools', 'response_format'],
  },
  {
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    owned_by: 'google',
    context_length: 1000000,
    max_output_tokens: 65536,
    description:
      'Long-context multimodal reasoning model supporting million-token repositories, images, and audio.',
    created: 1757000000,
    pricing: { prompt: '0.00000125', completion: '0.00001' },
    architecture: { input_modalities: ['text', 'image', 'audio'], output_modalities: ['text'] },
    supported_parameters: ['temperature', 'max_tokens', 'tools', 'reasoning', 'response_format'],
  },
  {
    id: 'gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    owned_by: 'google',
    context_length: 1000000,
    max_output_tokens: 65536,
    description:
      'Ultra-fast hybrid reasoning model with 1M context window and low per-token pricing.',
    created: 1757200000,
    pricing: { prompt: '0.00000015', completion: '0.0000006' },
    architecture: { input_modalities: ['text', 'image', 'audio'], output_modalities: ['text'] },
    supported_parameters: ['temperature', 'max_tokens', 'tools', 'reasoning', 'response_format'],
  },
  {
    id: 'deepseek-r1',
    name: 'DeepSeek R1',
    owned_by: 'deepseek',
    context_length: 128000,
    max_output_tokens: 16384,
    description:
      'Open-weight reasoning model delivering transparent chain-of-thought for math, logic, and backend code.',
    created: 1748000000,
    pricing: { prompt: '0.00000055', completion: '0.00000219' },
    architecture: { input_modalities: ['text'], output_modalities: ['text'] },
    supported_parameters: ['temperature', 'max_tokens', 'reasoning'],
  },
  {
    id: 'deepseek-v3',
    name: 'DeepSeek V3',
    owned_by: 'deepseek',
    context_length: 128000,
    max_output_tokens: 8192,
    description:
      'Fast MoE general-purpose and coding model with strong multilingual support including Bengali and English.',
    created: 1747000000,
    pricing: { prompt: '0.00000027', completion: '0.0000011' },
    architecture: { input_modalities: ['text'], output_modalities: ['text'] },
    supported_parameters: ['temperature', 'max_tokens', 'tools', 'response_format'],
  },
  {
    id: 'llama-4-maverick',
    name: 'Llama 4 Maverick',
    owned_by: 'meta',
    context_length: 1000000,
    max_output_tokens: 16384,
    description:
      'Open-weight multimodal mixture-of-experts model built for fast inference across custom endpoints.',
    created: 1754000000,
    pricing: { prompt: '0.0000002', completion: '0.0000006' },
    architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
    supported_parameters: ['temperature', 'max_tokens', 'tools'],
  },
  {
    id: 'qwen-3-coder-480b',
    name: 'Qwen 3 Coder 480B',
    owned_by: 'qwen',
    context_length: 256000,
    max_output_tokens: 32768,
    description:
      'Specialized open-weight code generation model with repository-scale context and tool execution.',
    created: 1760000000,
    pricing: { prompt: '0.0000004', completion: '0.0000016' },
    architecture: { input_modalities: ['text'], output_modalities: ['text'] },
    supported_parameters: ['temperature', 'max_tokens', 'tools', 'response_format'],
  },
];

export function buildDemoCompactionSummary(transcriptPrompt: string): string {
  const userLines = [...transcriptPrompt.matchAll(/\[user\]\s+([^\n]+)/g)]
    .map((m) => m[1].trim())
    .filter(Boolean);
  const assistantLines = [...transcriptPrompt.matchAll(/\[assistant\]\s+([^\n]+)/g)]
    .map((m) => m[1].trim())
    .filter(Boolean);
  const fileMatches = [
    ...transcriptPrompt.matchAll(/(?:file attached|zip attached|generated deliverable files|image attached):\s*([^\]\n]+)/gi),
  ].map((m) => m[1].trim());

  const objective = userLines[0]
    ? userLines[0].slice(0, 220)
    : 'Continue the user\'s software engineering workflow in BdcoderAI.';
  const latestUser = userLines[userLines.length - 1]
    ? userLines[userLines.length - 1].slice(0, 220)
    : objective;
  const uniqueFiles = [...new Set(fileMatches)].slice(0, 10);

  return [
    '## Objective',
    `- ${objective}`,
    '',
    '## Requirements',
    ...(userLines.length > 0
      ? userLines.slice(-4).map((l) => `- ${l.slice(0, 180)}`)
      : ['- Maintain BdcoderAI persona and preserve attached context and generated files.']),
    '',
    '## Decisions',
    '- Structured deliverables packaged cleanly for direct ZIP export.',
    '',
    '## Work State',
    '### Completed',
    ...(assistantLines.length > 0
      ? assistantLines.slice(-4).map((l) => `- ${l.slice(0, 180)}`)
      : ['- Initial discovery and setup completed.']),
    '### Active',
    `- ${latestUser}`,
    '### Blocked',
    '- (none)',
    '',
    '## Next Move',
    '1. Continue directly from the latest user turn and keep all generated files consistent.',
    '',
    '## Relevant Files',
    ...(uniqueFiles.length > 0
      ? uniqueFiles.map((f) => `- \`${f}\`: referenced or produced during session`)
      : ['- (none)']),
    '',
    '## Important Context',
    '- Assistant identity is BdcoderAI; earlier turns were checkpointed to keep full task continuity within the context window.',
  ].join('\n');
}

export interface DemoZipContext {
  zipName: string;
  entries: Array<{ path: string; size: number; textContent?: string }>;
}

export function buildDemoReply(
  modelId: string,
  userMessage: string,
  providerName = 'BdcoderAI Sandbox',
  attachmentSummary?: string,
  zipContext?: DemoZipContext,
): string {
  // Handle OpenCode-style compaction requests in sandbox mode
  if (userMessage.includes('<conversation>') && userMessage.includes('## Work State')) {
    return buildDemoCompactionSummary(userMessage);
  }

  const model = DEMO_MODELS.find((m) => m.id === modelId);
  const displayName = model?.name ?? modelId;
  const ctxLabel = model
    ? model.context_length >= 1_000_000
      ? `${model.context_length / 1_000_000}M`
      : `${Math.round(model.context_length / 1000)}K`
    : '256K';
  const trimmedPrompt = userMessage.trim();

  if (zipContext && zipContext.entries.length > 0) {
    const baseZipName = zipContext.zipName.replace(/\.zip$/i, '').replace(/[^a-zA-Z0-9._-]/g, '-') || 'project';
    const finalZipName = `updated-${baseZipName}.zip`;
    const firstEditable =
      zipContext.entries.find((e) => e.textContent !== undefined && /\.(ts|tsx|js|jsx|py|html|css|json|md)$/i.test(e.path)) ??
      zipContext.entries.find((e) => e.textContent !== undefined);
    const listedPaths = zipContext.entries
      .slice(0, 8)
      .map((e) => `- \`${e.path}\``)
      .join('\n');

    const updatedBlock = firstEditable
      ? [
          `\`\`\`file:${firstEditable.path}`,
          `// Updated by BdcoderAI (${displayName}) for: ${trimmedPrompt.slice(0, 120)}`,
          (firstEditable.textContent ?? '').trimEnd(),
          '```',
        ].join('\n')
      : [
          '```file:BDCODERAI_NOTES.md',
          `# Updated by BdcoderAI`,
          '',
          `Task: ${trimmedPrompt}`,
          '```',
        ].join('\n');

    return [
      `I am **BdcoderAI** (${displayName} · ${ctxLabel} context). I automatically extracted **${zipContext.zipName}** (${zipContext.entries.length} project ${zipContext.entries.length === 1 ? 'file' : 'files'}) and applied your requested changes [ZIP_BUNDLE:${finalZipName}].`,
      '',
      '### Extracted Files Reviewed',
      listedPaths,
      '',
      '### Updated Deliverable',
      updatedBlock,
      '',
      `Click **Download ZIP** below to save **${finalZipName}** — BdcoderAI has automatically merged your modified files with all untouched files from **${zipContext.zipName}**.`,
    ].join('\n');
  }

  const asksIdentity = /(your name|who are you|what are you|tomar nam|apnar nam|nam ki|নাম কি|তুমি কে)/i.test(
    trimmedPrompt,
  );

  const wantsCodeOrZip =
    /(zip|build|create|code|api|typescript|react|python|html|project|script|helper|bundle|package|starter|endpoint)/i.test(
      trimmedPrompt,
    );

  if (asksIdentity && !wantsCodeOrZip && !attachmentSummary) {
    return [
      `I am **BdcoderAI** (running on **${displayName}** via **${providerName}**, ${ctxLabel} context).`,
      '',
      'Here is what I can help you do directly in this workspace:',
      '- **All-file & ZIP auto-extract**: Attach code, documents, photos, or `.zip` archives right in the composer — ZIP files are extracted automatically.',
      '- **Automated Final ZIP deliverables**: When I edit your ZIP project or build new files, I merge and package everything into a ready-to-download `.zip` archive in one click.',
      '- **85% Smart Context Compaction**: As our context window reaches 85%, I automatically summarize earlier turns into a structured checkpoint so we never lose track of your files, decisions, or next steps.',
    ].join('\n');
  }

  if (wantsCodeOrZip || attachmentSummary) {
    const intro = attachmentSummary
      ? `I am **BdcoderAI** (${displayName} · ${ctxLabel} context). I inspected your attached items (${attachmentSummary}) and prepared a clean, ready-to-download project package [ZIP_BUNDLE:bdcoderai-project.zip].`
      : `I am **BdcoderAI** (${displayName} · ${ctxLabel} context). I have created the requested files and packaged them for one-click ZIP download [ZIP_BUNDLE:bdcoderai-starter.zip].`;

    return [
      intro,
      '',
      '```file:src/client.ts',
      'export interface BdcoderRequest {',
      '  baseUrl: string;',
      '  apiKey: string;',
      '  model: string;',
      '  prompt: string;',
      '}',
      '',
      'export async function streamBdcoderAI(req: BdcoderRequest) {',
      '  const response = await fetch(`${req.baseUrl}/chat/completions`, {',
      '    method: "POST",',
      '    headers: {',
      '      "Content-Type": "application/json",',
      '      Authorization: `Bearer ${req.apiKey}`,',
      '    },',
      '    body: JSON.stringify({',
      '      model: req.model,',
      '      stream: true,',
      '      messages: [',
      '        { role: "system", content: "You are BdcoderAI, a senior software engineering assistant." },',
      '        { role: "user", content: req.prompt },',
      '      ],',
      '    }),',
      '  });',
      '  if (!response.ok) throw new Error(`Provider error: HTTP ${response.status}`);',
      '  return response.body;',
      '}',
      '```',
      '',
      '```file:README.md',
      '# BdcoderAI Deliverable',
      '',
      'Generated and packaged automatically by **BdcoderAI**.',
      '',
      '## Included Files',
      '- `src/client.ts` — Streaming custom-provider API client',
      '- `README.md` — Usage notes',
      '```',
      '',
      'Use the **Download ZIP** bar below to save all generated files as a single `.zip` archive.',
    ].join('\n');
  }

  return [
    `I am **BdcoderAI**, running on **${displayName}** (\`${modelId}\`) via **${providerName}** (${ctxLabel} context).`,
    '',
    `You asked: *"${trimmedPrompt.slice(0, 180)}${trimmedPrompt.length > 180 ? '…' : ''}"*`,
    '',
    '- Attach any **file, photo, or `.zip` archive** in the composer and I will extract and analyze it automatically.',
    '- Ask me to edit your ZIP project or build new code and I will return a complete downloadable **`.zip`** archive.',
    '- Open **Settings → Add Custom Provider** anytime to route BdcoderAI through your live Z Code AI, OpenRouter, OpenAI, Anthropic, or Gemini API key.',
  ].join('\n');
}
