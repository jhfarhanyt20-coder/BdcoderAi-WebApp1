import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface MarkdownRendererProps {
  content: string;
}

function isSafeHref(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\(([^)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="rounded bg-slate-800/90 border border-slate-700/60 px-1.5 py-0.5 text-[0.85em] font-mono text-blue-200"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-semibold text-slate-50">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`${keyPrefix}-i-${idx++}`} className="italic text-slate-300">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch && isSafeHref(linkMatch[2])) {
        nodes.push(
          <a
            key={`${keyPrefix}-a-${idx++}`}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-400 underline underline-offset-2 hover:text-blue-300"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function CodeBlock({ headerLabel, code }: { headerLabel: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-slate-800 bg-[#070A10] text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800/90 bg-[#0D121C] px-3.5 py-2 text-xs text-slate-400">
        <span className="font-mono text-slate-300 truncate">{headerLabel || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy code block"
          className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[13px] leading-relaxed font-mono">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownRenderer({ content }: MarkdownRendererProps) {
  // Strip hidden ZIP bundle tag from rendered prose cleanly
  const displayContent = content.replace(/\s*\[ZIP_BUNDLE:[^\]]+\]/gi, '');
  const segments = displayContent.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-2.5 text-[15px] leading-relaxed text-slate-200 break-words">
      {segments.map((segment, segIdx) => {
        if (segment.startsWith('```') && segment.endsWith('```')) {
          const inner = segment.slice(3, -3);
          const firstNewline = inner.indexOf('\n');
          const rawHeader = firstNewline === -1 ? '' : inner.slice(0, firstNewline).trim();
          const headerLabel = rawHeader.replace(/^(?:file:|path:)/i, '');
          const code = firstNewline === -1 ? inner : inner.slice(firstNewline + 1).replace(/\n$/, '');
          return <CodeBlock key={`code-${segIdx}`} headerLabel={headerLabel} code={code} />;
        }

        const blocks = segment.split(/\n{2,}/).filter((b) => b.trim().length > 0);
        return blocks.map((block, blockIdx) => {
          const lines = block.split('\n');
          const isUnorderedList = lines.every((l) => /^\s*[-*]\s+/.test(l));
          const isOrderedList = lines.every((l) => /^\s*\d+\.\s+/.test(l));

          if (isUnorderedList) {
            return (
              <ul key={`ul-${segIdx}-${blockIdx}`} className="list-disc space-y-1 pl-5">
                {lines.map((line, lineIdx) => (
                  <li key={`li-${lineIdx}`}>
                    {renderInline(line.replace(/^\s*[-*]\s+/, ''), `ul-${segIdx}-${blockIdx}-${lineIdx}`)}
                  </li>
                ))}
              </ul>
            );
          }

          if (isOrderedList) {
            return (
              <ol key={`ol-${segIdx}-${blockIdx}`} className="list-decimal space-y-1 pl-5">
                {lines.map((line, lineIdx) => (
                  <li key={`oli-${lineIdx}`}>
                    {renderInline(line.replace(/^\s*\d+\.\s+/, ''), `ol-${segIdx}-${blockIdx}-${lineIdx}`)}
                  </li>
                ))}
              </ol>
            );
          }

          const headingMatch = /^(#{1,3})\s+(.+)$/.exec(block.trim());
          if (headingMatch) {
            const level = headingMatch[1].length;
            const headingText = renderInline(headingMatch[2], `h-${segIdx}-${blockIdx}`);
            if (level === 1) {
              return (
                <h2 key={`h-${segIdx}-${blockIdx}`} className="text-lg font-semibold text-slate-50 pt-1">
                  {headingText}
                </h2>
              );
            }
            return (
              <h3 key={`h-${segIdx}-${blockIdx}`} className="text-base font-semibold text-slate-100 pt-1">
                {headingText}
              </h3>
            );
          }

          return (
            <p key={`p-${segIdx}-${blockIdx}`} className="whitespace-pre-wrap">
              {renderInline(block, `p-${segIdx}-${blockIdx}`)}
            </p>
          );
        });
      })}
    </div>
  );
}
