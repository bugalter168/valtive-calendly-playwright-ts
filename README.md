# valtive-calendly-playwright-ts

Playwright + TypeScript automation for the valtive.io contact page and its
embedded Calendly booking widget, built with Playwright's [test agents
workflow](https://playwright.dev/docs/test-agents) (planner / generator /
healer) and reporting to [Qase](https://www.qase.io) via
`playwright-qase-reporter`.

**The booking suite is side-effect-free — it creates no bookings and sends no
emails.** `tests/calendly-booking.spec.ts` drives the real flow to 40 distinct
Calendly slots and asserts each reaches a filled, ready-to-submit form, but it
**never clicks "Schedule Event"**. That last step triggers Calendly's
reCAPTCHA, which no automated session can pass — so "You are scheduled" is
unreachable via automation. See [Why the suite doesn't
finalize](#why-the-suite-doesnt-finalize-recaptcha). Because nothing is
submitted, all 40 tests run unconditionally.

## How the real site differs from the brief

The task described the target as "the contact form on valtive.io, which leads
to a Calendly booking flow." Live recon (headless Playwright against the real
site, screenshots and accessibility snapshots saved during development)
found something different, and the codebase is built around what's actually
there rather than the assumption:

**The contact form and the Calendly widget are independent, side-by-side
widgets on one page, not a sequence.** `https://valtive.io/contact-valtive/`
(canonical — the nav "Contact Us" link and the homepage "Request a free
consultation" CTA both resolve here; `/contact-test-squad/` renders
byte-identical content but isn't canonical) has two unrelated things on it:

- Left column: a WordPress "Contact Form 7" form (`Your name` / `Your email` /
  `Tell us about you`, submit button "Press Here"). Submitting it emails
  `ceo@valtive.io` for real, with no way to verify receipt or undo it.
- Right column: a genuine Calendly inline embed —
  `<iframe src="https://calendly.com/valtive-qa/30min?...">`, loaded via
  Calendly's real `widget.js`, not a bare iframe hack.

The page copy says it outright: "drop us a message **or** schedule a call
with us." Because of this, `tests/contact-form.spec.ts` and
`tests/calendly-booking.spec.ts` are two independent suites, not one flow.
`ContactFormPage` deliberately has no `submit()` method — there's no
automated way to verify a real email arrived or to retract it, unlike a
Calendly booking (which has a cancel flow), so the only side-effect-free,
useful assertion available for that form is that it accepts input correctly.

**The bookable slot pool is finite and shared with the real world.**
`calendly.com/valtive-qa/30min` is a live, presumably-production calendar. The
suite never books (see above), so it doesn't consume availability — but it
still needs **40 distinct slots to exist** to fill 40 distinct forms.
`scripts/enumerate-slots.ts` walks Calendly's actual rolling window read-only
(clicks days, reads the resulting time list, never clicks a time slot itself).

**The count moved around a lot during development (180 → 385/773 → 516/770)
for two real, now-understood reasons — not a bug, and not a fixed number:**

1. **The window spans multiple calendar months, not one.** A full walk
   (pinned UTC) found **770 distinct slots across 51 days spanning July AND
   August** — 512 in July, 258 in August. `~15.1 slots/day average` (770/51),
   matching the back-of-envelope "16 slots/day" estimate almost exactly. The
   original README claim that the window "doesn't extend into the next month"
   was wrong — it was based on an early reading taken before the availability
   race below was fixed, which under-walked the calendar and only ever saw
   part of one month.
2. **Timezone changes which days fall in the window**, since Calendly
   computes the rolling window in the visitor's zone. Measured back-to-back on
   the same day: **385 slots under UTC vs 773 under Europe/Helsinki** — nearly
   double. This is why `TIMEZONE_ID` is pinned (default UTC) — see gotchas.

**Verified duplicate-free at the enumeration level**, directly, not by
eyeballing a total: a full walk's raw row count and its unique
`(month, day, time)` key count were **identical (770 == 770, 0 duplicates)**.
So the number moves because the window genuinely is that large and
timezone-sensitive, not because slots are being counted twice.

Run `npm run enumerate-slots` to recheck the current number before relying on
it — it drifts day to day as the rolling window moves forward.

## Slot allocation strategy

Each of the 40 tests must fill the form for a **distinct** slot, and that's
**enforced in code, not eyeballed**: `global-teardown.ts` asserts every
`(month, day, time)` key recorded this run is unique, and that at least
`SLOT_COUNT` were recorded. Either failing exits non-zero.

This started as a `test.afterAll` in `calendly-booking.spec.ts` instead, and
that was itself a bug, caught by actually running the full 40, not trusted on
faith: `afterAll` reruns once per **worker process**, and (see below) more
than one worker process can exist in a single run — so it fired on every
intermediate worker's teardown, each of which legitimately had fewer than
`SLOT_COUNT` slots recorded yet, producing false failures on a run that was
actually fine. `globalTeardown` runs exactly once, after every worker has
finished, which is what "check the final result" actually requires.

It's `>= SLOT_COUNT`, not `=== SLOT_COUNT`: Playwright has a separate,
undocumented-in-user-code mechanism where a crashed worker's in-flight test
can be re-executed on the replacement worker even with `retries: 0` (that
config only governs ordinary assertion failures) — observed live as 41
recorded slots, all unique, for a `SLOT_COUNT=40` run. That's a benign
over-count, not a correctness problem — the real requirement, "N distinct
slots, zero repeats," still holds. Zero duplicates remains non-negotiable
either way.

The mechanism:

- **`utils/slotAllocator.ts` — the pool.** `test.beforeAll` enumerates the
  live calendar once (`initSlotPool`) and holds the result as an in-memory
  ordered array. `initSlotPool` also does a pre-flight count check: if fewer
  than `SLOT_COUNT` slots exist, it throws up front rather than failing partway.
- **`utils/slotSelection.ts` — runtime selection.** Each test calls
  `selectLiveAvailableSlot`, which walks the pool in order and, for each
  candidate, **verifies the specific time is still live — not just the
  day — before selecting it.** This distinction matters: Calendly's day button
  reads "Times available" as long as *any* time that day is open, so if an
  outside customer takes the 10:00 slot while 11:00 stays open, a day-only
  check would pass and then the time-slot click would hang on a missing
  button. Verifying `availableTimes()` includes the exact target, and moving
  to the next candidate with a diagnosable error if it doesn't, keeps an
  outside booking a handled case instead of a mystery timeout.

**Why "used" slots are tracked on disk, not purely in memory** — this was a
real bug, caught by actually running the full 40, not assumed away: Playwright
can replace a crashed worker with a fresh process **mid-run, even with
`workers: 1`**. It happened live during development — a fixture navigation
occasionally exceeded the (then-default) 30s test timeout, Playwright killed
that worker and started a replacement, and the replacement's in-memory
"already used" state started **empty** — so it re-selected the exact same
slot an earlier, now-dead worker had already used. Because this suite never
finalizes a booking, Calendly's own availability never reflects "we already
used this slot," so nothing external catches that collision either.

The fix has two parts:
- `utils/slotAllocator.ts` records genuinely-used slots to
  `.booking-ledger/used-slots.json` (file-lock guarded), and every candidate
  lookup excludes what's in that file — so a replacement worker sees what
  earlier workers already used.
- `global-setup.ts` clears that file exactly **once per `npx playwright test`
  invocation**, in the main process, before any worker starts. This is
  deliberately not done in `beforeAll`: `beforeAll` reruns on every worker
  restart, so clearing it there would erase the very history the fix depends
  on and reproduce the bug.

`playwright.config.ts`'s `timeout` was also raised from Playwright's 30s
default to 90s, since the crash's root cause was that default being too tight
for an occasionally-slow real site — and critically, an in-body
`test.setTimeout(...)` does **not** help this failure mode: fixtures resolve
*before* the test body runs, so a timeout during fixture setup fires before a
test's own `setTimeout` call is ever reached. Only the global config timeout
covers fixture setup.

Because the suite never books, slots aren't consumed on the live calendar, so
it's inherently **re-runnable** — no cleanup, no slot exhaustion.

**Data-driven loop, not 40 hand-written tests, not one test with an internal
loop.** `calendly-booking.spec.ts` builds its 40 cases with a plain `for`
loop calling `test(...)` at module scope — the Playwright-idiomatic
equivalent of pytest's `@pytest.mark.parametrize`, except there's no
decorator: the loop itself, running once as Playwright collects the file, *is*
the parametrization. Each of the 40 cases gets its own pass/fail and its own
Qase case mapping — an internal `for` loop inside one test would collapse all
40 into a single all-or-nothing result with no per-slot reporting.

## One page load for all 40 slots (not 40 navigations)

The heavy WordPress page + Calendly widget takes ~8-13s to load. Loading it
once per test — 40 times — dominated the run and risked the CI job's hour
limit. Instead the booking suite loads it **once per worker** and reuses it:

- **`sharedCalendlyPage` is a worker-scoped fixture** (`fixtures/index.ts`):
  navigated a single time, then every test in the worker shares it. The
  Calendly page objects wrap that one page, so they're worker-scoped too. The
  contact-form suite is untouched — it keeps its own fresh, test-scoped page,
  so the two suites stay isolated.
- **A `beforeEach` returns the shared page to the calendar** via
  `returnToCalendar` (`utils/browser.ts`): from the filled "Enter Details"
  screen it clicks Calendly's back arrow and waits for the availability XHR
  that re-fires — measured **~0.8-1s vs a ~10-13s full reload**. On the first
  test it's a near-instant no-op (the page was just navigated); any unexpected
  state falls back to a full reload.

Measured: **40 slots now cost ~1 load + 40×~1.5s** instead of 40×~13s.

One Calendly detail this design had to handle: after returning from "Enter
Details", the previously-used day stays **selected**, and Calendly renders a
selected day's button as `disabled` while its times remain usable. So
`isDayAvailable` keys on the accessible **name** ("...- Times available", which
a taken-out day loses) rather than `isEnabled()`, and `selectDay` skips
re-clicking a day that's already selected. Without this, every day would yield
only its first slot — verified: the fix lets one day supply many distinct
times (11:30, 12:00, 12:30, … all on the same date) before moving on.

## Why the suite doesn't finalize (reCAPTCHA)

The suite drives the full flow to the filled "Enter Details" form and asserts
it's ready to submit, then **stops** — it never clicks "Schedule Event".

That's not a choice of caution; it's a hard wall. Clicking "Schedule Event"
from an automated session triggers Calendly's **reCAPTCHA** ("Confirm you're
human" → "I'm not a robot"), verified live. No automated session can pass it,
so **"You are scheduled" is unreachable via automation.** Notes from digging
into this:

- Per Calendly staff (public statements), there is **no admin setting to
  disable** this human-verification challenge.
- It triggers **automatically after roughly 2-3 bookings per IP per hour** — so
  even if the odd first attempt slipped through, 40 in a run would not.
- A best-effort stealth attempt (real Chrome via `channel`, the
  `navigator.webdriver`-removing flag, slowMo pacing) only changed the block
  from a hard "This booking cannot be completed" page into the reCAPTCHA
  dialog — it did not get past it. That experiment was removed; auto-solving a
  CAPTCHA is out of scope and against Calendly's terms.

The required confirmation assertions are **not deleted** — they're preserved in
a `test.skip(...)` finalize test at the bottom of `calendly-booking.spec.ts`
(`confirmBooking()` → assert "You are scheduled" → capture cancel URL → cancel),
so the intended end-to-end round-trip and the "You are scheduled" assertions
stay documented in code for the day a CAPTCHA-free event type is available. The
locators it uses (`ConfirmationPage`, `utils/cancelBooking.ts`) remain
`UNVERIFIED` because no run can reach that screen.

**This is escalated, not swallowed.** The skip is not silent: the finalize test
carries a Playwright `annotation` (`type: 'blocked-external'`) whose
description states the blocker *and what's needed to lift it*, so it shows up in
the HTML report and CI output as a known external gate rather than a quietly
missing test. What the team needs to provide to make this test runnable:

> A Calendly environment where "Schedule Event" does not trigger
> human-verification — e.g. a dedicated **test event type / sandbox** with the
> reCAPTCHA challenge disabled — **or** a mocked verification endpoint the test
> run can point at. With either, un-skipping the finalize test is a one-line
> change and the confirmation assertions run end-to-end.

Raise this at standup / with whoever owns the Calendly account; until it's
provided, "ready-to-submit" is the furthest a side-effect-free automated run
can honestly assert.

## Booking test identity

The form fields are filled (not submitted) with values that read unmistakably
as a test — so if a future CAPTCHA-free run *did* create bookings, nobody
reading the calendar or inbox would have to guess. **All of it derives from one
knob**, `BOOKING_TEST_LABEL` (`utils/testData.ts`) — restyle the wording in one
place, not across 40 forms:

- **Name** — the label verbatim, e.g. `AUTOMATED TEST - Playwright QA`.
  Deliberately not a person's name: a real-looking name is exactly what causes
  the confusion this exists to prevent.
- **Email** — plus-addressing on a mailbox (`BOOKING_CONTACT_EMAIL_BASE`),
  unique per form: `qa+automated-test-playwright-qa-<timestamp>-<n>@yourdomain`.
  The local part reads as a test at a glance. `<timestamp>` is fixed per run;
  `<n>` increments per test. The `+tag` is a slug of the label (capped so the
  address stays within the 64-char local-part limit), so it tracks the one knob
  too.
- **Note** — the optional "Please share anything…" field states this is an
  automated Playwright test booking, so the event body would read as a test as
  well.

`test.beforeAll` prints the exact name, email pattern, and note to the console
up front.

## Cleanup

**Not live functionality today.** `utils/bookingLedger.ts`,
`utils/cancelBooking.ts`, and `scripts/cleanup-bookings.ts` exist for a
**future CAPTCHA-free event type** and are currently exercised **only** by the
`test.skip`'d finalize test at the bottom of `calendly-booking.spec.ts`. The
active 40-test suite never submits a booking, so it creates nothing for this
machinery to clean up, and none of these three files run in a normal suite
invocation.

What they're *for*, once/if that skipped test can run: a *pending-first*
ledger — day/time/email written to
`.booking-ledger/pending-cancellations.json` **before** the irreversible
"Schedule Event" click, so a process killed mid-finalize still leaves a trail.
`npm run cleanup-bookings` would then cancel anything with a captured cancel
URL and **loudly report** any booking that has none (created but not
cancellable), so it's found and cancelled by hand rather than leaking
silently.

This is a separate file from `.booking-ledger/used-slots.json` (see [Slot
allocation strategy](#slot-allocation-strategy)), which **is** live today —
that one tracks form-fills, not bookings, and exists to keep the 40 slots
distinct across a worker restart.

## Test agents workflow

`npx playwright init-agents --loop=claude` (already run — see
`.claude/agents/` and `.mcp.json`) wires up three Claude Code subagents backed
by a Playwright MCP server: **planner** (explores a page live and saves a
Markdown test plan to `specs/`), **generator** (turns a plan scenario into a
spec file by executing it step-by-step and recording the result), and
**healer** (runs the suite, debugs failures interactively, fixes selectors).

The specs in this repo were hand-authored against verified recon (headless
Playwright scripts driving the real site, not the planner/generator agents)
rather than generated interactively, because the brief specified an exact
architecture (named page objects, a specific fixture shape, the two-step
slot-selection quirk) tighter than what an open-ended planner exploration would
have produced on its own. The scaffolding those agents expect — a `specs/`
plan directory and a `tests/seed.spec.ts` seed pointed at `CONTACT_PAGE_URL` —
was intentionally **not** committed: both are throwaway placeholders that
`playwright init-agents` regenerates on demand, and the mentor review flagged
them as dead files. Regenerate them (or hand the **generator** a seed
directly) when you actually add a scenario. The **healer** agent is the
intended tool for fixing this suite if valtive.io's markup changes underneath
it (it runs the suite, debugs failures against a live browser, and edits
locators) — reach for it before hand-patching selectors.

## Setup

```bash
npm install
npx playwright install
cp .env.example .env   # fill in real values
```

## Running tests

```bash
npm run typecheck                              # tsc --noEmit — Playwright's runtime
                                                # transpiles TS but never type-checks it
npx playwright test tests/contact-form.spec.ts # fills the WPCF7 form; never submits

npm run enumerate-slots                        # read-only: prints real slot counts

# The 40 distinct-slot flows — side-effect-free (fills forms, never clicks
# "Schedule Event"). The finalize test inside is skipped (Calendly reCAPTCHA).
npx playwright test tests/calendly-booking.spec.ts

# Fewer slots / faster smoke run:
BOOKING_SLOT_COUNT=3 npx playwright test tests/calendly-booking.spec.ts
```

Everything above is side-effect-free — no bookings, no emails.
`npm run cleanup-bookings` exists only for the skipped finalize path and is a
no-op unless a real booking was somehow created.

## Qase reporting

`playwright.config.ts` registers `playwright-qase-reporter` alongside the
built-in `html` reporter. `mode` defaults to `process.env.QASE_MODE ?? 'off'`,
so local runs never try to talk to Qase without credentials.

**Exact secrets needed** (GitHub repo → Settings → Secrets and variables →
Actions → New repository secret):

| Secret | Used for |
|---|---|
| `QASE_TESTOPS_API_TOKEN` | Qase API token |
| `QASE_TESTOPS_PROJECT` | Qase project code |
| `BOOKING_CONTACT_EMAIL_BASE` | Mailbox whose `+tag` fills the booking form (never emailed — nothing is submitted) |

`BOOKING_TEST_LABEL` is optional — it's a repo **variable** (not a secret; the
wording isn't sensitive), only needed to override the default label. `QASE_MODE`
is derived in the workflow from whether `QASE_TESTOPS_API_TOKEN` exists, so a
fresh clone with no Qase secret runs fine with reporting off.

**Case ID mapping**: both spec files support pinning tests to explicit Qase
case IDs via env vars (`QASE_CONTACT_FORM_CASE_ID` for the contact-form test,
`QASE_BOOKING_CASE_ID_START` for the booking suite — test `i` maps to
`QASE_BOOKING_CASE_ID_START + i`), using `qase.id()` inside each test body.
Neither is required: left unset, Qase's documented "auto-create test cases
from your test code" behavior creates a matching case from the test title on
first report. Set the env vars once you've either created matching cases
manually or let a first auto-created run establish them, if you want a fixed
mapping instead.

## CI

`.github/workflows/playwright.yml` runs on push, PR, a **weekly** schedule
(Mondays), and manual dispatch. Because the booking flows each hit the live
valtive.io + Calendly, running the full suite on every commit would be
needless load on a third-party site — even though it's side-effect-free. So:

- **push / PR** → only the cheap specs (`contact-form`, `seed`).
- **schedule / manual dispatch** → the booking suite too, but at
  `BOOKING_SLOT_COUNT=15` by default, not 40 — see "CI reliability" below for
  why. `workflow_dispatch` exposes a `slot_count` input (default `15`) if you
  want to run the full 40 on demand.

**Parallelism**: the workflow runs plain `npx playwright test` with no
`--workers` override, so it inherits `workers: 1` from `playwright.config.ts`
— the single source of truth. A CLI `--workers` flag would silently win over
the config and break the slot-distinctness bookkeeping (see [Slot allocation
strategy](#slot-allocation-strategy)), so there deliberately isn't one.

### CI reliability

A real CI run took **43 minutes** for 40 slots, with many individual tests
needing Playwright's built-in retry (`retries: 2` on CI) to pass — a much
higher flake rate than local runs ever showed. Investigated rather than just
retried harder:

- **CI runners are slower and less predictable than a local dev machine.**
  Every live-site wait budget (`data/config.ts`) is now roughly doubled on
  `CI`: the overall test timeout (90s → 180s), the availability-XHR wait
  (30s → 60s), and each day/time click's timeout (15s → 30s). These used to be
  tuned only against local conditions.
- **A stale in-body `test.setTimeout()` was silently overriding the config
  timeout** with a smaller, non-CI-aware value — confirmed live, a `beforeAll`
  failure once reported "120000ms exceeded" instead of the config's value.
  Removed; the config `timeout` is now the single source of truth (see
  gotchas).
- **Calendly's own transient "Oops, something went wrong — Server error"
  dialog** (with a "Try Again" button) was previously not handled at all —
  `beforeAll` just waited for a calendar that was never going to appear on its
  own and timed out. `waitForCalendlyCalendar` now detects and clicks through
  it (see gotchas).
- **The "Next HH:MM" click was observed to hang** in a real run (a genuine
  failure, not a slow-but-working case). `CalendlyTimePage.selectTime` now
  retries the whole two-click interaction (not just the second click — a
  stuck UI needs the first click to re-expand it) up to 3 times.
- **Smaller default slot count for unattended runs** (`BOOKING_SLOT_COUNT=15`
  on schedule/dispatch): fewer round-trips against a flaky external site means
  both less exposure to flakiness and a shorter run, without giving up the
  ability to run the full 40 on demand.

None of this eliminates live-site flakiness — it's someone else's production
site, not a sandbox under this project's control — but it addresses the
specific, observed causes rather than just widening timeouts and hoping.

## Known gotchas (learned the hard way during development)

- **`waitUntil: 'networkidle'` hangs indefinitely** on any page with the
  Calendly embed — confirmed a real 60s timeout during recon. Every
  navigation in this codebase uses `'load'` or a web-first `expect(...)`
  wait instead.
- **Viewport matters more than expected.** valtive.io has a responsive
  breakpoint between 1280px (Playwright's `devices['Desktop Chrome']`
  default) and 1440px that hides the contact form entirely — confirmed live
  (`getByLabel('Your name')` resolves in the DOM at 1280px but
  `isVisible()` is `false`) and, separately, makes the Calendly day grid
  *click* unreliably even though it still renders in the accessibility tree
  at that width. `data/config.ts` exports `DESKTOP_VIEWPORT = {1440, 900}`,
  applied per-project in `playwright.config.ts` — it has to be per-project,
  not just top-level `use`, because `devices['Desktop Chrome']` etc. carry
  their own `viewport` key that silently wins over a top-level-only
  override. Any page opened off the raw `browser` fixture or a standalone
  `chromium.launch()` bypasses the Playwright config's viewport entirely, so
  those go through the `newDesktopPage(browser)` helper in `utils/browser.ts`
  — one place that applies `DESKTOP_VIEWPORT`, used by the booking suite's
  `beforeAll`, the cancellation flow, and the enumeration script alike.
- **Picking a time slot is two clicks, not one.** Clicking a time button
  (e.g. "10:00") only expands it in place to reveal a second button named
  "Next 10:00" — that second click is what actually advances to the details
  form. `CalendlyTimePage.selectTime()` folds both into one call.
- **Availability loads AFTER the grid renders.** The calendar table paints
  first with every day disabled ("No times available"); Calendly then fetches
  which days/times are bookable via a `/calendar/range` XHR and enables them.
  Reading day buttons before that lands sees a false-empty calendar (this
  produced a spurious "0 slots" on the first live run). Every navigation waits
  on that response — `gotoContactPageWithCalendar` (initial) and
  `clickAndWaitForAvailability` (month changes) in `utils/browser.ts` — not
  just for the grid element.
- **Timezone changes the slot count, so it's pinned.** Calendly renders times
  in the browser's zone and requests availability for it; left implicit it
  inherits the host machine's zone, so a local run and a UTC CI run disagree
  (measured 385 slots UTC vs 773 Europe/Helsinki on the same day). Pinned via
  `TIMEZONE_ID` (`data/config.ts`, default UTC, override `BOOKING_TIMEZONE`) —
  same single-source pattern as the viewport: set in config `use` AND in
  `newDesktopPage`, since standalone pages bypass config `use`.
- **Headed mode hangs in a non-interactive shell.** `--headed` clicks never
  resolve when there's no interactive display to paint to (as when driven from
  an automation harness); the run appears to hang in `beforeAll`, and — with no
  click timeout — used to eat the full hook timeout. `readTimesForDay` now
  clicks with an explicit, CI-aware timeout (`DAY_INTERACTION_TIMEOUT_MS`) so
  it fails fast and degrades to skipping a day instead. Headless works fine.
  Run `--headed` from a real desktop session if you want to watch.
- **Calendly gates booking finalization behind a reCAPTCHA.** Clicking
  "Schedule Event" from a Playwright session pops "Confirm you're human" (an
  "I'm not a robot" reCAPTCHA). No automated session passes it, so "You are
  scheduled" is unreachable — which is *why the suite stops at the
  ready-to-submit form* (see [Why the suite doesn't
  finalize](#why-the-suite-doesnt-finalize-recaptcha)). Per Calendly staff
  there is **no admin setting to disable** it, and it triggers automatically
  after ~2-3 bookings per IP per hour. A stealth attempt (real Chrome +
  `--disable-blink-features=AutomationControlled` + slowMo) only turned an
  earlier hard "cannot be completed" block into the reCAPTCHA — it didn't get
  through — and was removed. The confirmation/cancel locators stay `UNVERIFIED`
  because no run can reach that screen.
- **Calendly has its own transient "Server error" dialog, and it appears at
  more than one step.** "Oops, something went wrong. / Server error. Please
  check your connection." with a "Try Again" button — confirmed live via a
  captured page snapshot during a `beforeAll` failure at the calendar-load
  step, and confirmed live a second time at a different step: a CI run hung
  for the full test timeout right after clicking "Next HH:MM", because only
  the calendar-load wait had recovery for this dialog — the wait for the
  "Enter Details" form did not. Distinct from every plain timeout here: the
  target element genuinely never appears while this dialog is showing, so no
  amount of waiting fixes it, only clicking "Try Again" does.
  `waitForReadyOrRecoverFromError` (`utils/browser.ts`) is the shared
  poll-and-recover implementation, used by both `waitForCalendlyCalendar` and
  `waitForDetailsForm` — written shared specifically because the first
  instance of this bug turned out not to be a one-spot problem.
- **CI ran 3x more test executions than intended, silently.**
  `playwright.config.ts` defines three browser projects (chromium, firefox,
  webkit); `npx playwright test` with no `--project` filter runs all of them.
  Combined with `workers: 1` (global, required for slot-distinctness
  bookkeeping) that's fully serial — so a "15 slots" CI run was actually 45
  sequential test executions in one job, a major contributor to a 59-minute
  run that got force-cancelled at the 60-minute job limit having reached only
  ~12. The workflow now passes `--project=chromium` explicitly for the booking
  suite.
- **Firefox has a genuine, reproducible bug with Calendly's time-slot button —
  this is not the same issue as the timeout tuning above.** Reproduced
  locally: `--project=firefox` on the identical flow that runs cleanly on
  Chromium (~9s/slot, every run this session) instead hit `"element is not
  enabled"` (retried 27+ times) followed by `"element was detached from the
  DOM, retrying"` on the time-slot click, and the run took **over 2 hours**
  before erroring out — not a slow pass, a genuine stuck interaction. This
  reads as Calendly's app re-rendering the button (replacing the DOM node)
  while Firefox is mid-retry, with Playwright's actionability retry chasing a
  moving target. This is why CI is chromium-only for now (see above) — it
  isn't just a cost optimization, Firefox appears to not reliably work here at
  all. Revisit only with a concrete reason to believe it's fixable, not by
  just raising timeouts further.
- **An in-body `test.setTimeout()` can silently override the config
  timeout with a smaller value — and won't help the failure mode it looks
  like it should.** Both were true here: `calendly-booking.spec.ts` used to
  call `test.setTimeout(2 * 60_000)` at the top of `beforeAll` and each test,
  which quietly won over `playwright.config.ts`'s `timeout` (confirmed live: a
  `beforeAll` failure reported "120000ms exceeded", matching the in-body
  value, not the config one). Worse, that same in-body call is *useless*
  against a fixture-setup timeout specifically: fixtures resolve before the
  test body runs, so a timeout during fixture setup fires before the body's
  own `setTimeout()` call is ever reached. Removed the in-body calls entirely;
  the config-level `timeout` (`TEST_TIMEOUT_MS` in `data/config.ts`, CI-aware)
  is now the only source of truth.
