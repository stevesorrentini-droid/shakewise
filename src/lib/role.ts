/**
 * How someone uses Shakewise, asked once after their first sign-in:
 * - manager: runs a bar (or several): The Pass, venues, everything.
 * - bartender: just them: straight to the calculator, no venues to pick.
 * Kept on the account (Supabase user metadata), so it follows them to every device.
 */
import type { Session, SupabaseClient } from '@supabase/supabase-js';

export type Role = 'manager' | 'bartender';

export function isRole(value: unknown): value is Role {
  return value === 'manager' || value === 'bartender';
}

/** The role saved on the account, or null if it hasn't been chosen yet. */
export function roleOf(session: Session | null): Role | null {
  const value = (session?.user.user_metadata as { role?: unknown } | undefined)?.role;
  return isRole(value) ? value : null;
}

export async function saveRole(db: SupabaseClient, role: Role): Promise<void> {
  const { error } = await db.auth.updateUser({ data: { role } });
  if (error) throw new Error('Could not save that. Check your connection and try again.');
}

// A choice saved in this tab shows at once, before the account's update event arrives.
let chosen: { userId: string; role: Role } | null = null;
const listeners = new Set<() => void>();

export function chosenRole(userId: string | null): Role | null {
  return userId && chosen?.userId === userId ? chosen.role : null;
}

export function setChosenRole(userId: string, role: Role | null): void {
  chosen = role ? { userId, role } : null;
  listeners.forEach((l) => l());
}

export function subscribeChosenRole(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** For tests: forget the choice made in this process. */
export function resetChosenRole(): void {
  chosen = null;
}
