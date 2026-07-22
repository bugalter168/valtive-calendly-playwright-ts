import { test } from '@playwright/test';
import { CONTACT_PAGE_URL } from '../data/config.ts';

/**
 * Seed file for the playwright-test-generator agent (see
 * .claude/agents/playwright-test-generator.md, wired up by `playwright
 * init-agents`). When generating a new scenario against /contact-valtive/,
 * point the generator at this file so it starts from the real page instead
 * of a blank tab — see README "Test agents workflow" for why this project's
 * existing specs were hand-authored against verified recon rather than
 * generated interactively.
 */
test.describe('Seed', () => {
  test('seed', async ({ page }) => {
    await page.goto(CONTACT_PAGE_URL, { waitUntil: 'load' });
  });
});
