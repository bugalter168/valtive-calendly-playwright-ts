import type { FrameLocator, Page } from '@playwright/test';
import { getCalendlyFrame, waitForCalendlyCalendar, clickAndWaitForAvailability } from './browser.ts';
import { DAY_INTERACTION_TIMEOUT_MS } from '../data/config.ts';
import { logTiming } from './timing.ts';

export interface BookableSlot {
  /** Full accessible name of the day button, e.g. "Monday, July 20, 2026 - Times available". Stable identity for a day. */
  dayLabel: string;
  /** The visible month heading the day was found under, e.g. "July 2026". Used to navigate back to it later. */
  monthLabel: string;
  /** 24h "HH:MM" time label as Calendly renders it, e.g. "10:00". */
  time: string;
}

/**
 * Canonical identity for a slot. Keyed on all three fields including
 * monthLabel: the day button's accessible name has no year (e.g. "Saturday,
 * July 18 - Times available"), so dayLabel+time alone is not unique once the
 * scan spans a month boundary. Single definition — do not re-derive this
 * inline elsewhere.
 */
export function slotKey(slot: BookableSlot): string {
  return `${slot.monthLabel}__${slot.dayLabel}__${slot.time}`;
}

// Safety cap so a miscounted "disabled" state on the "next month" button (or an
// unexpectedly long scheduling window) can't turn this into an infinite loop
// against a live third-party site.
const MAX_MONTHS_TO_SCAN = 24;

/**
 * Walks the months Calendly shows ("Go to next month" until it's disabled)
 * and records every currently bookable (day, time) pair.
 *
 * `stopAfterCount` short-circuits the walk once at least that many slots have
 * been collected — the booking suite only needs a pool a bit larger than the
 * slots it will book, so it caps the walk instead of clicking through the
 * entire multi-week window (keeps `beforeAll` to seconds, not minutes). Omit
 * it (the diagnostic script does) to walk the whole window.
 *
 * Strictly read-only against Calendly: only ever clicks a day button and
 * "Go to next month". Never clicks a time-slot button, so it never reaches
 * the "Next HH:MM" confirm step, the details form, or "Schedule Event" — this
 * function cannot create a booking.
 */
export async function enumerateAvailableSlots(
  page: Page,
  options: { stopAfterCount?: number } = {}
): Promise<BookableSlot[]> {
  const frame = getCalendlyFrame(page);
  await waitForCalendlyCalendar(frame);

  const slots: BookableSlot[] = [];

  for (let month = 0; month < MAX_MONTHS_TO_SCAN; month++) {
    const monthLabel =
      (await frame
        .getByText(/^[A-Z][a-z]+ \d{4}$/)
        .first()
        .textContent()) ?? `unlabeled-month-${month}`;

    const dayButtons = frame.getByRole('button', { name: /Times available/ });
    const dayLabels = (await dayButtons.evaluateAll((els) =>
      els.map((el) => el.getAttribute('aria-label'))
    )) as string[];

    for (const dayLabel of dayLabels) {
      const times = await readTimesForDay(frame, dayLabel);
      if (times === null) {
        // Transient hiccup against the live site on this one day (observed in
        // practice). Skipping it undercounts by at most one day's worth of
        // slots rather than aborting the whole scan.
        console.warn(`enumerateAvailableSlots: giving up on "${dayLabel}" after retries, skipping.`);
        continue;
      }
      for (const time of times) {
        slots.push({ dayLabel, monthLabel, time });
      }
      if (options.stopAfterCount !== undefined && slots.length >= options.stopAfterCount) {
        return slots;
      }
    }

    const nextMonthButton = frame.getByRole('button', { name: 'Go to next month' });
    if (await nextMonthButton.isDisabled()) break;
    await clickAndWaitForAvailability(page, frame, nextMonthButton);
  }

  return slots;
}

const DAY_READ_ATTEMPTS = 3;

/** Clicks a day and reads its time list, retrying on transient failures. Returns null if every attempt fails. */
async function readTimesForDay(frame: FrameLocator, dayLabel: string): Promise<string[] | null> {
  for (let attempt = 1; attempt <= DAY_READ_ATTEMPTS; attempt++) {
    const attemptStart = Date.now();
    try {
      // Explicit click timeout: without one, a day button that never becomes
      // actionable (e.g. headed mode with no interactive display) hangs the
      // click *indefinitely* — which is what turned a stuck enumeration into a
      // full 600s beforeAll timeout. With it, the attempt fails fast, retries,
      // and finally degrades to "skip this day" rather than hanging.
      await frame.getByRole('button', { name: dayLabel, exact: true }).click({ timeout: DAY_INTERACTION_TIMEOUT_MS });
      await frame
        .getByRole('status')
        .filter({ hasText: /Times for/ })
        .waitFor({ state: 'visible', timeout: DAY_INTERACTION_TIMEOUT_MS });
      return await frame.getByRole('listitem').getByRole('button').allTextContents();
    } catch (err) {
      // Logging the failed-attempt cost makes enumeration's retry spend visible
      // — a day that fails all attempts burned ~3× DAY_INTERACTION_TIMEOUT_MS.
      logTiming(`    readTimesForDay "${dayLabel}" attempt ${attempt}/${DAY_READ_ATTEMPTS} FAILED`, Date.now() - attemptStart);
      if (attempt === DAY_READ_ATTEMPTS) return null;
    }
  }
  return null;
}
