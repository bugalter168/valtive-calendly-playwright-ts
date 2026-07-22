/**
 * Standalone, read-only diagnostic: walks Calendly's full rolling availability
 * window and reports how many distinct bookable slots exist right now.
 *
 * Run with: node scripts/enumerate-slots.ts
 * (Node 24's native TypeScript + top-level-await support runs this directly.)
 */
import { chromium } from '@playwright/test';
import { enumerateAvailableSlots } from '../utils/slotEnumeration.ts';
import { newDesktopPage, gotoContactPageWithCalendar } from '../utils/browser.ts';

const browser = await chromium.launch({ headless: true });
const page = await newDesktopPage(browser);
await gotoContactPageWithCalendar(page);

const slots = await enumerateAvailableSlots(page);
await browser.close();

const byMonth = new Map<string, number>();
for (const slot of slots) {
  byMonth.set(slot.monthLabel, (byMonth.get(slot.monthLabel) ?? 0) + 1);
}

console.log(`Total distinct bookable slots found: ${slots.length}\n`);
console.log('By month:');
for (const [month, count] of byMonth) {
  console.log(`  ${month}: ${count}`);
}
console.log();
console.log(
  slots.length >= 40
    ? 'OK: at least 40 distinct slots are available right now.'
    : `WARNING: only ${slots.length} slots available — fewer than the 40 the suite needs.`
);
