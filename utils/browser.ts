import type { Browser, FrameLocator, Locator, Page } from '@playwright/test';
import {
  CALENDLY_IFRAME_SELECTOR,
  CONTACT_PAGE_URL,
  DESKTOP_VIEWPORT,
  TIMEZONE_ID,
  AVAILABILITY_WAIT_MS,
  MONTH_CHANGE_WAIT_MS,
  CALENDAR_READY_TIMEOUT_MS,
} from '../data/config.ts';
import { timed } from './timing.ts';

// Calendly renders the calendar grid FIRST (every day disabled,
// "No times available"), then fetches which days/times are actually bookable
// via this XHR and enables them. Reading day buttons before it lands sees a
// false-empty calendar — the bug that produced "0 slots" on the first live
// run. So every navigation waits for this response, not just for the grid.
const AVAILABILITY_URL_PART = '/calendar/range';

function waitForAvailabilityResponse(page: Page, timeout = AVAILABILITY_WAIT_MS): Promise<unknown> {
  // .catch keeps a genuinely-missing response from hanging the whole timeout in
  // the (unexpected) case it never fires; the grid wait that follows still guards.
  return page
    .waitForResponse((response) => response.url().includes(AVAILABILITY_URL_PART) && response.ok(), { timeout })
    .catch(() => null);
}

/**
 * Opens a page at the verified desktop viewport. Use this everywhere a page
 * is created off the raw `browser` fixture (or a standalone `chromium.launch`)
 * — those bypass playwright.config.ts's `use.viewport` entirely, and at
 * Playwright's 1280px default the contact form is hidden and the Calendly
 * day-grid clicks unreliably (see data/config.ts). The config viewport only
 * covers the `page`/`context` fixtures Playwright builds for you.
 */
export async function newDesktopPage(browser: Browser): Promise<Page> {
  return browser.newPage({ viewport: DESKTOP_VIEWPORT, timezoneId: TIMEZONE_ID });
}

/**
 * Resolves the Calendly iframe and waits for its calendar to render. Single
 * definition shared by the fixtures and the standalone enumeration path, so
 * the iframe selector and the "calendar is ready" sync condition live in one
 * place.
 */
export function getCalendlyFrame(page: Page): FrameLocator {
  return page.frameLocator(CALENDLY_IFRAME_SELECTOR);
}

const ERROR_RECOVERY_POLL_INTERVAL_MS = 500;

/**
 * Waits for `target` to become visible, recovering from Calendly's own
 * transient failure dialog along the way ("Oops, something went wrong. /
 * Server error. Please check your connection." with a "Try Again" button) —
 * observed live at the initial calendar load, and confirmed to also occur at
 * a second, different point in the flow (after clicking "Next HH:MM", waiting
 * for the "Enter Details" form — a CI run hung there for the full test
 * timeout with no recovery, because only the calendar-load wait had this
 * handling). Shared here rather than duplicated per call site, since it's
 * evidently not a one-spot problem.
 *
 * Polls (checks real DOM state, sleeps briefly, checks again) rather than a
 * single long wait — deliberately not the banned `page.waitForTimeout()`
 * pattern of waiting blindly with no condition; every iteration inspects
 * actual state and clicks "Try Again" the moment it appears, rather than
 * waiting out a fixed duration and hoping.
 */
async function waitForReadyOrRecoverFromError(
  frame: FrameLocator,
  target: Locator,
  timeoutMs: number,
  label: string
): Promise<void> {
  const tryAgainButton = frame.getByRole('button', { name: 'Try Again' });
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (await target.isVisible()) return;
    if (await tryAgainButton.isVisible()) {
      console.warn(`Calendly showed "Oops, something went wrong" while waiting for ${label} — clicking Try Again.`);
      await tryAgainButton.click();
    }
    await new Promise((resolve) => setTimeout(resolve, ERROR_RECOVERY_POLL_INTERVAL_MS));
  }

  // Out of time: let Playwright's own wait produce its normal, clear timeout
  // error rather than a generic "loop exited" message.
  await target.waitFor({ state: 'visible', timeout: 1_000 });
}

/** Waits for the calendar grid ("Select a Day" table) to render and be usable. */
export async function waitForCalendlyCalendar(frame: FrameLocator): Promise<void> {
  const table = frame.getByRole('table', { name: 'Select a Day' });
  await waitForReadyOrRecoverFromError(frame, table, CALENDAR_READY_TIMEOUT_MS, 'the calendar grid');
}

/**
 * Waits for the "Enter Details" form (the Name field) to render after
 * clicking "Next HH:MM" — see waitForReadyOrRecoverFromError for why this
 * needs the same error-dialog recovery as the calendar load, confirmed live
 * (a CI run hung exactly at this transition for the full test timeout).
 */
export async function waitForDetailsForm(frame: FrameLocator): Promise<void> {
  const nameField = frame.getByRole('textbox', { name: 'Name *' });
  await waitForReadyOrRecoverFromError(frame, nameField, CALENDAR_READY_TIMEOUT_MS, 'the Enter Details form');
}

/**
 * Navigate to the contact page and wait until Calendly's availability has
 * actually loaded — the /calendar/range XHR set up BEFORE goto (so it can't be
 * missed if it fires during load), then the grid. Returns the Calendly frame.
 * Every path that then reads day availability must go through this.
 */
export async function gotoContactPageWithCalendar(page: Page): Promise<FrameLocator> {
  const availabilityLoaded = waitForAvailabilityResponse(page);
  // waitUntil: 'load' (not 'domcontentloaded', not 'networkidle').
  //
  // Measured: the whole per-test navigation cost (~7-10s locally) is this
  // goto. Tried 'domcontentloaded' to skip waiting on the heavy WordPress
  // page's assets — but it did NOT help: it just moved the cost, because the
  // Calendly widget genuinely needs that long to become interactive. With
  // 'domcontentloaded' the day buttons weren't actionable yet, so `selectDay`
  // (normally ~90ms) ballooned to 2-6s, and the run total got slightly worse.
  // So the ~10s is intrinsic load-to-interactive time, not wasted asset-wait;
  // 'load' keeps it in one predictable place (here) so later interactions are
  // instant. ('networkidle' is separately unusable — it hangs, see gotchas.)
  //
  // Sub-timed so a slow CI run attributes cleanly: page (valtive.io), the XHR
  // (Calendly's availability backend), or the grid render.
  await timed('    nav.goto valtive.io', () => page.goto(CONTACT_PAGE_URL, { waitUntil: 'load' }).then(() => {}));
  await timed('    nav.await /calendar/range XHR', () => Promise.resolve(availabilityLoaded));
  const frame = getCalendlyFrame(page);
  await timed('    nav.waitForCalendlyCalendar', () => waitForCalendlyCalendar(frame));
  return frame;
}

/**
 * Click something that changes the displayed month (e.g. "Go to next month"),
 * waiting for that month's availability to load before returning — each month
 * change fires its own /calendar/range. The response promise is armed before
 * the click so it can't be missed.
 */
export async function clickAndWaitForAvailability(page: Page, frame: FrameLocator, locator: Locator): Promise<void> {
  const availabilityLoaded = waitForAvailabilityResponse(page, MONTH_CHANGE_WAIT_MS);
  await locator.click();
  await availabilityLoaded;
  await waitForCalendlyCalendar(frame);
}

/**
 * Returns the shared Calendly page to the "Select a Day" calendar from
 * wherever the previous slot left it (normally the "Enter Details" form), so
 * the next slot can be filled WITHOUT a full page reload. This is the core of
 * the single-page-load optimization — a spike measured ~1s here vs a ~10-13s
 * fresh navigation, which is what lets the whole 40-slot suite reuse one load.
 *
 * Robust to whatever state the last test left behind:
 *  - On "Enter Details" (the back arrow is visible): click it and wait for the
 *    availability XHR Calendly re-fires, then the grid, then a bookable day —
 *    going back drops availability to a false-empty state until it reloads
 *    (confirmed in the spike), so this mirrors the navigation wait.
 *  - Already on the calendar: nothing to do.
 *  - Any other / stuck / errored state: fall back to a full reload.
 */
export async function returnToCalendar(page: Page, frame: FrameLocator): Promise<void> {
  const backButton = frame.getByRole('button', { name: 'Go to previous page' });
  const daysTable = frame.getByRole('table', { name: 'Select a Day' });

  if (await backButton.isVisible()) {
    const availabilityLoaded = waitForAvailabilityResponse(page, MONTH_CHANGE_WAIT_MS);
    await backButton.click();
    await availabilityLoaded;
    await waitForCalendlyCalendar(frame);
    // Wait for at least one bookable day to repopulate. The spike showed this
    // is near-instant once the XHR lands; bound it so a genuinely empty month
    // can't hang, and let selectLiveAvailableSlot handle an empty result.
    await frame
      .getByRole('button', { name: /Times available/ })
      .first()
      .waitFor({ state: 'visible', timeout: MONTH_CHANGE_WAIT_MS })
      .catch(() => {});
    return;
  }

  if (await daysTable.isVisible()) return;

  // Unknown/stuck state — full reload as a safety net.
  await gotoContactPageWithCalendar(page);
}
