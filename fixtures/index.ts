import { test as base, type FrameLocator, type Page } from '@playwright/test';
import { ContactFormPage } from '../pages/ContactFormPage.ts';
import { CalendlyDatePage } from '../pages/CalendlyDatePage.ts';
import { CalendlyTimePage } from '../pages/CalendlyTimePage.ts';
import { CalendlyDetailsPage } from '../pages/CalendlyDetailsPage.ts';
import { ConfirmationPage } from '../pages/ConfirmationPage.ts';
import { getCalendlyFrame, gotoContactPageWithCalendar, newDesktopPage } from '../utils/browser.ts';
import { timed } from '../utils/timing.ts';

/**
 * Test-scoped fixtures — one fresh instance per test.
 */
interface TestFixtures {
  contactFormPage: ContactFormPage;
}

/**
 * Worker-scoped fixtures — created ONCE per worker process and reused by every
 * test in that worker.
 *
 * This is the fix for "40 heavy page navigations": the booking suite loads
 * valtive.io + the Calendly widget (~10-13s) exactly once per worker on
 * `sharedCalendlyPage`, and each slot-test returns to the calendar (~1s, see
 * returnToCalendar) instead of reloading. The Calendly page objects wrap that
 * one shared page, so they're worker-scoped too.
 *
 * The contact-form test does NOT use these — it keeps the test-scoped `page`
 * below (its own fresh, isolated page), so the two suites don't share state.
 */
interface WorkerFixtures {
  sharedCalendlyPage: Page;
  sharedCalendlyFrame: FrameLocator;
  calendlyDatePage: CalendlyDatePage;
  calendlyTimePage: CalendlyTimePage;
  calendlyDetailsPage: CalendlyDetailsPage;
  confirmationPage: ConfirmationPage;
}

/**
 * Playwright fixtures vs. pytest fixtures: pytest auto-injects any fixture
 * whose NAME matches a test function's parameter, resolved from conftest.py by
 * magic name-matching. Playwright has no such magic — `test.extend()` returns a
 * *new* `test` object with these fixtures merged in, and every spec file must
 * import THIS `test` (not the base one from '@playwright/test') to get them.
 *
 * The second type parameter to `extend` is the WORKER-scoped fixture set; each
 * worker fixture is declared as `[fn, { scope: 'worker' }]`.
 */
export const test = base.extend<TestFixtures, WorkerFixtures>({
  // --- Worker-scoped: one shared, pre-navigated Calendly page per worker. ---
  sharedCalendlyPage: [
    async ({ browser }, use) => {
      const page = await newDesktopPage(browser);
      await timed('worker: initial shared-page load', async () => {
        await gotoContactPageWithCalendar(page);
      });
      await use(page);
      await page.close();
    },
    { scope: 'worker' },
  ],

  sharedCalendlyFrame: [
    async ({ sharedCalendlyPage }, use) => {
      await use(getCalendlyFrame(sharedCalendlyPage));
    },
    { scope: 'worker' },
  ],

  calendlyDatePage: [
    async ({ sharedCalendlyPage, sharedCalendlyFrame }, use) => {
      await use(new CalendlyDatePage(sharedCalendlyPage, sharedCalendlyFrame));
    },
    { scope: 'worker' },
  ],

  calendlyTimePage: [
    async ({ sharedCalendlyFrame }, use) => {
      await use(new CalendlyTimePage(sharedCalendlyFrame));
    },
    { scope: 'worker' },
  ],

  calendlyDetailsPage: [
    async ({ sharedCalendlyFrame }, use) => {
      await use(new CalendlyDetailsPage(sharedCalendlyFrame));
    },
    { scope: 'worker' },
  ],

  confirmationPage: [
    async ({ sharedCalendlyFrame }, use) => {
      await use(new ConfirmationPage(sharedCalendlyFrame));
    },
    { scope: 'worker' },
  ],

  // --- Test-scoped: fresh, isolated page for the contact-form suite. ---
  contactFormPage: async ({ page }, use) => {
    await gotoContactPageWithCalendar(page);
    await use(new ContactFormPage(page));
  },
});

export { expect } from '@playwright/test';
