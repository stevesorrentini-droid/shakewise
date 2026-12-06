'use client';

import { useState } from 'react';
import type { Role } from '@/lib/role';

const CHOICES: { role: Role; title: string; body: string }[] = [
  {
    role: 'manager',
    title: 'I run a bar',
    body: 'Owner, manager or beverage director. Your venues on The Pass, each with a glance at where you left off.',
  },
  {
    role: 'bartender',
    title: "I'm a bartender",
    body: 'Just you. Straight to the calculator every time: cost drinks, build specs and batches. No venues to pick.',
  },
];

/** Asked once, right after the first sign-in. It can be changed any time at the top of the page. */
export default function RoleChooser({ onChoose }: { onChoose: (role: Role) => Promise<void> }) {
  const [busy, setBusy] = useState<Role | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <section className="flex flex-col gap-6" data-testid="role-chooser">
      <div>
        <span className="text-xs uppercase tracking-[0.3em] text-brass">Welcome</span>
        <h2 className="mt-1 font-serif text-4xl text-cream">How do you use Shakewise?</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">Pick one. You can switch any time from the top of the page.</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {CHOICES.map((c) => (
          <button
            key={c.role}
            type="button"
            disabled={busy !== null}
            onClick={async () => {
              setBusy(c.role);
              setError(null);
              try {
                await onChoose(c.role);
              } catch (e) {
                setError(e instanceof Error ? e.message : 'Could not save that. Try again.');
                setBusy(null);
              }
            }}
            className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-panel p-5 text-left transition-colors hover:border-brass disabled:opacity-60"
            data-testid={`role-${c.role}`}
          >
            <span className="font-serif text-2xl text-cream">{c.title}</span>
            <span className="text-sm text-muted">{c.body}</span>
            <span className="mt-auto pt-2 text-sm font-medium text-brass">{busy === c.role ? 'Saving…' : 'Continue →'}</span>
          </button>
        ))}
      </div>
      {error && (
        <p className="text-sm text-bad" role="alert" data-testid="role-error">
          {error}
        </p>
      )}
    </section>
  );
}
