import type { CalendlyDatePage } from '../pages/CalendlyDatePage.ts';
import type { CalendlyTimePage } from '../pages/CalendlyTimePage.ts';
import { remainingCandidates, markConsumed, recordUsedSlot } from './slotAllocator.ts';
import type { BookableSlot } from './slotEnumeration.ts';
import { timed, logTiming } from './timing.ts';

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
  const overallStart = Date.now();
  const candidates = remainingCandidates();
  let examined = 0;
  let skippedDayGone = 0;
  let skippedTimeGone = 0;

  for (const candidate of candidates) {
    examined += 1;
    // Consume up-front: viable or not, no later test should reconsider this one.
    markConsumed(candidate);
    const candStart = Date.now();

    await timed(`  navigateToMonth ${candidate.monthLabel}`, () => datePage.navigateToMonth(candidate.monthLabel));

    // A candidate whose whole DAY is gone (or whose specific TIME is gone) is
    // the staleness signal we're hunting: enumeration happens once at the
    // start of the run, but the calendar keeps moving — slots near "now"
    // expire as a slow run drags on. Logging the reason + count per selection
    // shows whether later tests (e.g. the #14 that kept failing) are paying to
    // walk past a growing pile of expired early-pool slots.
    if (!(await datePage.isDayAvailable(candidate.dayLabel))) {
      skippedDayGone += 1;
      logTiming(`  SKIP day-gone "${candidate.dayLabel}"`, Date.now() - candStart);
      continue;
    }

    await timed(`  selectDay ${candidate.dayLabel}`, () => datePage.selectDay(candidate.dayLabel));
    const liveTimes = await timePage.availableTimes();
    if (!liveTimes.includes(candidate.time)) {
      skippedTimeGone += 1;
      logTiming(`  SKIP time-gone ${candidate.dayLabel} @ ${candidate.time}`, Date.now() - candStart);
      continue;
    }

    await timed(`  selectTime ${candidate.time}`, () => timePage.selectTime(candidate.time));
    await recordUsedSlot(candidate);
    logTiming(
      `selectLiveAvailableSlot -> ${candidate.dayLabel} @ ${candidate.time} ` +
        `(examined ${examined}/${candidates.length}, skipped ${skippedDayGone} day-gone + ${skippedTimeGone} time-gone)`,
      Date.now() - overallStart
    );
    return candidate;
  }

  throw new Error(
    `No pre-enumerated slot is still live-available: examined all ${candidates.length} remaining candidates, ` +
      `${skippedDayGone} had their day gone and ${skippedTimeGone} had their specific time gone since ` +
      `enumeration. The calendar changed too much mid-run — re-run the suite.`
  );
}
