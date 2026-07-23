import { defineConfig, devices } from "@playwright/test";
import { DESKTOP_VIEWPORT, TIMEZONE_ID, TEST_TIMEOUT_MS } from "./data/config.ts";

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
import dotenv from "dotenv";
dotenv.config();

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
  testDir: "./tests",
  /*
   * Default is 30s per test, which is NOT enough headroom against a real,
   * occasionally-slow third-party site — confirmed live: a fixture's
   * page.goto() blew the 30s default ("Test timeout of 30000ms exceeded while
   * setting up 'page'") while valtive.io was just being slow that moment.
   * Critically, an in-body `test.setTimeout(...)` call does NOT help this
   * failure mode: fixtures resolve BEFORE the test body runs, so a timeout
   * during fixture setup fires before the test's own setTimeout call is ever
   * reached. The global config timeout is the only thing that covers fixture
   * setup, so it's the single source of truth here — the spec file no longer
   * has its own `test.setTimeout()` calls, which were silently overriding
   * this with a smaller, non-CI-aware value (confirmed live: a beforeAll
   * failure reported "120000ms exceeded", matching the old in-body override,
   * not this config value). See data/config.ts for why CI gets roughly double.
   */
  timeout: TEST_TIMEOUT_MS,
  /*
   * fullyParallel is intentionally OFF, and workers is pinned to 1.
   *
   * The booking suite hands each of its 40 tests a DISTINCT slot. Playwright
   * can replace a crashed worker with a fresh process mid-run even with
   * workers=1 (confirmed live: a fixture timeout took the worker down, and
   * the replacement's in-memory state started empty and re-selected a slot
   * the dead worker had already used) — so distinctness bookkeeping can't be
   * purely in-memory even under a single worker; see utils/slotAllocator.ts
   * for how it survives a restart. workers=1 still matters because that
   * bookkeeping isn't lock-guarded against TRUE concurrent access — it's
   * restart-safe, not concurrency-safe — and there's no real gain from adding
   * that on a ~weekly suite.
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
   * Runs once per invocation, before any worker starts — see global-setup.ts.
   * Resets the booking suite's used-slots record for a fresh run without
   * being wiped by a mid-run worker restart.
   */
  globalSetup: "./global-setup.ts",
  /*
   * Runs once, after every worker finishes — enforces the "distinct slots"
   * requirement exactly once for the whole invocation. See global-teardown.ts
   * for why this replaced an earlier test.afterAll-based version (that hook
   * reruns once per worker process, which produced false failures).
   */
  globalTeardown: "./global-teardown.ts",
  /*
   * Reporters to use. See https://playwright.dev/docs/test-reporters
   *
   * playwright-qase-reporter mode defaults to 'off' so local runs never try
   * to talk to Qase without credentials. Set QASE_MODE=testops (alongside
   * QASE_TESTOPS_API_TOKEN and QASE_TESTOPS_PROJECT) to push results — see
   * README "Qase reporting" for the exact secrets needed in CI.
   */
  reporter: [
    ["html"],
    [
      "playwright-qase-reporter",
      {
        mode: process.env.QASE_MODE ?? "off",
        debug: false,
        testops: {
          api: {
            token: process.env.QASE_TESTOPS_API_TOKEN,
          },
          project: process.env.QASE_TESTOPS_PROJECT,
          uploadAttachments: true,
          run: {
            title: "Valtive Calendly booking suite",
            complete: true,
          },
        },
      },
    ],
  ],
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: "on-first-retry",

    /*
     * Pin the browser timezone so Calendly's slot times and availability
     * window are deterministic across machines/CI (see data/config.ts). Safe
     * in top-level `use`: the device descriptors above don't set timezoneId,
     * so nothing clobbers it — unlike viewport, which they do define.
     */
    timezoneId: TIMEZONE_ID,
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: DESKTOP_VIEWPORT },
    },

    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"], viewport: DESKTOP_VIEWPORT },
    },

    {
      name: "webkit",
      use: { ...devices["Desktop Safari"], viewport: DESKTOP_VIEWPORT },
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
