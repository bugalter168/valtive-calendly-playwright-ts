import type { FrameLocator, Locator } from '@playwright/test';

/**
 * Wraps the "Enter Details" step: Name/Email fields plus "Schedule Event",
 * confirmed live via an accessibility snapshot after clicking through the
 * two-step time selection.
 *
 * Locators are declared once in the constructor and exposed as public
 * properties so the spec can assert on them directly (this page object holds
 * no assertions of its own). The active suite fills the form and the spec
 * asserts it is ready to submit, then stops — it never calls confirmBooking().
 * Clicking "Schedule Event" triggers Calendly's reCAPTCHA, which no automated
 * session can pass, so confirmBooking() is exercised only by the skipped
 * finalize test in tests/calendly-booking.spec.ts (kept for documentation).
 */
export class CalendlyDetailsPage {
  readonly nameInput: Locator;
  readonly emailInput: Locator;
  readonly notesInput: Locator;
  readonly scheduleButton: Locator;

  constructor(frame: FrameLocator) {
    this.nameInput = frame.getByRole('textbox', { name: 'Name *' });
    this.emailInput = frame.getByRole('textbox', { name: 'Email *' });
    this.notesInput = frame.getByRole('textbox', { name: /Please share anything/ });
    this.scheduleButton = frame.getByRole('button', { name: 'Schedule Event' });
  }

  async fillName(name: string): Promise<void> {
    await this.nameInput.fill(name);
  }

  async fillEmail(email: string): Promise<void> {
    await this.emailInput.fill(email);
  }

  async fillNotes(notes: string): Promise<void> {
    await this.notesInput.fill(notes);
  }

  async confirmBooking(): Promise<void> {
    await this.scheduleButton.click();
  }
}
