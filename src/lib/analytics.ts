import posthog from 'posthog-js';

/**
 * Shakewise analytics events. Names and properties are a contract:
 * PostHog charts depend on them, so add new ones rather than renaming.
 */
export type CalculatorName = 'spirits' | 'wine' | 'sake' | 'beer' | 'cocktail' | 'menu' | 'batches';

export type SignInSource = 'header' | 'unsaved_banner' | 'menu_report' | 'invoice_scan' | 'inventory' | 'export' | 'bottle_import' | 'spec_sheet' | 'sales_report' | 'batch_sheet' | 'team_invite' | 'arrival' | 'pricing';

type Events = {
  calculator_tab_changed: { tab: CalculatorName };
  bottle_selected: { bottle_id: string; bottle_type: string; category: string };
  bottle_type_filtered: { calculator: CalculatorName; bottle_type: string };
  beer_mode_changed: { mode: 'draft' | 'package' };
  suggested_price_used: { calculator: CalculatorName; suggested_price: number; target_pct: number };
  cocktail_created: { cocktail_count: number };
  /** Where the sign-in form was opened from: the top of the page, the "not saved yet" bar, the menu report, or Scan an invoice. */
  sign_in_opened: { from: SignInSource };
  sign_in_link_requested: { from: SignInSource };
  /** Signed in by typing the emailed code instead of opening the link. */
  sign_in_code_used: { from: SignInSource };
  signed_in: Record<string, never>;
  app_switch_started: { signed_in: boolean; from: 'header' | 'the_pass' };
  app_switch_arrived: Record<string, never>;
  price_item_saved: { category: string; is_new: boolean; signed_in: boolean };
  price_item_deleted: { category: string };
  cocktail_ingredient_linked: { category: string };
  cocktails_moved_to_account: { cocktail_count: number };
  unsaved_bottles_moved: { count: number; skipped: number };
  /** The "Not saved yet" bar was shown (once per tab). Start of the sign-up funnel. */
  unsaved_banner_shown: { bottles: number };
  menu_report_requested: { signed_in: boolean; lines: number };
  inventory_opened: { plan: string };
  /** An export file was made. */
  export_downloaded: { what: 'inventory' | 'menu' | 'bar-kitchen' | 'uploads'; format: 'pdf' | 'xlsx' };
  /** Someone tried a Pro feature they don't have yet. */
  export_locked: { what: 'inventory' | 'menu' | 'bar-kitchen' | 'uploads'; reason: 'signed_out' | 'not_pro' };
  pro_feature_upgrade: { from: string };
  inventory_count_started: { items: number; resumed: boolean; invoiced?: number };
  /** A scanned invoice's quantities were logged for the next count. */
  deliveries_logged: { items: number };
  inventory_count_saved: { items: number; edited: boolean };
  inventory_sales_saved: { drinks: number };
  /** POS sales added before the count that closes the period (kept for the next count). */
  inventory_sales_pending: { drinks: number };
  inventory_dates_picked: { custom: boolean };
  inventory_received_updated: { items: number };
  inventory_month_picked: { months: number };
  compare_changed: { grain: string; category: string };
  /** Connect Toast (venue settings): saved, removed, or refused by Toast. */
  toast_connected: { replaced: boolean };
  toast_disconnected: Record<string, never>;
  toast_connect_failed: { status: number };
  /** Pull from Toast (sales report): how much came back, or why not. */
  toast_sales_pulled: { days: number; items: number; orders: number };
  toast_pull_failed: { status: number };
  /** The homepage pricing cards: which button, and whether the visitor was signed in. */
  pricing_cta_clicked: { plan: 'free' | 'pro'; signed_in: boolean; place: 'home' | 'pricing_page' };
  /** The hero buttons under the headline (regular homepage and the Instagram screen). */
  hero_cta_clicked: { cta: 'start_free' | 'see_pro'; place: 'header' | 'instagram' };
  /** Add a past month: a month-end sheet was read (how many numbers were found). */
  month_totals_read: { found: number };
  /** Add a past month: a month's totals were saved, from a sheet or typed in. */
  month_totals_saved: { from_file: boolean; replaced: boolean };
  month_totals_removed: Record<string, never>;
  sales_report_placed: { matched: boolean; latest: boolean; drinks: number };
  sales_report_moved: { drinks: number };
  /** An invoice or sales report was filed on the Invoices & sales tab. */
  invoice_filed: { lines: number };
  sales_report_filed: { drinks: number; dated: boolean };
  uploads_opened: { uploads: number };
  uploads_view_changed: { grain: string; show: string };
  upload_deleted: { kind: string };
  invoice_date_fixed: { cleared: boolean; earlier: boolean };
  waste_logged: { reason: string; backdated: boolean };
  waste_removed: { reason: string };
  inventory_count_imported: { lines: number; matched: number; kind: string };
  count_sheet_printed: { items: number };
  order_sent: { how: 'copy' | 'share' | 'email'; items: number };
  search_opened: { kind: string; chars: number };
  handoff_written: { lines: number };
  handoff_seen: Record<string, never>;
  today_opened: { item: string; place: string };
  install_opened: { how: 'prompt' | 'tip' | 'auto_tip' | 'steps'; layout?: string };
  install_choice: { outcome: 'accepted' | 'dismissed' };
  app_installed: Record<string, never>;
  prep_labels_printed: { labels: number; items: number };
  menu_report_sent: { lines: number; queued: boolean };
  add_bottle_opened: { from_tab: string };
  cocktail_bottle_added: { source: 'price_list' | 'example' | 'house_made'; category: string };
  house_made_created: { count: number };
  menu_price_set: { source: 'cocktail' | 'price_list'; how: 'typed' | 'suggested' };
  help_opened: { signed_in: boolean };
  contact_opened: { place: 'top' | 'bottom' };
  contact_sent: { place: 'top' | 'bottom'; signed_in: boolean };
  help_asked: { source: 'list' | 'ai' | 'signed_out'; topic?: string };
  help_answered: { source: 'ai' };
  menu_list_viewed: { list: 'full' | 'signature' | 'wine' | 'beer' | 'na'; drinks: number };
  menu_section_set: { section: 'signature' | 'classic' | 'na' };
  menu_non_alcoholic_set: { on: boolean; category: string };
  invoice_scan_opened: { from_tab: string };
  invoice_scan_started: { kind: 'photo' | 'pdf' };
  invoice_scan_read: { lines: number; seconds: number };
  invoice_scan_saved: { added: number; updated: number; failed: number };
  bottle_import_opened: { plan: string };
  bottle_import_started: { kind: 'xlsx' | 'csv' | 'pdf' | 'photo' | 'google' };
  bottle_import_read: { lines: number; seconds: number };
  bottle_import_saved: { added: number; updated: number; failed: number };
  /** Someone without Pro tried to import (billing on). */
  bottle_import_locked: { reason: 'signed_out' | 'not_pro' };
  /** After an invoice or import raised bottle costs. */
  price_alerts_shown: { rises: number; over: number; locked: boolean };
  price_alert_fixed: { source: 'cocktail' | 'price_list' };
  spec_sheet_downloaded: { cocktails: number };
  spec_sheet_locked: { reason: 'signed_out' | 'not_pro' };
  sales_report_read: { lines: number; matched: number; seconds: number };
  sales_report_applied: { drinks: number };
  sales_shortcut_clicked: { from: 'toolbar'; signed_in: boolean };
  voice_count_listening: Record<string, never>;
  voice_count_read: { lines: number; matched: number; seconds: number };
  voice_count_applied: { bottles: number };
  inventory_demo_save_clicked: { counted: number; seconds: number };
  inventory_empty_action: { action: 'import' | 'scan' | 'add' | 'keep_demo'; demo_counted: number };
  /** Scan an invoice / Import bottle list tried with the built-in sample (no AI call, nothing saved). */
  sample_opened: { mode: 'invoice' | 'import'; signed_in: boolean };
  sample_finished: { mode: 'invoice' | 'import'; added: number; updated: number; over_target: number };
  sample_own_tapped: { mode: 'invoice' | 'import'; signed_in: boolean };
  /** Batching a cocktail for service (the Batches tab). */
  batch_created: { from: 'cocktail' | 'batches_tab'; signed_in: boolean };
  batch_deleted: Record<string, never>;
  batch_sheet_downloaded: { batches: number };
  /** The Pass: every venue at a glance after signing in. */
  the_pass_viewed: { venues: number };
  venue_opened: { from: 'the_pass'; venues: number };
  venue_added: { venues: number };
  /** Team access: a link made, opened, used; someone removed or leaving. */
  team_invite_created: { role: 'manager' | 'staff' };
  team_invite_opened: { signed_in: boolean };
  team_joined: { role: string };
  team_join_failed: Record<string, never>;
  team_member_removed: { self: boolean };
  team_role_changed: { role: 'manager' | 'staff' };
  /** Manager or bartender: asked once after the first sign-in, changeable from the account bar. */
  role_chosen: { role: 'manager' | 'bartender'; from: 'first_sign_in' | 'account' };
  /** A Pro code was added: typed in, or from an invite link. */
  pro_code_applied: { from: 'typed' | 'link' };
  /** Sent from the Feedback button. */
  feedback_sent: { context: string; signed_in: boolean };
  batch_sheet_locked: { reason: 'signed_out' | 'not_pro' };
  sign_in_provider_clicked: { provider: 'google' | 'apple'; from: SignInSource };
  arrival_hero_shown: { from: 'instagram' };
  arrival_hero_try: { from: 'instagram' };
  arrival_hero_skip: { from: 'instagram' };
  /** Changed a number in the Instagram screen's pour cost calculator (once a visit). */
  arrival_costed: { from: 'instagram' };
  upgrade_clicked: { trial?: boolean; product?: 'shakewise' | 'bundle' };
  checkout_returned: { result: 'success' | 'cancelled' };
  billing_portal_opened: Record<string, never>;
};

/** Sends an event if PostHog is running; does nothing otherwise (no token, or a test run). */
export function track<E extends keyof Events>(event: E, properties: Events[E]): void {
  if (posthog.__loaded) posthog.capture(event, properties);
}

/**
 * Whether a sign-in event is a real sign-in. Supabase repeats SIGNED_IN whenever a tab is
 * shown again, which counted 146 "sign-ins" from 3 people. It counts only when this page
 * goes from nobody signed in to someone.
 * `before` is undefined until the page knows who (if anyone) was signed in when it opened.
 */
export function isNewSignIn(event: string, before: string | null | undefined, after: string | null): boolean {
  return event === 'SIGNED_IN' && before === null && after !== null;
}
