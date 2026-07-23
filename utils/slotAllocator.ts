import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { enumerateAvailableSlots, slotKey, type BookableSlot } from './slotEnumeration.ts';
import { withFileLock } from './fileMutex.ts';

const LEDGER_DIR = path.join(process.cwd(), '.booking-ledger');
const USED_SLOTS_FILE = path.join(LEDGER_DIR, 'used-slots.json');

/**
 * Slot pool for the booking suite. The pool itself and the per-worker
 * "already tried, skip it" set are in-memory (rebuilt fresh every time
 * `initSlotPool` runs). The USED-slots record is disk-backed — this is not
 * optional bookkeeping, it's a fix for a real bug: Playwright can replace a
 * crashed worker with a fresh process mid-run even with workers=1 (observed
 * live — a fixture timeout killed a worker, and the replacement's empty
 * in-memory state re-selected a slot the dead worker had already used).
 * Because this suite never finalizes a booking, Calendly's own availability
 * never reflects "we already used this slot" — only this file does. It's
 * cleared once per fresh `npx playwright test` invocation by global-setup.ts,
 * NOT by `initSlotPool` (which reruns on every worker restart and must not
 * wipe what earlier, now-dead workers already recorded).
 */
let slotPool: BookableSlot[] | null = null;
const consumed = new Set<string>();

function ensureLedgerDir(): void {
  if (!existsSync(LEDGER_DIR)) mkdirSync(LEDGER_DIR, { recursive: true });
}

function readUsedSlots(): BookableSlot[] {
  if (!existsSync(USED_SLOTS_FILE)) return [];
  const raw = readFileSync(USED_SLOTS_FILE, 'utf-8').trim();
  return raw ? (JSON.parse(raw) as BookableSlot[]) : [];
}

/**
 * Enumerates the live calendar once and stores the result as an ordered pool
 * of candidates. Pre-flight count check fails fast here — before any test
 * runs — rather than filling some forms and discovering the pool was too
 * small partway through. Call from the booking suite's `beforeAll` (runs
 * again on a worker restart; see module doc for why that's safe here).
 */
export async function initSlotPool(page: Page, minSlots: number): Promise<BookableSlot[]> {
  // Enumerate a pool a bit larger than we'll use (headroom for the runtime
  // fallback when a slot's time goes stale between enumeration and use), then
  // stop — no need to walk the entire multi-week window. Floor of 20 keeps a
  // sane buffer even for tiny runs.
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

/**
 * Pool candidates not yet consumed by an earlier test in THIS worker, and not
 * already recorded as used by ANY worker this run (disk-backed — see module
 * doc). Re-reads the file each call rather than caching: it's small, calls
 * are infrequent (roughly once per test), and staleness here is exactly the
 * bug this exists to prevent.
 */
export function remainingCandidates(): BookableSlot[] {
  if (slotPool === null) {
    throw new Error('Slot pool not initialised — initSlotPool must run in the booking suite beforeAll first.');
  }
  const usedElsewhere = new Set(readUsedSlots().map(slotKey));
  return slotPool.filter((slot) => !consumed.has(slotKey(slot)) && !usedElsewhere.has(slotKey(slot)));
}

/**
 * Marks a slot as spent for the rest of THIS worker's run so no later test in
 * the same process reconsiders it — whether it was successfully used or
 * skipped because it had gone stale. In-memory is sufficient for this one:
 * unlike genuinely-used slots, a skipped-as-stale candidate is safe to
 * re-check from a fresh worker (it'll just be found stale again).
 */
export function markConsumed(slot: BookableSlot): void {
  consumed.add(slotKey(slot));
}

/**
 * Records a slot as the one a test actually filled into the form — durably,
 * on disk, so it survives this worker dying immediately afterward. File-lock
 * guarded: while workers=1 means Playwright itself never writes concurrently,
 * a human could run scripts/enumerate-slots.ts or otherwise touch the ledger
 * dir at the same time.
 */
export async function recordUsedSlot(slot: BookableSlot): Promise<void> {
  await withFileLock(`${USED_SLOTS_FILE}.lock`, () => {
    const slots = readUsedSlots();
    slots.push(slot);
    ensureLedgerDir();
    writeFileSync(USED_SLOTS_FILE, JSON.stringify(slots, null, 2), 'utf-8');
  });
}

/** Every slot actually used so far this run (across any worker restarts), in the order tests filled them. */
export function getUsedSlots(): BookableSlot[] {
  return readUsedSlots();
}
