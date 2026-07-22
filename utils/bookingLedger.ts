import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { withFileLock } from './fileMutex.ts';

const LEDGER_DIR = path.join(process.cwd(), '.booking-ledger');
const LEDGER_FILE = path.join(LEDGER_DIR, 'pending-cancellations.json');

/**
 * A booking's on-disk trail. Written in two phases so there is never a silent
 * gap around the irreversible "Schedule Event" click:
 *
 *  1. PENDING (no cancelUrl) — written BEFORE the click, carrying the
 *     human-identifiable info (day, time, email). If the process dies after
 *     the click, this alone tells a human exactly what to find in the mailbox
 *     and cancel by hand.
 *  2. RESOLVED (cancelUrl set) — enriched once the confirmation page renders
 *     and the cancel URL is captured. Now the booking is programmatically
 *     cancellable.
 *
 * The entry is deleted once the booking is successfully cancelled.
 */
export interface LedgerEntry {
  id: string;
  testTitle: string;
  dayLabel: string;
  time: string;
  email: string;
  createdAt: string;
  /** Absent until the booking is resolved. Absent = created but not yet programmatically cancellable. */
  cancelUrl?: string;
}

function ensureLedgerDir(): void {
  if (!existsSync(LEDGER_DIR)) mkdirSync(LEDGER_DIR, { recursive: true });
}

function isLedgerEntry(value: unknown): value is LedgerEntry {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.testTitle === 'string' &&
    typeof entry.dayLabel === 'string' &&
    typeof entry.time === 'string' &&
    typeof entry.email === 'string' &&
    typeof entry.createdAt === 'string' &&
    (entry.cancelUrl === undefined || typeof entry.cancelUrl === 'string')
  );
}

/**
 * This ledger is written to disk specifically to outlive a crash, so the parse
 * is validated rather than blindly cast: a torn/partial file (SIGKILL
 * mid-write) throws a clear error here instead of failing obscurely later in
 * the cleanup script.
 */
function readAll(): LedgerEntry[] {
  if (!existsSync(LEDGER_FILE)) return [];
  const raw = readFileSync(LEDGER_FILE, 'utf-8').trim();
  if (!raw) return [];

  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || !parsed.every(isLedgerEntry)) {
    throw new Error(
      `Booking ledger at ${LEDGER_FILE} is malformed (expected an array of ledger entries). ` +
        `Inspect it manually — it may hold identifying info for real uncancelled bookings.`
    );
  }
  return parsed;
}

function writeAll(entries: LedgerEntry[]): void {
  ensureLedgerDir();
  writeFileSync(LEDGER_FILE, JSON.stringify(entries, null, 2), 'utf-8');
}

/**
 * Phase 1: write the pending entry BEFORE clicking "Schedule Event". File-lock
 * guarded because a human may run cleanup-bookings in another terminal during
 * a live run.
 */
export async function recordPendingBooking(entry: Omit<LedgerEntry, 'cancelUrl'>): Promise<void> {
  await withFileLock(`${LEDGER_FILE}.lock`, () => {
    const entries = readAll();
    entries.push({ ...entry });
    writeAll(entries);
  });
}

/** Phase 2: enrich the existing pending entry with its cancel URL once confirmation is reached. */
export async function resolveBooking(id: string, cancelUrl: string): Promise<void> {
  await withFileLock(`${LEDGER_FILE}.lock`, () => {
    const entries = readAll();
    const entry = entries.find((e) => e.id === id);
    if (!entry) {
      throw new Error(`Cannot resolve booking ${id}: no pending ledger entry found (was recordPendingBooking called?).`);
    }
    entry.cancelUrl = cancelUrl;
    writeAll(entries);
  });
}

/** Removes an entry once its booking has been successfully cancelled. */
export async function removeBooking(id: string): Promise<void> {
  await withFileLock(`${LEDGER_FILE}.lock`, () => {
    writeAll(readAll().filter((entry) => entry.id !== id));
  });
}

export function listBookings(): LedgerEntry[] {
  return readAll();
}
