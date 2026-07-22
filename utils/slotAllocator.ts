import type { Page } from '@playwright/test';
import { enumerateAvailableSlots, slotKey, type BookableSlot } from './slotEnumeration.ts';

/**
 * In-memory slot pool for the booking suite. No files, no locks: the suite
 * runs single-worker (workers=1 in playwright.config.ts), so this module's
 * state is shared directly between the `beforeAll` that fills the pool and the
 * tests that consume from it — the same process throughout. The previous
 * file-persisted, file-locked version existed only to coordinate parallel
 * worker processes, which no longer exist.
 */
let slotPool: BookableSlot[] | null = null;
const consumed = new Set<string>();

/**
 * Enumerates the live calendar once and stores the result as an ordered pool
 * of candidates. Pre-flight count check fails fast here — before any booking
 * happens — rather than booking N slots and then discovering the pool was too
 * small. Call from the booking suite's `beforeAll`.
 */
export async function initSlotPool(page: Page, minSlots: number): Promise<BookableSlot[]> {
  // Enumerate a pool a bit larger than we'll book (headroom for the runtime
  // fallback when an outside customer takes a slot), then stop — no need to
  // walk the entire multi-week window. Floor of 20 keeps a sane buffer even
  // for tiny runs (e.g. a 1-booking dry run).
  const target = Math.max(minSlots * 2, 20);
  const slots = await enumerateAvailableSlots(page, { stopAfterCount: target });
  if (slots.length < minSlots) {
    throw new Error(
      `Only ${slots.length} distinct bookable slots exist right now; the suite needs ${minSlots}. ` +
        `Run "npm run enumerate-slots" for a full breakdown.`
    );
  }
  slotPool = slots;
  consumed.clear();
  return slots;
}

/** Pool candidates not yet consumed by an earlier test in this run, in enumeration order. */
export function remainingCandidates(): BookableSlot[] {
  if (slotPool === null) {
    throw new Error('Slot pool not initialised — initSlotPool must run in the booking suite beforeAll first.');
  }
  return slotPool.filter((slot) => !consumed.has(slotKey(slot)));
}

/**
 * Marks a slot as spent for the rest of this run so no later test reconsiders
 * it — whether it was successfully booked or skipped because it had gone stale.
 * Serial execution means a plain in-memory Set is sufficient; there is no
 * second worker to coordinate with.
 */
export function markConsumed(slot: BookableSlot): void {
  consumed.add(slotKey(slot));
}
