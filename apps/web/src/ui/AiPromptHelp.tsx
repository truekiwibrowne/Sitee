import { useState } from 'react';
import { AI_PROMPT_SHARES_PERSONAL, aiPrompt, type AiPromptFor } from '@site-streak/shared';

// Beside each Excel template: a prompt to paste into your own AI chat with your own files and
// our template, so the AI fills the template in. Site Streak sends nothing to any AI; the
// person does, with their own account (packages/shared/src/aiPrompts.ts).

export function AiPromptHelp({ kind, currency }: { kind: AiPromptFor; currency?: string }) {
  const [copied, setCopied] = useState(false);
  const [showText, setShowText] = useState(false);
  const text = aiPrompt(kind, { currency });

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Some browsers won't let a page copy: show it to select by hand.
      setShowText(true);
    }
  }

  return (
    <details className="rounded-btn border-2 border-card-line bg-cream px-3 py-2 text-sm">
      <summary className="min-h-11 cursor-pointer content-center font-black">Your own templates? Let AI fill this in</summary>
      <ol className="mt-1 flex list-decimal flex-col gap-1 pl-5 text-muted">
        <li>Download the Excel template.</li>
        <li>Open your AI chat (ChatGPT, Claude, Copilot, Gemini…). Attach your own files and the template, and paste the prompt.</li>
        <li>Check the file it gives back, then upload it here. Nothing goes in if anything doesn’t fit; you’ll see what to fix.</li>
      </ol>
      {AI_PROMPT_SHARES_PERSONAL[kind] && (
        <p className="mt-2 font-bold text-coral-shadow">This sends names and email addresses to the AI company. Check your company allows that first.</p>
      )}
      <div className="mt-2 flex flex-wrap gap-x-4">
        <button type="button" onClick={() => void copy()} className="min-h-11 font-black underline">
          {copied ? 'Copied' : 'Copy the AI prompt'}
        </button>
        <button type="button" onClick={() => setShowText((s) => !s)} className="min-h-11 font-bold text-muted underline">
          {showText ? 'Hide the prompt' : 'Show the prompt'}
        </button>
      </div>
      {showText && (
        <textarea
          readOnly
          value={text}
          rows={12}
          onFocus={(e) => e.currentTarget.select()}
          aria-label="The AI prompt"
          className="mt-2 w-full rounded-btn border-2 border-card-line bg-white p-2 font-mono text-xs"
        />
      )}
    </details>
  );
}
