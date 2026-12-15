'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { track } from '@/lib/analytics';
import { amountLabel, cleanVoiceRead, voiceTotals, type VoiceItem, type VoiceLine, type VoiceTotal } from '@/lib/voice-count';
import { useAuth } from './AuthProvider';
import { venueHeaders } from '@/lib/venues';
import PourLoader from './PourLoader';

/** The browser's speech-to-text, where it has one (Safari and Chrome; not Firefox). */
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}
type RecognitionClass = new () => Recognition;

function speechRecognition(): RecognitionClass | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noSubscription = () => () => {};

type Step = { kind: 'idle'; error?: string; filled?: number } | { kind: 'reading' } | { kind: 'review'; lines: VoiceLine[] };

const field = 'rounded-md border border-line bg-raised px-2 py-1.5 text-sm text-cream focus:border-brass focus:outline-none';

/**
 * Count by voice: tap the mic, walk the bar and say each bottle and how much ("Tito's, three and a
 * half"). The words show as they're heard and can be fixed by hand; the keyboard's own dictation works
 * in the box too. Then the AI matches each bottle to the price list, and nothing goes onto the count
 * until it's checked.
 */
export default function VoiceCount({
  items,
  onApply,
  readLocally,
}: {
  items: VoiceItem[];
  onApply: (totals: VoiceTotal[]) => void;
  /** The demo reads the count right here instead of asking the server (no account, no AI). */
  readLocally?: (transcript: string) => VoiceLine[];
}) {
  const { session } = useAuth();
  const [transcript, setTranscript] = useState('');
  const [interim, setInterim] = useState('');
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState('');
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  // Known only in the browser, so the server's page never differs from the first paint.
  const canListen = useSyncExternalStore(noSubscription, () => speechRecognition() !== null, () => false);
  const recognition = useRef<Recognition | null>(null);
  const wantListening = useRef(false);
  const byId = new Map(items.map((i) => [i.id, i]));

  useEffect(() => {
    return () => {
      wantListening.current = false;
      recognition.current?.stop();
    };
  }, []);

  function start() {
    const SR = speechRecognition();
    if (!SR) return;
    setMicError('');
    const r = new SR();
    r.continuous = true;
    r.interimResults = true;
    r.lang = navigator.language || 'en-US';
    r.onresult = (e) => {
      let finalText = '';
      let pending = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += res[0].transcript;
        else pending += res[0].transcript;
      }
      if (finalText) setTranscript((t) => `${t}${t && !/\s$/.test(t) ? ' ' : ''}${finalText.trim()}.`);
      setInterim(pending);
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        wantListening.current = false;
        setMicError(
          'The microphone is blocked for this site. Allow it in your browser settings, or tap the mic on your keyboard and talk into the box.',
        );
      } else if (e.error === 'no-speech') {
        // Silence: keep going (onend restarts it).
      } else {
        setMicError("Listening stopped. Tap Start again, or use your keyboard's mic in the box.");
      }
    };
    r.onend = () => {
      setInterim('');
      // Phones stop listening after a pause; carry on until the bartender taps Stop.
      if (wantListening.current) {
        try {
          r.start();
          return;
        } catch {
          // Fall through to stopped.
        }
      }
      setListening(false);
    };
    recognition.current = r;
    wantListening.current = true;
    try {
      r.start();
      setListening(true);
      track('voice_count_listening', {});
    } catch {
      setMicError("Couldn't start listening. Use your keyboard's mic in the box instead.");
    }
  }

  function stop() {
    wantListening.current = false;
    recognition.current?.stop();
    setListening(false);
  }

  async function read() {
    stop();
    const text = `${transcript} ${interim}`.trim();
    if (!text) {
      setStep({ kind: 'idle', error: 'Say or type the count first.' });
      return;
    }
    if (readLocally) {
      const lines = readLocally(text);
      if (lines.length === 0) {
        setStep({ kind: 'idle', error: "No bottles heard. Say a bottle's name and how much, like “Tito's, three and a half”." });
      } else {
        setStep({ kind: 'review', lines });
        track('voice_count_read', { lines: lines.length, matched: lines.length, seconds: 0 });
      }
      return;
    }
    setStep({ kind: 'reading' });
    const started = Date.now();
    try {
      const res = await fetch('/api/inventory/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}`, ...venueHeaders() },
        body: JSON.stringify({ transcript: text }),
      });
      const body = (await res.json().catch(() => ({}))) as { lines?: unknown; error?: string };
      if (!res.ok) throw new Error(body.error ?? "Couldn't read that count. Try again.");
      const lines = cleanVoiceRead({ lines: (body.lines as unknown[] | undefined)?.map(fromServer) }, items);
      if (lines.length === 0) throw new Error("No bottles heard. Say each bottle's name and how much, like “Tito's, three and a half”.");
      setStep({ kind: 'review', lines });
      track('voice_count_read', { lines: lines.length, matched: lines.filter((l) => l.itemId).length, seconds: Math.round((Date.now() - started) / 1000) });
    } catch (e) {
      const offline = e instanceof TypeError;
      setStep({ kind: 'idle', error: offline ? 'No connection, so the count wasn’t read. Try again.' : e instanceof Error ? e.message : 'Try again.' });
    }
  }

  function apply() {
    if (step.kind !== 'review') return;
    const totals = voiceTotals(step.lines, items);
    onApply(totals);
    track('voice_count_applied', { bottles: totals.length });
    setTranscript('');
    setStep({ kind: 'idle', filled: totals.length });
  }

  if (step.kind === 'review') {
    const totals = voiceTotals(step.lines, items);
    const unmatched = step.lines.filter((l) => !l.itemId).length;
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-brass/60 bg-panel p-4" data-testid="voice-review">
        <p className="text-sm text-cream" data-testid="voice-review-summary">
          Heard {step.lines.length} bottle{step.lines.length === 1 ? '' : 's'}
          {unmatched > 0 ? `, ${unmatched} not matched to your list` : ''}. Check each one; anything left as “Not on my list” is skipped.
        </p>
        <ul className="flex flex-col gap-2">
          {step.lines.map((l, i) => {
            const item = l.itemId ? byId.get(l.itemId) : undefined;
            return (
              <li key={l.id} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center" data-testid="voice-review-line">
                <div className="min-w-0">
                  <p className="text-sm text-cream" data-testid="voice-review-heard">
                    “{l.heard}”
                  </p>
                  <p className="text-xs text-muted" data-testid="voice-review-amount">
                    {amountLabel(item ?? { format: 'bottle', unitsPerCase: null }, l.full, l.partial)}
                  </p>
                  {l.note && <p className="text-xs text-warn">Check: {l.note}</p>}
                </div>
                <select
                  className={field + ' w-full min-w-0'}
                  value={l.itemId ?? ''}
                  onChange={(e) =>
                    setStep({ kind: 'review', lines: step.lines.map((x) => (x.id === l.id ? { ...x, itemId: e.target.value || null } : x)) })
                  }
                  aria-label={`Heard ${i + 1} is`}
                  data-testid="voice-review-match"
                >
                  <option value="">Not on my list</option>
                  {items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
              </li>
            );
          })}
        </ul>
        {totals.length > 0 && (
          <p className="text-xs text-muted" data-testid="voice-review-totals">
            {totals
              .map((t) => {
                const it = byId.get(t.itemId) as VoiceItem;
                return `${it.name}: ${amountLabel(it, t.full, t.partial)}${t.times > 1 ? ` (said ${t.times} times, added up)` : ''}`;
              })
              .join(' · ')}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={apply}
            disabled={totals.length === 0}
            className="rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink disabled:opacity-60"
            data-testid="voice-review-apply"
          >
            Fill in {totals.length} bottle{totals.length === 1 ? '' : 's'}
          </button>
          <button type="button" onClick={() => setStep({ kind: 'idle' })} className="-my-1 py-1 text-sm text-muted hover:text-cream">
            Back
          </button>
          <p className="text-xs text-muted">This replaces the count for these bottles. Fix any on the sheet below.</p>
        </div>
      </div>
    );
  }

  const reading = step.kind === 'reading';
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-brass/60 bg-panel p-4" data-testid="voice-count">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-cream">Count by voice</p>
        <p className="text-xs text-muted">Say each bottle and how much. Words show as you talk.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {canListen && (
          <button
            type="button"
            onClick={listening ? stop : start}
            disabled={reading}
            className={
              listening
                ? 'flex items-center gap-2 rounded-full bg-bad px-5 py-2.5 text-sm font-medium text-cream'
                : 'flex items-center gap-2 rounded-full bg-brass px-5 py-2.5 text-sm font-medium text-ink disabled:opacity-60'
            }
            aria-pressed={listening}
            data-testid="voice-mic"
          >
            <span aria-hidden className={'inline-block h-2.5 w-2.5 rounded-full ' + (listening ? 'animate-pulse bg-cream' : 'bg-ink')} />
            {listening ? 'Listening… tap to stop' : transcript ? 'Keep counting' : 'Start counting'}
          </button>
        )}
        {(transcript || interim) && !listening && (
          <button type="button" onClick={() => setTranscript('')} className="-my-1 py-1 text-sm text-muted hover:text-cream" data-testid="voice-clear">
            Clear
          </button>
        )}
      </div>
      <textarea
        className={field + ' min-h-24 w-full'}
        value={transcript + (interim ? `${transcript ? ' ' : ''}${interim}` : '')}
        onChange={(e) => {
          setInterim('');
          setTranscript(e.target.value);
        }}
        readOnly={listening}
        placeholder="Tito's, three and a half. Campari two. Buffalo Trace one, point four. Modelo keg, point six."
        aria-label="What you counted"
        data-testid="voice-transcript"
      />
      {!canListen && (
        <p className="text-xs text-muted" data-testid="voice-no-mic">
          This browser can&apos;t listen here: tap the mic on your keyboard and talk into the box, or type it.
        </p>
      )}
      {micError && (
        <p className="text-sm text-bad" data-testid="voice-mic-error" role="alert">
          {micError}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void read()}
          disabled={reading || (!transcript.trim() && !interim.trim())}
          className="rounded-md border border-brass px-4 py-2 text-sm font-medium text-brass hover:bg-brass/10 disabled:opacity-50"
          data-testid="voice-read"
        >
          {reading ? 'Matching to your bottles…' : 'Fill in my count'}
        </button>
        {reading && <PourLoader size="sm" label="Matching what you said to your bottles…" testId="voice-reading" />}
        {step.kind === 'idle' && step.filled !== undefined && (
          <p className="text-sm text-good" role="status" data-testid="voice-filled">
            Filled in {step.filled} bottle{step.filled === 1 ? '' : 's'}. Check them below, then save.
          </p>
        )}
        {step.kind === 'idle' && step.error && (
          <p className="text-sm text-bad" role="alert" data-testid="voice-error">
            {step.error}
          </p>
        )}
      </div>
    </div>
  );
}

/** The server sends checked lines ({heard, itemId, full, partial, note}); put them back in the AI's shape to check again. */
function fromServer(l: unknown) {
  const x = (l ?? {}) as Record<string, unknown>;
  return { heard: x.heard, match: x.itemId ?? '', full: x.full, open: x.partial, note: x.note };
}
