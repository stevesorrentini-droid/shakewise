/**
 * What the homepage says about who uses Shakewise. Every line here must be true and checkable:
 * no rounded-up numbers, no invented people. Update the usage number (and its date) by hand from
 * PostHog; add a quote only once its author has agreed, word for word.
 */

/** A real, dated usage number from analytics (PostHog, www.shakewise.app, last 30 days). */
export const USAGE = {
  visitors: 386,
  days: 30,
  /** When the number was read. Shown next to it. */
  asOf: 'December 30, 2026',
};

/** Venues that said yes to being named as Shakewise users. */
export const NAMED_VENUES: string[] = ['Legacy Hotel at IMG Academy'];

export interface Quote {
  /** The words, as the person wrote or approved them. */
  text: string;
  /** First name, or full name if they're happy with it. */
  name: string;
  /** Role and venue, e.g. "Bar manager, Legacy Hotel at IMG Academy". */
  role: string;
}

/**
 * Customer quotes for the homepage strip. Empty on purpose: the strip stays hidden until real
 * quotes are added here (ask for one line each with a name, role or venue, and a specific result).
 */
export const QUOTES: Quote[] = [];

/** The founder, as named in the Terms and Privacy pages. */
export const FOUNDER = {
  name: 'Steven Sorrentini',
  /** One line on why Shakewise exists, in his words. */
  why: "I'm a bartender. I built Shakewise because I was costing pours and batch cocktails by hand in spreadsheets, and every invoice change made them wrong.",
  /** A photo in /public (e.g. '/steven.jpg'). Empty: initials are shown until a real photo is added. */
  photo: '',
  /** Public profiles. Only links he has confirmed are added here. */
  links: [] as { label: string; href: string }[],
  email: 'stevesorrentini@gmail.com',
};
