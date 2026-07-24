import type { FrameLocator, Locator, Page } from '@playwright/test';
import { clickAndWaitForAvailability } from '../utils/browser.ts';
import { DAY_INTERACTION_TIMEOUT_MS } from '../data/config.ts';

/**
 * Wraps the "Select a Day" calendar grid inside the Calendly iframe. Days are
 * exposed as fully-labeled accessible buttons — e.g. a button named
 * "Monday, July 20, 2026 - Times available" vs. a disabled one named
 * "...- No times available" — confirmed live via an accessibility snapshot,
 * so behaviour here is driven entirely by accessible name, never CSS classes
 * or nth-child position.
 *
 * Static locators are declared once in the constructor. A specific day button
 * is parameterized by its accessible name (runtime data), so it can't be a
 * constructor property — `dayButton(label)` is a locator factory instead.
 *
 * Holds `page` (not just the frame) because month navigation must wait for the
 * new month's availability XHR, which is a page-level response — see
 * clickAndWaitForAvailability.
 */
export class CalendlyDatePage {
  /** All currently-bookable ("Times available") day buttons in the shown month. */
  private readonly availableDays: Locator;
  /** Calendly's live-region that updates to "Times for <day>..." once a day's slots load. */
  private readonly timesLoadedStatus: Locator;
  /** The month heading, e.g. "July 2026". */
  private readonly monthHeading: Locator;
  private readonly nextMonthButton: Locator;

  constructor(
    private readonly page: Page,
    private readonly frame: FrameLocator
  ) {
    this.availableDays = frame.getByRole('button', { name: /Times available/ });
    this.timesLoadedStatus = frame.getByRole('status').filter({ hasText: /Times for/ });
    this.monthHeading = frame.getByText(/^[A-Z][a-z]+ \d{4}$/);
    this.nextMonthButton = frame.getByRole('button', { name: 'Go to next month' });
  }

  /** Locator for one specific day button by exact accessible name (parameterized — not a constructor property). */
  private dayButton(dayLabel: string): Locator {
    return this.frame.getByRole('button', { name: dayLabel, exact: true });
  }

  /** Accessible names of every currently bookable day in the displayed month. */
  async availableDayLabels(): Promise<string[]> {
    const labels = await this.availableDays.evaluateAll((elements) =>
      elements.map((el) => el.getAttribute('aria-label'))
    );
    return labels.filter((label): label is string => label !== null);
  }

  /**
   * Selects a day by its exact accessible name and waits for the time list to
   * update. Explicit, CI-aware timeouts on both steps rather than the ambient
   * default: the equivalent click during enumeration was observed to hang
   * indefinitely without one (see utils/slotEnumeration.ts).
   */
  async selectDay(dayLabel: string): Promise<void> {
    await this.dayButton(dayLabel).click({ timeout: DAY_INTERACTION_TIMEOUT_MS });
    await this.timesLoadedStatus.waitFor({ state: 'visible', timeout: DAY_INTERACTION_TIMEOUT_MS });
  }

  /** True if a day with this exact label is currently shown and still bookable (not yet taken by someone else). */
  async isDayAvailable(dayLabel: string): Promise<boolean> {
    const button = this.dayButton(dayLabel);
    if ((await button.count()) === 0) return false;
    return button.isEnabled();
  }

  async currentMonthLabel(): Promise<string> {
    const text = await this.monthHeading.first().textContent();
    if (!text) throw new Error('Could not read the currently displayed month from the Calendly calendar.');
    return text;
  }

  /** Clicks "Go to next month" until the given month is displayed. Throws if the calendar runs out of months first. */
  async navigateToMonth(monthLabel: string, maxMonthsToTry = 24): Promise<void> {
    for (let attempt = 0; attempt < maxMonthsToTry; attempt++) {
      if ((await this.currentMonthLabel()) === monthLabel) return;

      if (await this.nextMonthButton.isDisabled()) {
        throw new Error(`Could not navigate to month "${monthLabel}": calendar has no further months to show.`);
      }
      await clickAndWaitForAvailability(this.page, this.frame, this.nextMonthButton);
    }
    throw new Error(`Could not navigate to month "${monthLabel}" within ${maxMonthsToTry} months.`);
  }
}
