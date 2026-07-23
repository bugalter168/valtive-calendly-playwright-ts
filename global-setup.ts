import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';

/**
 * Runs exactly once per `npx playwright test` invocation, in the main
 * process, before any worker starts — unlike `test.beforeAll`, which reruns
 * every time Playwright replaces a crashed worker mid-run (confirmed live,
 * see utils/slotAllocator.ts). That distinction is exactly why this file
 * exists: clearing the used-slots record inside `beforeAll` would erase the
 * record of what an earlier, now-dead worker's completed tests already used,
 * letting the replacement worker reselect the same slots. Clearing it here
 * instead means it resets once per fresh run and survives any number of
 * mid-run worker restarts.
 *
 * Deliberately narrow: removes only used-slots.json, not the whole
 * .booking-ledger directory — pending-cancellations.json is meant to survive
 * BETWEEN runs (it's how a leaked booking from an earlier, interrupted run
 * gets found later), so wiping it at the start of an unrelated run would
 * destroy that trail.
 */
export default function globalSetup(): void {
  const usedSlotsFile = path.join(process.cwd(), '.booking-ledger', 'used-slots.json');
  if (existsSync(usedSlotsFile)) {
    rmSync(usedSlotsFile);
  }
}
