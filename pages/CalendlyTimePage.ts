import type { FrameLocator, Locator } from '@playwright/test';
import { DAY_INTERACTION_TIMEOUT_MS } from '../data/config.ts';
import { waitForDetailsForm } from '../utils/browser.ts';
import { timed, logTiming } from '../utils/timing.ts';

const SELECT_TIME_ATTEMPTS = 3;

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
 *
 * The whole-list locator lives in the constructor; the specific time and its
 * "Next" button are parameterized by the time string (runtime data), so they
 * are locator factories rather than constructor properties.
 */
export class CalendlyTimePage {
  /** Every time button currently offered for the selected day. */
  private readonly timeButtons: Locator;

  constructor(private readonly frame: FrameLocator) {
    this.timeButtons = frame.getByRole('listitem').getByRole('button');
  }

  private timeButton(time: string): Locator {
    return this.frame.getByRole('listitem').getByRole('button', { name: time, exact: true });
  }

  private nextButton(time: string): Locator {
    return this.frame.getByRole('button', { name: `Next ${time}` });
  }

  /** 24h-format time labels currently offered for the selected day. */
  async availableTimes(): Promise<string[]> {
    return this.timeButtons.allTextContents();
  }

  /**
   * Retries the whole two-click-plus-form-wait interaction, not just the
   * button clicks: observed live on CI, the transition can hang two different
   * ways — the "Next HH:MM" click itself, or (confirmed separately, a real
   * ~3-minute hang) the "Enter Details" form never appearing afterward even
   * though the click succeeded, because Calendly showed its own transient
   * error dialog there with no recovery. `waitForDetailsForm` now handles that
   * dialog; wrapping the whole sequence in this retry is the fallback if even
   * that recovery runs out of budget. Re-clicking the time button first (not
   * just the failed step) is what re-expands it if the UI ended up reverted
   * to the time-list view.
   */
  async selectTime(time: string): Promise<void> {
    const timeButton = this.timeButton(time);
    const nextButton = this.nextButton(time);

    for (let attempt = 1; attempt <= SELECT_TIME_ATTEMPTS; attempt++) {
      const attemptStart = Date.now();
      try {
        await timeButton.click({ timeout: DAY_INTERACTION_TIMEOUT_MS });
        await nextButton.click({ timeout: DAY_INTERACTION_TIMEOUT_MS });
        await timed(`    waitForDetailsForm (after Next ${time})`, () => waitForDetailsForm(this.frame));
        if (attempt > 1) logTiming(`    selectTime ${time} succeeded on attempt ${attempt}`, Date.now() - attemptStart);
        return;
      } catch (err) {
        // A failed attempt likely burned close to the full timeout budget —
        // logging it makes the retry cost visible instead of hidden inside a
        // silently-slow selectTime.
        logTiming(`    selectTime ${time} attempt ${attempt}/${SELECT_TIME_ATTEMPTS} FAILED`, Date.now() - attemptStart);
        if (attempt === SELECT_TIME_ATTEMPTS) throw err;
      }
    }
  }
}
