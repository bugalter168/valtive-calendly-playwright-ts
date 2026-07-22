import type { Browser } from '@playwright/test';
import { expect } from '@playwright/test';
import { newDesktopPage } from './browser.ts';

/**
 * Cancelling happens on Calendly's own hosted cancel page (not the embedded
 * iframe on valtive.io), reached via the cancel URL captured from the
 * confirmation step. Opens it in a fresh page rather than reusing the
 * booking's page, since the cancel link is meant to be followed independently
 * (e.g. from an email) and callers may invoke this well after the booking
 * page has closed (see scripts/cleanup-bookings.ts).
 *
 * UNVERIFIED: the "Cancel Event" role/label below is Calendly's documented
 * standard cancel-page control, but has not been confirmed against this
 * specific valtive-qa account because no booking has been completed yet
 * (LIVE_BOOKING has been off for the entire recon/build phase). Confirm this
 * for real the first time the guard is flipped on.
 */
export async function cancelBooking(browser: Browser, cancelUrl: string): Promise<void> {
  const page = await newDesktopPage(browser);
  try {
    await page.goto(cancelUrl, { waitUntil: 'load' });
    await page.getByRole('button', { name: /cancel event/i }).click();
    await expect(page.getByText(/event canceled|event cancelled/i)).toBeVisible();
  } finally {
    await page.close();
  }
}
