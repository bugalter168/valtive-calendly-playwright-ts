import type { CalendlyDatePage } from '../pages/CalendlyDatePage.ts';
import type { CalendlyTimePage } from '../pages/CalendlyTimePage.ts';
import { remainingCandidates, markConsumed, recordUsedSlot } from './slotAllocator.ts';
import type { BookableSlot } from './slotEnumeration.ts';

/**
 * Selects the next slot from the pre-enumerated pool that is STILL live and
 * bookable — verified down to the specific time, then actually selected
 * (day + two-step time click), leaving the page on Calendly's "Enter Details"
 * step. Returns the slot that was selected.
 *
 * Why time-level, not day-level: the day button reads "Times available" as
 * long as ANY time that day is open. If an outside customer takes our assigned
 * 10:00 while 11:00–17:30 remain, a day-only check would pass and then
 * `selectTime('10:00')` would hang on a missing button and fail as a generic
 * timeout. Here we confirm the exact time is in the live list first, and skip
 * to the next candidate with a diagnosable outcome if it isn't.
 *
 * No cross-test reservation: candidates are consumed from a shared pool in
 * enumeration order, checked against both this worker's in-memory "already
 * tried" set and the disk-backed record of what's genuinely been used by any
 * worker this run (see utils/slotAllocator.ts — the disk part exists
 * specifically to survive a worker restart mid-run).
 */
export async function selectLiveAvailableSlot(
  datePage: CalendlyDatePage,
  timePage: CalendlyTimePage
): Promise<BookableSlot> {
  for (const candidate of remainingCandidates()) {
    // Consume up-front: viable or not, no later test should reconsider this one.
    markConsumed(candidate);

    await datePage.navigateToMonth(candidate.monthLabel);
    if (!(await datePage.isDayAvailable(candidate.dayLabel))) continue;

    await datePage.selectDay(candidate.dayLabel);
    const liveTimes = await timePage.availableTimes();
    if (!liveTimes.includes(candidate.time)) continue;

    await timePage.selectTime(candidate.time);
    await recordUsedSlot(candidate);
    return candidate;
  }

  throw new Error(
    'No pre-enumerated slot is still live-available (every remaining candidate had its day or its ' +
      'specific time taken since enumeration). The calendar changed too much mid-run — re-run the suite.'
  );
}
