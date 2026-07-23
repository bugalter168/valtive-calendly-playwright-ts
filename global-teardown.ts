import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { BookableSlot } from './utils/slotEnumeration.ts';
import { slotKey } from './utils/slotEnumeration.ts';

/**
 * Runs exactly ONCE, in the main process, after every worker has finished —
 * this is deliberately NOT a `test.afterAll` inside calendly-booking.spec.ts.
 *
 * `afterAll` reruns once per WORKER PROCESS, and Playwright can spawn more
 * than one worker over a run even with `workers: 1` (a crashed worker gets
 * replaced). Confirmed live: an `afterAll`-based version of this check fired
 * on every INTERMEDIATE worker's teardown, not just the final one, and each
 * intermediate snapshot legitimately had fewer than SLOT_COUNT slots
 * recorded yet (the run wasn't finished from that worker's point of view) —
 * producing false failures on a run that was actually proceeding correctly.
 * `globalTeardown` has no such per-worker duplication.
 *
 * Deliberately >= SLOT_COUNT, not ===: Playwright's own crash-recovery can
 * re-execute a test that already recorded a slot before the crash (a
 * separate mechanism from the `retries` config, which only governs ordinary
 * assertion failures) — observed live as 41 recorded, all unique, for a
 * SLOT_COUNT=40 run. That's a benign over-count, not a correctness problem:
 * the actual requirement is "N distinct slots got used, zero repeats," which
 * this still proves. Zero duplicates remains a hard requirement either way.
 */
export default function globalTeardown(): void {
  const usedSlotsFile = path.join(process.cwd(), '.booking-ledger', 'used-slots.json');
  if (!existsSync(usedSlotsFile)) {
    // The booking suite didn't run this invocation (e.g. only the cheap specs
    // did) — nothing to verify.
    return;
  }

  const slots = JSON.parse(readFileSync(usedSlotsFile, 'utf-8')) as BookableSlot[];
  const uniqueKeys = new Set(slots.map(slotKey));
  const slotCount = Number(process.env.BOOKING_SLOT_COUNT ?? 40);

  console.log(`\n[distinct-slots check] ${slots.length} slots used this run, ${uniqueKeys.size} unique keys (target: ${slotCount}).`);

  if (uniqueKeys.size !== slots.length) {
    throw new Error(
      `Distinct-slots requirement violated: ${slots.length} slots recorded but only ${uniqueKeys.size} unique ` +
        `(month, day, time) keys — a duplicate slot was used. See ${usedSlotsFile}.`
    );
  }
  if (slots.length < slotCount) {
    throw new Error(
      `Distinct-slots requirement violated: only ${slots.length} distinct slots were used, need ${slotCount}. ` +
        `See ${usedSlotsFile}.`
    );
  }

  console.log(`[distinct-slots check] PASS — ${uniqueKeys.size} distinct slots, zero duplicates.\n`);
}
