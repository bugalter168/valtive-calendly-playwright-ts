import type { FrameLocator, Locator } from '@playwright/test';

/**
 * Wraps the post-booking confirmation step inside the Calendly iframe.
 *
 * Locators are declared once in the constructor and exposed as public
 * properties; the spec asserts on them (this page object holds no assertions).
 *
 * UNVERIFIED: no booking has been completed against this Calendly account —
 * finalization is blocked by reCAPTCHA. The confirmation copy below is the
 * task's required assertion text and Calendly's own standard wording, but it
 * has not been visually confirmed on this specific account/page. Re-verify
 * (screenshot or accessibility snapshot) the first time a CAPTCHA-free sandbox
 * lets the finalize flow reach this screen.
 */
export class ConfirmationPage {
  readonly scheduledHeading: Locator;
  readonly invitationText: Locator;
  readonly cancelLink: Locator;

  constructor(frame: FrameLocator) {
    this.scheduledHeading = frame.getByText('You are scheduled');
    this.invitationText = frame.getByText('A calendar invitation has been sent to your email address.');
    // UNVERIFIED locator: Calendly's confirmation screen exposes a cancel link,
    // but its exact role/label has not been confirmed against this account.
    this.cancelLink = frame.getByRole('link', { name: /cancel/i });
  }

  /** Returns the booking's cancel URL. A getter (returns state), not an assertion. */
  async getCancelUrl(): Promise<string> {
    const href = await this.cancelLink.getAttribute('href');
    if (!href) throw new Error('Could not find a cancel link on the confirmation screen.');
    return href;
  }
}
