import type { Browser, FrameLocator, Locator, Page } from '@playwright/test';
import { CALENDLY_IFRAME_SELECTOR, CONTACT_PAGE_URL, DESKTOP_VIEWPORT, TIMEZONE_ID } from '../data/config.ts';

// Calendly renders the calendar grid FIRST (every day disabled,
// "No times available"), then fetches which days/times are actually bookable
// via this XHR and enables them. Reading day buttons before it lands sees a
// false-empty calendar — the bug that produced "0 slots" on the first live
// run. So every navigation waits for this response, not just for the grid.
const AVAILABILITY_URL_PART = '/calendar/range';
const AVAILABILITY_TIMEOUT_MS = 30_000;

function waitForAvailabilityResponse(page: Page, timeout = AVAILABILITY_TIMEOUT_MS): Promise<unknown> {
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

/** Waits for the calendar grid element to render (structural; does NOT guarantee availability has loaded). */
export async function waitForCalendlyCalendar(frame: FrameLocator): Promise<void> {
  await frame.getByRole('table', { name: 'Select a Day' }).waitFor({ state: 'visible' });
}

/**
 * Navigate to the contact page and wait until Calendly's availability has
 * actually loaded — the /calendar/range XHR set up BEFORE goto (so it can't be
 * missed if it fires during load), then the grid. Returns the Calendly frame.
 * Every path that then reads day availability must go through this.
 */
export async function gotoContactPageWithCalendar(page: Page): Promise<FrameLocator> {
  const availabilityLoaded = waitForAvailabilityResponse(page);
  await page.goto(CONTACT_PAGE_URL, { waitUntil: 'load' });
  await availabilityLoaded;
  const frame = getCalendlyFrame(page);
  await waitForCalendlyCalendar(frame);
  return frame;
}

/**
 * Click something that changes the displayed month (e.g. "Go to next month"),
 * waiting for that month's availability to load before returning — each month
 * change fires its own /calendar/range. The response promise is armed before
 * the click so it can't be missed.
 */
export async function clickAndWaitForAvailability(page: Page, frame: FrameLocator, locator: Locator): Promise<void> {
  const availabilityLoaded = waitForAvailabilityResponse(page, 15_000);
  await locator.click();
  await availabilityLoaded;
  await waitForCalendlyCalendar(frame);
}
