import type { FrameLocator } from '@playwright/test';

/**
 * Wraps the "Enter Details" step: Name/Email fields plus "Schedule Event",
 * confirmed live via an accessibility snapshot after clicking through the
 * two-step time selection. confirmBooking() is real — the framework supports
 * it — but nothing in this codebase calls it while LIVE_BOOKING is unset; see
 * tests/calendly-booking.spec.ts.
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

  async confirmBooking(): Promise<void> {
    await this.frame.getByRole('button', { name: 'Schedule Event' }).click();
  }
}
