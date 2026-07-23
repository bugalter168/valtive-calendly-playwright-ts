import type { FrameLocator } from '@playwright/test';
import { expect } from '@playwright/test';

/**
 * Wraps the "Enter Details" step: Name/Email fields plus "Schedule Event",
 * confirmed live via an accessibility snapshot after clicking through the
 * two-step time selection.
 *
 * The active suite fills this form and asserts it is ready to submit
 * (expectReadyToSubmit), then stops — it never calls confirmBooking().
 * Clicking "Schedule Event" triggers Calendly's reCAPTCHA, which no automated
 * session can pass, so confirmBooking() is exercised only by the skipped
 * finalize test in tests/calendly-booking.spec.ts (kept for documentation).
 */
export class CalendlyDetailsPage {
  constructor(private readonly frame: FrameLocator) {}

  async fillName(name: string): Promise<void> {
    await this.frame.getByRole('textbox', { name: 'Name *' }).fill(name);
  }

  async fillEmail(email: string): Promise<void> {
    await this.frame.getByRole('textbox', { name: 'Email *' }).fill(email);
  }

  async fillNotes(notes: string): Promise<void> {
    await this.frame.getByRole('textbox', { name: /Please share anything/ }).fill(notes);
  }

  /**
   * Asserts the form carries the expected values and the "Schedule Event"
   * button is enabled — i.e. a real user could submit right now. This is the
   * furthest a side-effect-free automated run goes; the actual submit is left
   * unclicked on purpose (see class doc / the skipped finalize test).
   */
  async expectReadyToSubmit(name: string, email: string, note: string): Promise<void> {
    await expect(this.frame.getByRole('textbox', { name: 'Name *' })).toHaveValue(name);
    await expect(this.frame.getByRole('textbox', { name: 'Email *' })).toHaveValue(email);
    await expect(this.frame.getByRole('textbox', { name: /Please share anything/ })).toHaveValue(note);
    await expect(this.frame.getByRole('button', { name: 'Schedule Event' })).toBeEnabled();
  }

  async confirmBooking(): Promise<void> {
    await this.frame.getByRole('button', { name: 'Schedule Event' }).click();
  }
}
