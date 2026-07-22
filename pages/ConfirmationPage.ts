import type { FrameLocator } from '@playwright/test';
import { expect } from '@playwright/test';

/**
 * Wraps the post-booking confirmation step inside the Calendly iframe.
 *
 * UNVERIFIED: no booking has been completed against this Calendly account —
 * LIVE_BOOKING has stayed off through recon and this build, pending
 * confirmation that valtive-qa/30min is a dedicated QA calendar. The text
 * below is the task's required assertion text and Calendly's own standard
 * confirmation copy, but it has not been visually confirmed on this specific
 * account/page. Re-verify (screenshot or accessibility snapshot) the first
 * time the guard is flipped on, before trusting this in CI.
 */
export class ConfirmationPage {
  constructor(private readonly frame: FrameLocator) {}

  async expectScheduled(): Promise<void> {
    await expect(this.frame.getByText('You are scheduled')).toBeVisible();
    await expect(this.frame.getByText('A calendar invitation has been sent to your email address.')).toBeVisible();
  }

  /**
   * UNVERIFIED locator: Calendly's confirmation screen exposes a cancel link,
   * but its exact role/label has not been confirmed against this account.
   */
  async getCancelUrl(): Promise<string> {
    const cancelLink = this.frame.getByRole('link', { name: /cancel/i });
    const href = await cancelLink.getAttribute('href');
    if (!href) throw new Error('Could not find a cancel link on the confirmation screen.');
    return href;
  }
}
