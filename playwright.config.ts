import { defineConfig, devices } from '@playwright/test';
import { DESKTOP_VIEWPORT } from './data/config.ts';

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// import dotenv from 'dotenv';
// import path from 'path';
// dotenv.config({ path: path.resolve(__dirname, '.env') });

/*
 * DESKTOP_VIEWPORT (see data/config.ts) is applied per-project below, not
 * just in the top-level `use`: `devices['Desktop Chrome']` etc. carry their
 * own `viewport` key, and project-level `use` wins over top-level `use` for
 * keys both define — a top-level-only override would silently get clobbered
 * back to 1280x720.
 */

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './tests',
  /*
   * fullyParallel is intentionally OFF, and workers is pinned to 1.
   *
   * The booking suite books a live Calendly calendar we don't own and can't
   * shard — 40 tests mutating one shared, external resource. Running them
   * concurrently would mean multiple bookings racing over the same finite,
   * shifting slot pool. Serial execution removes that contention entirely
   * (and let us delete the file-lock + fallback-reservation machinery that
   * only existed to survive it). The parallelism upside — a few minutes on a
   * ~once-a-day suite — isn't worth reintroducing that risk.
   *
   * This is THE source of truth for worker count: CI runs plain
   * `npx playwright test` with no --workers override, so it inherits this.
   */
  fullyParallel: false,
  workers: 1,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /*
   * Reporters to use. See https://playwright.dev/docs/test-reporters
   *
   * playwright-qase-reporter mode defaults to 'off' so local runs never try
   * to talk to Qase without credentials. Set QASE_MODE=testops (alongside
   * QASE_TESTOPS_API_TOKEN and QASE_TESTOPS_PROJECT) to push results — see
   * README "Qase reporting" for the exact secrets needed in CI.
   */
  reporter: [
    ['html'],
    [
      'playwright-qase-reporter',
      {
        mode: process.env.QASE_MODE ?? 'off',
        debug: false,
        testops: {
          api: {
            token: process.env.QASE_TESTOPS_API_TOKEN,
          },
          project: process.env.QASE_TESTOPS_PROJECT,
          uploadAttachments: true,
          run: {
            title: 'Valtive Calendly booking suite',
            complete: true,
          },
        },
      },
    ],
  ],
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: DESKTOP_VIEWPORT },
    },

    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'], viewport: DESKTOP_VIEWPORT },
    },

    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'], viewport: DESKTOP_VIEWPORT },
    },

    /* Test against mobile viewports. */
    // {
    //   name: 'Mobile Chrome',
    //   use: { ...devices['Pixel 5'] },
    // },
    // {
    //   name: 'Mobile Safari',
    //   use: { ...devices['iPhone 12'] },
    // },

    /* Test against branded browsers. */
    // {
    //   name: 'Microsoft Edge',
    //   use: { ...devices['Desktop Edge'], channel: 'msedge' },
    // },
    // {
    //   name: 'Google Chrome',
    //   use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    // },
  ],

  /* Run your local dev server before starting the tests */
  // webServer: {
  //   command: 'npm run start',
  //   url: 'http://localhost:3000',
  //   reuseExistingServer: !process.env.CI,
  // },
});
