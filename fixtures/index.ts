import { test as base, type FrameLocator } from '@playwright/test';
import { ContactFormPage } from '../pages/ContactFormPage.ts';
import { CalendlyDatePage } from '../pages/CalendlyDatePage.ts';
import { CalendlyTimePage } from '../pages/CalendlyTimePage.ts';
import { CalendlyDetailsPage } from '../pages/CalendlyDetailsPage.ts';
import { ConfirmationPage } from '../pages/ConfirmationPage.ts';
import { getCalendlyFrame, gotoContactPageWithCalendar } from '../utils/browser.ts';
import { timed } from '../utils/timing.ts';

interface Fixtures {
  contactFormPage: ContactFormPage;
  calendlyFrame: FrameLocator;
  calendlyDatePage: CalendlyDatePage;
  calendlyTimePage: CalendlyTimePage;
  calendlyDetailsPage: CalendlyDetailsPage;
  confirmationPage: ConfirmationPage;
}

/**
 * Playwright fixtures vs. pytest fixtures: pytest auto-injects any fixture
 * whose NAME matches a test function's parameter, resolved from conftest.py
 * by magic name-matching. Playwright has no such magic — `test.extend()`
 * below returns a *new* `test` object with these fixtures merged in, and every
 * spec file must import THIS `test` (not the base one from '@playwright/test')
 * to get them. Forgetting that import is the single most common mistake:
 * you'd fall back to the base `test`, page objects would be `undefined`, and
 * you'd get a runtime error, not a collection-time one like pytest gives you.
 *
 * Redefining `page` here (depending on the built-in `page` fixture to build a
 * new one) is also a Playwright idiom with no direct pytest-fixture parallel:
 * every spec's `page` now already starts on CONTACT_PAGE_URL, so no spec
 * needs its own `page.goto(...)` boilerplate.
 */
export const test = base.extend<Fixtures>({
  page: async ({ page }, use) => {
    // Navigate AND wait for Calendly availability to load — not just the grid.
    // Reading day buttons before the availability XHR lands sees every day as
    // "No times available" (a false-empty calendar).
    //
    // Timed because this runs ONCE PER TEST (fresh page per test), so on a slow
    // site it can dominate the whole run — 15 tests × a slow page load is a
    // prime suspect for the CI blow-up.
    await timed('page-fixture: navigate + await Calendly availability', async () => {
      await gotoContactPageWithCalendar(page);
    });
    await use(page);
  },

  contactFormPage: async ({ page }, use) => {
    await use(new ContactFormPage(page));
  },

  calendlyFrame: async ({ page }, use) => {
    // Availability already loaded by the `page` fixture above; this just hands
    // out the frame handle.
    await use(getCalendlyFrame(page));
  },

  calendlyDatePage: async ({ page, calendlyFrame }, use) => {
    await use(new CalendlyDatePage(page, calendlyFrame));
  },

  calendlyTimePage: async ({ calendlyFrame }, use) => {
    await use(new CalendlyTimePage(calendlyFrame));
  },

  calendlyDetailsPage: async ({ calendlyFrame }, use) => {
    await use(new CalendlyDetailsPage(calendlyFrame));
  },

  confirmationPage: async ({ calendlyFrame }, use) => {
    await use(new ConfirmationPage(calendlyFrame));
  },
});

export { expect } from '@playwright/test';
