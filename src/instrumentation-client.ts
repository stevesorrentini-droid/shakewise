import posthog from 'posthog-js';

/**
 * PostHog analytics: see who opens Shakewise and which tools they use.
 * Runs once in the browser before the page becomes interactive.
 *
 * Skipped when:
 *  - the project token isn't set (the app still works, it just doesn't track), or
 *  - a test robot is driving the browser (Playwright), so test runs don't count as visitors.
 */
const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
const isAutomatedTest = typeof navigator !== 'undefined' && navigator.webdriver;

if (token && !isAutomatedTest) {
  posthog.init(token, {
    // Events go through our own site (/ingest) so ad blockers don't drop them. See next.config.ts.
    api_host: '/ingest',
    ui_host: 'https://us.posthog.com',
    defaults: '2026-01-30',
    capture_exceptions: true,
    debug: process.env.NODE_ENV === 'development',
  });
} else if (!token && process.env.NODE_ENV === 'development') {
  console.error(
    new Error(
      'NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured',
    ),
  );
}
