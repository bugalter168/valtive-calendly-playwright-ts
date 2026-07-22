import { randomUUID } from 'node:crypto';
import { qase } from 'playwright-qase-reporter';
import { test } from '../fixtures/index.ts';
import { initSlotPool } from '../utils/slotAllocator.ts';
import { selectLiveAvailableSlot } from '../utils/slotSelection.ts';
import {
  getBookingName,
  getBookingNote,
  generateUniqueBookingEmail,
  describeBookingIdentity,
} from '../utils/testData.ts';
import { recordPendingBooking, resolveBooking, removeBooking } from '../utils/bookingLedger.ts';
import { cancelBooking } from '../utils/cancelBooking.ts';
import { newDesktopPage, gotoContactPageWithCalendar } from '../utils/browser.ts';

/**
 * Creates real bookings on the live valtive-qa/30min Calendly calendar.
 * Off by default — see README "Live booking guard" before flipping this on.
 *
 * BLOCKED: pending confirmation that valtive-qa/30min is a dedicated QA
 * calendar and not a shared production sales calendar. Set LIVE_BOOKING=1
 * once that's confirmed.
 *
 * Runs serially (workers=1, see playwright.config.ts): 40 tests mutating one
 * shared live calendar. Each test dynamically claims the next still-available
 * slot at runtime rather than a statically pre-assigned one — there is no
 * cross-test slot reservation.
 */
const LIVE_BOOKING_ENABLED = process.env.LIVE_BOOKING === '1';
const SLOT_COUNT = Number(process.env.BOOKING_SLOT_COUNT ?? 40);

// Set to the Qase case ID of "books distinct slot #1" once you've created 40
// matching cases in Qase; test i maps to BOOKING_CASE_ID_START + i. Left
// unset it's fine — Qase auto-creates a case per test title on first report.
// See README "Qase reporting".
const BOOKING_CASE_ID_START = process.env.QASE_BOOKING_CASE_ID_START
  ? Number(process.env.QASE_BOOKING_CASE_ID_START)
  : undefined;

test.describe('Calendly booking flow (creates real bookings)', () => {
  // Live bookings must NEVER retry: a retry after a post-schedule failure would
  // create a second real booking. This overrides CI's global retries:2 for this
  // suite only (surgical — the contact-form test keeps its retry resilience).
  test.describe.configure({ retries: 0 });

  test.skip(
    !LIVE_BOOKING_ENABLED,
    'Blocked pending confirmation that valtive-qa/30min is a dedicated QA calendar, not a shared ' +
      'production sales calendar — booking 40+ real slots here has real consequences (real calendar ' +
      'events, real confirmation emails). Set LIVE_BOOKING=1 to enable once confirmed. See README ' +
      '"Live booking guard".'
  );

  test.beforeAll(async ({ browser }) => {
    // Enumerating the live calendar takes longer than Playwright's default 30s
    // hook timeout; give it room.
    test.setTimeout(10 * 60_000);

    // Print the exact identity every booking will carry BEFORE any are made,
    // so it can be eyeballed before 40 (or 1) real bookings + emails exist.
    const identity = describeBookingIdentity();
    console.log('\n=== LIVE BOOKING IDENTITY (about to be created) ===');
    console.log(`  Name : ${identity.name}`);
    console.log(`  Email: ${identity.emailPattern}   (<n> increments per booking)`);
    console.log(`  Note : ${identity.note}`);
    console.log('===================================================\n');

    const page = await newDesktopPage(browser);
    await gotoContactPageWithCalendar(page);
    await initSlotPool(page, SLOT_COUNT);
    await page.close();
  });

  for (let i = 0; i < SLOT_COUNT; i++) {
    test(`books distinct slot #${i + 1}`, async ({
      browser,
      calendlyDatePage,
      calendlyTimePage,
      calendlyDetailsPage,
      confirmationPage,
    }) => {
      // A booking (select months + book + cancel on a second page) does far
      // more than a default 30s test allows.
      test.setTimeout(3 * 60_000);

      if (BOOKING_CASE_ID_START !== undefined) qase.id(BOOKING_CASE_ID_START + i);

      const bookingId = randomUUID();
      const name = getBookingName();
      const email = generateUniqueBookingEmail();
      const note = getBookingNote();

      // Claim + select the next still-live slot (verified down to the time,
      // not just the day). Leaves the page on the "Enter Details" step.
      const slot = await selectLiveAvailableSlot(calendlyDatePage, calendlyTimePage);
      console.log(`[${test.info().title}] booking ${slot.dayLabel} @ ${slot.time} as ${email}`);

      await calendlyDetailsPage.fillName(name);
      await calendlyDetailsPage.fillEmail(email);
      // Third identifier: the free-text note also states this is an automated
      // test that will auto-cancel, so the booking reads as a test in the
      // event body too, not just the name/email.
      await calendlyDetailsPage.fillNotes(note);

      // PENDING-FIRST: record the human-identifiable trail (day/time/email)
      // BEFORE the irreversible "Schedule Event" click. If anything dies after
      // the click, cleanup-bookings still reports this loudly — no silent
      // leaked booking, even without a cancel URL yet.
      await recordPendingBooking({
        id: bookingId,
        testTitle: test.info().title,
        dayLabel: slot.dayLabel,
        time: slot.time,
        email,
        createdAt: new Date().toISOString(),
      });

      await calendlyDetailsPage.confirmBooking();

      // Enrich the same entry with the cancel URL as soon as the confirmation
      // page renders (getCancelUrl auto-waits for the cancel link), BEFORE the
      // strict UNVERIFIED text assertion below — so an assertion failure still
      // leaves a programmatically cancellable entry, not a leak.
      const cancelUrl = await confirmationPage.getCancelUrl();
      await resolveBooking(bookingId, cancelUrl);

      // UNVERIFIED: exact confirmation copy not yet confirmed against this
      // Calendly account. Confirm this text for real the first time the guard
      // is flipped on, before trusting it in CI.
      await confirmationPage.expectScheduled();

      // Immediate cleanup: cancel what we just booked so the slot returns to
      // the pool instead of permanently consuming it — this is what makes the
      // suite re-runnable rather than a one-shot that exhausts availability.
      await cancelBooking(browser, cancelUrl);
      await removeBooking(bookingId);
    });
  }
});
