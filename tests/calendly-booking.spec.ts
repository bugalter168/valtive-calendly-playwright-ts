import { randomUUID } from 'node:crypto';
import { qase } from 'playwright-qase-reporter';
import { test, expect } from '../fixtures/index.ts';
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
import { newDesktopPage, gotoContactPageWithCalendar, returnToCalendar } from '../utils/browser.ts';
import { timed } from '../utils/timing.ts';

/**
 * Drives the real contact-page → Calendly flow and books 40 DISTINCT time
 * slots — but stops at the filled, ready-to-submit "Enter Details" form
 * without clicking "Schedule Event".
 *
 * Why not finalize: clicking "Schedule Event" from an automated session
 * triggers Calendly's reCAPTCHA ("Confirm you're human"), verified live. No
 * automated session can pass it — per Calendly staff there is no admin setting
 * to disable it, and it triggers automatically after ~2-3 bookings per IP per
 * hour. So the "You are scheduled" assertion is unreachable via automation; it
 * is preserved in the skipped finalize test at the bottom.
 *
 * Consequence: the suite creates NO bookings and sends NO emails — fully
 * side-effect-free, so all 40 distinct-slot tests run unconditionally (no
 * LIVE_BOOKING guard needed).
 */
const SLOT_COUNT = Number(process.env.BOOKING_SLOT_COUNT ?? 40);

// Set to the Qase case ID of "…slot #1" once you've created matching cases;
// test i maps to BOOKING_CASE_ID_START + i. Unset is fine — Qase auto-creates
// a case per test title on first report. See README "Qase reporting".
const BOOKING_CASE_ID_START = process.env.QASE_BOOKING_CASE_ID_START
  ? Number(process.env.QASE_BOOKING_CASE_ID_START)
  : undefined;

test.describe('Calendly booking flow (40 distinct slots, ready-to-submit; no finalize)', () => {
  // retries: 0 for this suite specifically (overrides CI's global retries: 2).
  // A retry re-runs the test body, which selects a fresh slot (the failed one
  // is already recorded as used) — so a retry consumes an extra slot and adds
  // noise, without adding resilience: transient blips are already recovered
  // from far more cheaply *inside* the flow (selectTime/readTimesForDay retry
  // their own clicks; waitForCalendlyCalendar and waitForDetailsForm click
  // through Calendly's "Try Again" dialog).
  test.describe.configure({ retries: 0 });

  // Each test reuses ONE shared page (worker-scoped, see fixtures/index.ts),
  // loaded once instead of 40 times. This returns it to the calendar from
  // wherever the previous test left it (usually the filled "Enter Details"
  // form) — ~1s vs a ~10-13s full reload. On the very first test the shared
  // page was just navigated, so this is a near-instant no-op.
  test.beforeEach(async ({ sharedCalendlyPage, sharedCalendlyFrame }) => {
    await timed('beforeEach: returnToCalendar', () => returnToCalendar(sharedCalendlyPage, sharedCalendlyFrame));
  });

  test.beforeAll(async ({ browser }) => {
    // No test.setTimeout() here — playwright.config.ts's `timeout` (CI-aware,
    // see data/config.ts) is the single source of truth. An in-body override
    // here previously silently won over the config value at a smaller,
    // non-CI-aware number, which is why a beforeAll failure once reported
    // "120000ms exceeded" instead of the config's timeout.

    // Print the identity every form-fill will carry, up front.
    const identity = describeBookingIdentity();
    console.log('\n=== BOOKING FORM IDENTITY (filled, never submitted) ===');
    console.log(`  Name : ${identity.name}`);
    console.log(`  Email: ${identity.emailPattern}   (<n> increments per test)`);
    console.log(`  Note : ${identity.note}`);
    console.log('=======================================================\n');

    const page = await newDesktopPage(browser);
    await timed('beforeAll: gotoContactPageWithCalendar', async () => {
      await gotoContactPageWithCalendar(page);
    });
    await timed('beforeAll: initSlotPool (enumeration)', () => initSlotPool(page, SLOT_COUNT));
    await page.close();
  });

  for (let i = 0; i < SLOT_COUNT; i++) {
    test(`fills distinct slot #${i + 1} to a ready-to-submit form`, async ({
      calendlyDatePage,
      calendlyTimePage,
      calendlyDetailsPage,
    }) => {
      // No test.setTimeout() here either — see the beforeAll comment above.
      if (BOOKING_CASE_ID_START !== undefined) qase.id(BOOKING_CASE_ID_START + i);

      const slotNo = `slot#${i + 1}`;
      const perTestStart = Date.now();
      const name = getBookingName();
      const email = generateUniqueBookingEmail();
      const note = getBookingNote();

      // Claim + select the next still-live slot (verified down to the time,
      // not just the day). Leaves the page on the "Enter Details" step.
      // (Navigation to the page happened in the `page` fixture — timed there.)
      const slot = await timed(`${slotNo} selectLiveAvailableSlot`, () =>
        selectLiveAvailableSlot(calendlyDatePage, calendlyTimePage)
      );
      console.log(`[${test.info().title}] ${slot.dayLabel} @ ${slot.time} as ${email}`);

      await timed(`${slotNo} fill-form`, async () => {
        await calendlyDetailsPage.fillName(name);
        await calendlyDetailsPage.fillEmail(email);
        await calendlyDetailsPage.fillNotes(note);
      });

      // Furthest a side-effect-free run can go: assert the form is filled and
      // submittable. We deliberately DO NOT click "Schedule Event" (reCAPTCHA
      // — see the describe doc and the skipped finalize test), so no booking is
      // created and no email is sent.
      await timed(`${slotNo} assert ready-to-submit`, async () => {
        await expect(calendlyDetailsPage.nameInput).toHaveValue(name);
        await expect(calendlyDetailsPage.emailInput).toHaveValue(email);
        await expect(calendlyDetailsPage.notesInput).toHaveValue(note);
        await expect(calendlyDetailsPage.scheduleButton).toBeEnabled();
      });
      console.log(`[t] ${slotNo} TOTAL (excl. page-fixture nav): ${Date.now() - perTestStart}ms`);
    });
  }

  /**
   * Kept for documentation and for the day finalization becomes possible (e.g.
   * a Calendly config without the human-verification gate). SKIPPED
   * unconditionally, but NOT silently: the `annotation` below surfaces the
   * blocker — and exactly what's needed to lift it — in the HTML report and CI
   * output, so it reads as a known, escalated external gate rather than a
   * forgotten test. Clicking "Schedule Event" triggers a reCAPTCHA no automated
   * session can pass, so "You are scheduled" is unreachable here. This preserves
   * the required confirmation assertions and the full book-then-cancel
   * round-trip (pending-first ledger + teardown) in code.
   *
   * Static `test.skip(title, details, body)` — not an in-body `test.skip(true)`
   * — on purpose: the body never runs, so the worker-scoped shared page is
   * never set up for a test that only skips (no wasted ~8s load), while the
   * annotation still attaches at collection time and shows in reports.
   */
  test.skip(
    'completes the booking and shows "You are scheduled" — blocked by Calendly reCAPTCHA',
    {
      annotation: {
        type: 'blocked-external',
        description:
          'Calendly reCAPTCHA gates "Schedule Event"; no automated session can pass it, so ' +
          '"You are scheduled" is unreachable under test. TO UNBLOCK (needs the team): a Calendly ' +
          'environment with human-verification disabled — e.g. a dedicated test event type / sandbox — ' +
          'or a mocked verification endpoint. Raised for a testing sandbox; see README ' +
          '"Why the suite doesn\'t finalize (reCAPTCHA)".',
      },
    },
    async ({ browser, calendlyDatePage, calendlyTimePage, calendlyDetailsPage, confirmationPage }) => {
    const name = getBookingName();
    const email = generateUniqueBookingEmail();
    const note = getBookingNote();

    const slot = await selectLiveAvailableSlot(calendlyDatePage, calendlyTimePage);
    await calendlyDetailsPage.fillName(name);
    await calendlyDetailsPage.fillEmail(email);
    await calendlyDetailsPage.fillNotes(note);

    // Pending-first: record the human-identifiable trail BEFORE the
    // irreversible click, so an interrupted finalize never leaks silently.
    const bookingId = randomUUID();
    await recordPendingBooking({
      id: bookingId,
      testTitle: test.info().title,
      dayLabel: slot.dayLabel,
      time: slot.time,
      email,
      createdAt: new Date().toISOString(),
    });

    // This is exactly where Calendly's reCAPTCHA appears; the flow never
    // proceeds past it under automation.
    await calendlyDetailsPage.confirmBooking();

    const cancelUrl = await confirmationPage.getCancelUrl();
    await resolveBooking(bookingId, cancelUrl);

    await expect(confirmationPage.scheduledHeading).toBeVisible();
    await expect(confirmationPage.invitationText).toBeVisible();

    await cancelBooking(browser, cancelUrl);
    await removeBooking(bookingId);
  });
});
