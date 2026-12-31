import type { SupabaseClient } from '@supabase/supabase-js';
import { VENUE_HEADER } from './venues';

/** A venue's Toast connection as its team sees it (supabase/033). The secret never leaves the server. */
export interface ToastConnection {
  apiHost: string;
  clientId: string;
  restaurantGuid: string;
  restaurantName: string;
  connectedAt: string;
  lastPullAt: string | null;
  lastError: string;
}

/** The venue's connection, or null. Null too if the table isn't there yet (nothing to show). */
export async function loadToastConnection(db: SupabaseClient, venueId: string): Promise<ToastConnection | null> {
  const { data, error } = await db
    .from('toast_connections')
    .select('api_host, client_id, restaurant_guid, restaurant_name, created_at, last_pull_at, last_error')
    .eq('venue_id', venueId)
    .limit(1);
  if (error) return null;
  const r = data?.[0] as
    | { api_host: string; client_id: string; restaurant_guid: string; restaurant_name: string; created_at: string; last_pull_at: string | null; last_error: string }
    | undefined;
  if (!r) return null;
  return {
    apiHost: r.api_host,
    clientId: r.client_id,
    restaurantGuid: r.restaurant_guid,
    restaurantName: r.restaurant_name,
    connectedAt: r.created_at,
    lastPullAt: r.last_pull_at,
    lastError: r.last_error,
  };
}

/** How the connection is named on screen: the location's name from Toast, else its GUID's start. */
export function toastLocationLabel(c: Pick<ToastConnection, 'restaurantName' | 'restaurantGuid'>): string {
  return c.restaurantName || `location ${c.restaurantGuid.slice(0, 8)}`;
}

/** Headers for a Toast request about a given venue (not necessarily the one open). */
export function toastHeaders(token: string, venueId: string): Record<string, string> {
  return { Authorization: `Bearer ${token}`, [VENUE_HEADER]: venueId, 'Content-Type': 'application/json' };
}
