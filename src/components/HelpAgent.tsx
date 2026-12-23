'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { track } from '@/lib/analytics';
import { AGENT_NAME, faqById, matchFaq, MAX_QUESTION, STARTER_QUESTIONS, type HelpMessage } from '@/lib/help';
import { useAuth } from './AuthProvider';

interface Shown extends HelpMessage {
  /** Answered from the list (no AI), so it can offer to ask the AI instead. */
  fromList?: boolean;
  /** The question it answered, for "ask another way". */
  question?: string;
  error?: boolean;
}

const TAB_PLACES: Record<string, string> = {
  'tab-spirits': 'Spirits',
  'tab-wine': 'Wine',
  'tab-sake': 'Sake',
  'tab-beer': 'Beer',
  'tab-cocktails': 'Cocktails',
  'tab-batches': 'Batches',
  'tab-menu': 'Menu check-up',
};

/** Where the person is, so an answer can start from there: Inventory, or the open costing tab. */
function currentPlace(): string | null {
  if (document.querySelector('[data-testid="view-inventory"][aria-pressed="true"]')) return 'Inventory';
  const tab = document.querySelector('[data-testid^="tab-"][aria-selected="true"]')?.getAttribute('data-testid');
  return (tab && TAB_PLACES[tab]) || null;
}

/**
 * Barback, the help assistant in the corner. Common questions are answered on the spot from a
 * list (no AI, nothing sent). Anything else is sent, signed in, to a small model for a short answer.
 */
export default function HelpAgent() {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Shown[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) box.current?.focus();
  }, [open]);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [messages, busy]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  async function askAi(question: string, before: Shown[]) {
    setBusy(true);
    try {
      const res = await fetch('/api/help', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
        body: JSON.stringify({
          question,
          history: before.filter((m) => !m.error).map(({ role, text: t }) => ({ role, text: t })),
          place: currentPlace(),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { answer?: string; error?: string };
      if (!res.ok || !body.answer) throw new Error(body.error ?? `${AGENT_NAME} couldn't answer just now. Try again in a minute.`);
      track('help_answered', { source: 'ai' });
      setMessages((m) => [...m, { role: 'assistant', text: body.answer as string }]);
    } catch (err) {
      setMessages((m) => [...m, { role: 'assistant', text: err instanceof Error ? err.message : 'Try again in a minute.', error: true }]);
    } finally {
      setBusy(false);
    }
  }

  function ask(raw: string, opts: { aiOnly?: boolean } = {}) {
    const question = raw.trim().slice(0, MAX_QUESTION);
    if (!question || busy) return;
    const before = messages;
    const withQuestion: Shown[] = [...before, { role: 'user', text: question }];
    setMessages(withQuestion);
    setText('');
    const faq = opts.aiOnly ? null : matchFaq(question);
    if (faq) {
      track('help_asked', { source: 'list', topic: faq.id });
      setMessages([...withQuestion, { role: 'assistant', text: faq.a, fromList: true, question }]);
      return;
    }
    track('help_asked', { source: session ? 'ai' : 'signed_out' });
    if (!session) {
      setMessages([
        ...withQuestion,
        {
          role: 'assistant',
          text: `I can answer the common questions below without an account. Sign in at the top of the page and I can answer anything about Shakewise.`,
        },
      ]);
      return;
    }
    void askAi(question, before);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    ask(text);
  }

  const starters = STARTER_QUESTIONS.map(faqById).filter((f): f is NonNullable<typeof f> => f !== null);
  const asked = new Set(messages.filter((m) => m.role === 'user').map((m) => m.text));

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            track('help_opened', { signed_in: Boolean(session) });
          }}
          className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full border border-brass/60 bg-panel px-4 py-2.5 text-sm text-cream shadow-lg shadow-black/40 hover:border-brass"
          aria-label={`Ask ${AGENT_NAME}, the Shakewise helper`}
          data-testid="help-open"
        >
          <span aria-hidden className="flex h-5 w-5 items-center justify-center rounded-full bg-brass text-[11px] font-semibold text-ink">
            ?
          </span>
          Ask {AGENT_NAME}
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label={`${AGENT_NAME}, Shakewise help`}
          className="fixed inset-x-2 bottom-2 z-40 flex max-h-[80vh] flex-col rounded-2xl border border-line bg-ink shadow-2xl shadow-black/60 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-[380px]"
          data-testid="help-panel"
        >
          <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
            <div>
              <p className="font-serif text-xl text-cream">{AGENT_NAME}</p>
              <p className="text-xs text-muted">Quick answers about using Shakewise</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md px-2 py-1 text-muted hover:text-cream"
              aria-label={`Close ${AGENT_NAME}`}
              data-testid="help-close"
            >
              ✕
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3 text-sm" data-testid="help-messages">
            <p className="rounded-xl bg-panel px-3 py-2 text-cream">
              Hi, I&apos;m {AGENT_NAME}. Ask me how to do anything in Shakewise, or pick a question.
            </p>
            {messages.map((m, i) => (
              <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex flex-col items-start gap-1'}>
                <p
                  className={
                    'max-w-[85%] whitespace-pre-line rounded-xl px-3 py-2 ' +
                    (m.role === 'user' ? 'bg-brass/20 text-cream' : m.error ? 'bg-panel text-warn' : 'bg-panel text-cream')
                  }
                  data-testid={m.role === 'user' ? 'help-question' : 'help-answer'}
                >
                  {m.text}
                </p>
                {m.fromList && session && i === messages.length - 1 && !busy && (
                  <button
                    type="button"
                    onClick={() => ask(m.question ?? '', { aiOnly: true })}
                    className="text-xs text-muted underline hover:text-cream"
                    data-testid="help-ask-ai"
                  >
                    Not what you meant? Ask {AGENT_NAME}
                  </button>
                )}
              </div>
            ))}
            {busy && (
              <p className="w-fit rounded-xl bg-panel px-3 py-2 text-muted" data-testid="help-thinking" aria-live="polite">
                {AGENT_NAME} is thinking…
              </p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              {starters
                .filter((f) => !asked.has(f.q))
                .map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => ask(f.q)}
                    className="rounded-full border border-line px-3 py-1 text-xs text-muted hover:border-brass hover:text-cream"
                    data-testid="help-suggestion"
                  >
                    {f.q}
                  </button>
                ))}
            </div>
            <div ref={end} />
          </div>

          <form onSubmit={submit} className="flex gap-2 border-t border-line px-3 py-3">
            <input
              ref={box}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={MAX_QUESTION}
              placeholder="Ask a question…"
              className="min-w-0 flex-1 rounded-md border border-line bg-raised px-3 py-2 text-sm text-cream placeholder:text-muted/60 focus:border-brass focus:outline-none"
              aria-label={`Ask ${AGENT_NAME} a question`}
              data-testid="help-input"
            />
            <button
              type="submit"
              disabled={busy || !text.trim()}
              className="rounded-md bg-brass px-3 py-2 text-sm font-medium text-ink disabled:opacity-40"
              data-testid="help-send"
            >
              Ask
            </button>
          </form>
          <p className="px-4 pb-3 text-[11px] text-muted/70">{AGENT_NAME} can&apos;t see your account and can get things wrong. Still stuck? Send Feedback at the bottom of the page.</p>
        </div>
      )}
    </>
  );
}
