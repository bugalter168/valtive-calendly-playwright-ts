/**
 * Central, non-secret configuration. Anything that varies by environment or
 * contains credentials belongs in process.env (see .env.example), not here.
 */

export const BASE_URL = process.env.BASE_URL ?? 'https://valtive.io';

// /contact-valtive/ is the canonical contact page (<link rel="canonical"> points
// here; the nav "Contact Us" link and the homepage "Request a free consultation"
// CTA both resolve to it). /contact-test-squad/ renders byte-identical content
// but is not canonical, so we standardize on this URL.
export const CONTACT_PAGE_PATH = '/contact-valtive/';
export const CONTACT_PAGE_URL = `${BASE_URL}${CONTACT_PAGE_PATH}`;

// Calendly is a genuine separate-domain inline embed (calendly.com), loaded via
// Calendly's own widget.js, not a bare iframe. Confirmed by inspecting the live
// page during recon.
export const CALENDLY_IFRAME_SELECTOR = 'iframe[src*="calendly.com"]';

export const CALENDLY_EVENT_NAME = '30 Minute Meeting';
export const CALENDLY_EVENT_DURATION_MINUTES = 30;

/*
 * valtive.io has a responsive breakpoint between 1280px (Playwright's
 * "Desktop Chrome" default) and 1440px that hides the contact form entirely,
 * and — confirmed separately — makes the Calendly day grid *click* unreliably
 * even though it still renders in the accessibility tree. 1440x900 is the
 * width verified throughout recon to behave correctly end-to-end.
 *
 * Single source of truth: playwright.config.ts uses this for every browser
 * project; any standalone script that opens its own page with
 * chromium.launch()/browser.newPage() (scripts/enumerate-slots.ts,
 * scripts/cleanup-bookings.ts, the booking suite's slot-allocation setup)
 * must pass this too, since those bypass the Playwright config entirely.
 */
export const DESKTOP_VIEWPORT = { width: 1440, height: 900 };

/*
 * Calendly renders slot times in the BROWSER's timezone and requests
 * availability for it (the /calendar/range XHR carries a `timezone` param,
 * observed as Europe/Helsinki during the local dry run). Left implicit, it
 * inherits the host machine's zone — so a local run and a CI run (usually UTC)
 * would see different slot labels and a shifted availability window, and
 * enumeration vs. booking could disagree. Pin it so they always agree.
 *
 * Defaults to UTC (reproducible, no DST); override with BOOKING_TIMEZONE for a
 * business zone, e.g. "Europe/Tallinn". Note this changes the slot LABELS you
 * see, not which absolute slots exist.
 *
 * Single source of truth, exactly like DESKTOP_VIEWPORT: applied in
 * playwright.config.ts's `use` AND in newDesktopPage(), because standalone
 * pages created via chromium.launch()/browser.newPage() bypass config `use`.
 */
export const TIMEZONE_ID = process.env.BOOKING_TIMEZONE ?? 'UTC';
