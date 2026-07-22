/**
 * Safety net for leftover bookings from an interrupted run (CI job cancelled
 * mid-suite, crash between "Schedule Event" and the test's own cancellation).
 *
 * Two classes of leftover, handled differently:
 *  - RESOLVED (has a cancel URL): cancelled programmatically here.
 *  - UNRESOLVED (pending, no cancel URL): a booking that was created but whose
 *    cancel URL was never captured. It CANNOT be auto-cancelled — so it is
 *    reported LOUDLY with its day/time/email, never silently skipped, so a
 *    human can find it in the mailbox and cancel it by hand. Silence is the
 *    failure mode this whole ledger exists to avoid.
 *
 * Run with: node scripts/cleanup-bookings.ts
 * (Node 24's native TypeScript + top-level-await support runs this directly.)
 */
import { chromium } from '@playwright/test';
import { listBookings, removeBooking } from '../utils/bookingLedger.ts';
import { cancelBooking } from '../utils/cancelBooking.ts';

const all = listBookings();
const resolved = all.filter((entry) => entry.cancelUrl);
const unresolved = all.filter((entry) => !entry.cancelUrl);

if (all.length === 0) {
  console.log('No leftover bookings in the ledger.');
}

let failures = 0;

if (resolved.length > 0) {
  console.log(`Cancelling ${resolved.length} resolved booking(s)…`);
  const browser = await chromium.launch({ headless: true });
  for (const entry of resolved) {
    try {
      await cancelBooking(browser, entry.cancelUrl!);
      await removeBooking(entry.id);
      console.log(`  Cancelled: ${entry.dayLabel} @ ${entry.time}  ${entry.email}`);
    } catch (err) {
      failures += 1;
      console.error(`  FAILED to cancel ${entry.dayLabel} @ ${entry.time} (${entry.email}): ${(err as Error).message}`);
    }
  }
  await browser.close();
}

if (unresolved.length > 0) {
  // Deliberately loud: these are real bookings with no cancel URL. They stay in
  // the ledger (the trail persists across runs until a human clears them).
  console.error('');
  console.error('!!! ============================================================ !!!');
  console.error(`!!! ${unresolved.length} booking(s) were created with NO cancel URL captured.`);
  console.error('!!! These CANNOT be auto-cancelled. Check the mailbox and cancel by hand:');
  for (const entry of unresolved) {
    console.error(`!!!   - ${entry.dayLabel} @ ${entry.time}   ${entry.email}   (created ${entry.createdAt})`);
  }
  console.error('!!! Once cancelled, delete .booking-ledger/pending-cancellations.json to clear the trail.');
  console.error('!!! ============================================================ !!!');
  process.exitCode = 1;
}

if (failures > 0) {
  console.error(`${failures} resolved booking(s) could not be cancelled automatically — check them manually in Calendly.`);
  process.exitCode = 1;
}
