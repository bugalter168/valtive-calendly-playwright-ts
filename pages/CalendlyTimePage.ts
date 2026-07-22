import type { FrameLocator } from '@playwright/test';

/**
 * Wraps the time-slot list shown after a day is selected. Slots render as
 * `listitem > button`, labeled in 24h "HH:MM" (e.g. "10:00", not "10:00 AM") —
 * confirmed live.
 *
 * Picking a time is a two-step interaction, also confirmed live: clicking the
 * "10:00" button only expands it in place to reveal a second button named
 * "Next 10:00"; that second click is what actually advances to the details
 * form. Both clicks are folded into selectTime() so callers deal with a
 * single "pick this time" action.
 */
export class CalendlyTimePage {
  constructor(private readonly frame: FrameLocator) {}

  /** 24h-format time labels currently offered for the selected day. */
  async availableTimes(): Promise<string[]> {
    return this.frame.getByRole('listitem').getByRole('button').allTextContents();
  }

  async selectTime(time: string): Promise<void> {
    await this.frame.getByRole('listitem').getByRole('button', { name: time, exact: true }).click();
    await this.frame.getByRole('button', { name: `Next ${time}` }).click();
  }
}
