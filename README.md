# valtive-calendly-playwright-ts

Playwright + TypeScript automation for the valtive.io contact page and its
embedded Calendly booking widget, built with Playwright's [test agents
workflow](https://playwright.dev/docs/test-agents) (planner / generator /
healer) and reporting to [Qase](https://www.qase.io) via
`playwright-qase-reporter`.

**Live bookings are off by default.** `tests/calendly-booking.spec.ts` creates
real events on the live `calendly.com/valtive-qa/30min` calendar and is
skipped unless `LIVE_BOOKING=1` is set. See [Live booking
guard](#live-booking-guard) before turning it on — as of this writing it's
still blocked pending confirmation that `valtive-qa/30min` is a dedicated QA
calendar and not a shared production sales calendar.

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
`calendly.com/valtive-qa/30min` is a live, presumably-production calendar —
booking 40+ slots per run consumes real availability and emails real
confirmation messages. `scripts/enumerate-slots.ts` walks Calendly's actual
rolling window read-only (clicks days, reads the resulting time list, never
clicks a time slot itself) and found **180 distinct bookable slots**,
entirely within the current month (Calendly's scheduling window for this
event type doesn't extend into the next month) — comfortably above the 40 the
suite needs, but not by a huge margin, and it will shift day-to-day as the
window rolls forward. Run `npm run enumerate-slots` to recheck this before
relying on it.

## Slot allocation strategy

**The booking suite runs serially — `workers: 1`, `fullyParallel: false` (see
`playwright.config.ts`).** 40 tests mutate one live Calendly calendar we don't
own and can't shard; running them concurrently would mean multiple bookings
racing over the same finite, shifting slot pool. Serial execution removes that
contention as a category, which in turn let the design stay simple — no file
locks, no cross-worker coordination, no static slot reservation. (An earlier
version had all three, purely to survive parallel workers; when the decision
was made to run serially they became dead concurrency code and were deleted.)

The mechanism has two halves:

- **`utils/slotAllocator.ts` — the pool.** `test.beforeAll` enumerates the
  live calendar once (`initSlotPool`) and holds the result as an in-memory
  ordered array. Because the suite is single-worker, that module state is
  shared directly with every test — same process throughout — so no file
  persistence is needed. `initSlotPool` also does the pre-flight count check:
  if fewer than 40 slots exist, it throws *before* any booking happens, rather
  than booking some and failing partway.
- **`utils/slotSelection.ts` — runtime selection.** Each test calls
  `selectLiveAvailableSlot`, which walks the pool in order, skipping any slot
  a previous test already consumed (tracked in an in-memory `Set`), and for
  the next candidate **verifies the specific time is still live — not just the
  day — before selecting it.** This distinction matters: Calendly's day button
  reads "Times available" as long as *any* time that day is open, so if an
  outside customer takes our 10:00 while 11:00 stays open, a day-only check
  would pass and then the time-slot click would hang on a missing button.
  Verifying `availableTimes()` includes the exact target, and moving to the
  next candidate with a diagnosable error if it doesn't, is what makes an
  outside booking a handled case instead of a mystery timeout.

There is no cross-test slot reservation: a slot is picked at the moment a test
needs it, from whatever is still live, not assigned to a test index up front.
With serial execution that's both sufficient and simplest — there's no
concurrent test to collide with.

This is also what makes the suite **re-runnable rather than one-shot**: each
test cancels its own booking immediately after asserting the confirmation
screen (see [Cleanup](#cleanup) below), returning the slot to Calendly's pool
before the run even finishes, instead of permanently consuming 40 slots every
time the suite runs.

**Data-driven loop, not 40 hand-written tests, not one test with an internal
loop.** `calendly-booking.spec.ts` builds its 40 cases with a plain `for`
loop calling `test(...)` at module scope — the Playwright-idiomatic
equivalent of pytest's `@pytest.mark.parametrize`, except there's no
decorator: the loop itself, running once as Playwright collects the file, *is*
the parametrization. Even though the suite runs serially, each of the 40 cases
still gets its own pass/fail/retry and its own Qase case mapping — an internal
`for` loop inside one test would collapse all 40 into a single all-or-nothing
result with no per-slot reporting.

## Live booking guard

`LIVE_BOOKING=1` is required for `calendly-booking.spec.ts` to run at all —
unset or `0`, every test in that file reports as **skipped**
(`test.skip(!LIVE_BOOKING_ENABLED, reason)` on the `describe` block), and
`test.beforeAll`'s slot enumeration doesn't run either, so nothing touches
Calendly. Verified: `npx playwright test tests/calendly-booking.spec.ts`
currently shows `40 skipped`.

Before setting `LIVE_BOOKING=1` for the first time:

1. Confirm `valtive-qa/30min` is a dedicated QA/test calendar, not shared
   with real sales/customer bookings. **This is currently an open question —
   ask before flipping the guard.**
2. Two things in the code are marked `UNVERIFIED` because no booking has ever
   been completed against this account (recon stopped deliberately before
   "Schedule Event" for the reason above) — confirm both manually the first
   time you run with the guard on, ideally `--headed` (the suite is already
   single-worker), watching the first booking complete:
   - `pages/ConfirmationPage.ts` — the exact confirmation copy ("You are
     scheduled" / "A calendar invitation has been sent to your email
     address.") and the cancel-link locator.
   - `utils/cancelBooking.ts` — the cancel-page's "Cancel Event"
     button/confirmation text.
3. Set `BOOKING_CONTACT_EMAIL_BASE` (see `.env.example`) to an inbox you
   actually control — the domain receives up to 40 confirmation emails per
   run. See [Booking test identity](#booking-test-identity) for how each
   booking is labelled.

## Booking test identity

Condition on running live bookings: every booking must be unmistakably a test,
so nobody reading the calendar or inbox later has to guess. All three
invitee-controlled fields say "test" on their own, and **all of it derives
from one knob**, `BOOKING_TEST_LABEL` (`utils/testData.ts`) — restyle the
wording in one place, not across 40 bookings:

- **Name** — the label verbatim, e.g. `AUTOMATED TEST - Playwright QA`.
  Deliberately not a person's name: a real-looking name is exactly what causes
  the confusion this exists to prevent.
- **Email** — plus-addressing on the mailbox you control, unique per booking:
  `qa+automated-test-playwright-qa-<timestamp>-<n>@yourdomain`. The local part
  reads as a test at a glance in a notification list. `<timestamp>` is fixed
  per run (bookings from one run sort together); `<n>` increments per booking.
  The `+tag` is a slug of the label, so it tracks the one knob too.
- **Note** — the optional "Please share anything…" field is filled with a line
  stating this is an automated Playwright booking that will be auto-cancelled,
  so the event body reads as a test as well.

`test.beforeAll` prints the exact name, email pattern, and note to the console
**before any booking is created**, so the outgoing identity can be eyeballed
before 40 (or 1) of them exist.

## Cleanup

Every booking test cancels what it just booked, in-test, immediately after
asserting the confirmation screen — this is what keeps the slot pool from
shrinking run over run. Two layers back it up:

- **`utils/bookingLedger.ts`**: each test writes `{ cancelUrl, bookedAt,
  testTitle }` to `.booking-ledger/pending-cancellations.json` right after
  "Schedule Event" succeeds, *before* attempting its own cancellation — so if
  the process dies between those two steps (CI job cancelled, crash), the
  entry survives on disk. The entry is removed once that test's own
  cancellation succeeds.
- **`scripts/cleanup-bookings.ts`**: standalone script that reads whatever's
  left in the ledger and cancels it. Run manually with `npm run
  cleanup-bookings`, or automatically — the CI workflow runs it as an
  `if: always()` step whenever `LIVE_BOOKING` was `1`, so a killed job still
  gets cleaned up.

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
slot-selection quirk, the guard pattern) tighter than what an open-ended
planner exploration would have produced on its own. `tests/seed.spec.ts` is
still wired up as the generator's seed file — pointed at
`CONTACT_PAGE_URL` — so if you add a new scenario later, you can hand it to
the **generator** agent directly instead of writing it by hand. The
**healer** agent is the intended tool for fixing this suite if valtive.io's
markup changes underneath it (it runs the suite, debugs failures against a
live browser, and edits locators) — reach for it before hand-patching
selectors.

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
npx playwright test tests/contact-form.spec.ts # safe: never submits, no side effects
npx playwright test tests/seed.spec.ts         # safe: just navigates

npm run enumerate-slots                        # read-only, safe: prints real slot counts

# Requires LIVE_BOOKING=1 and the confirmations above:
npx playwright test tests/calendly-booking.spec.ts

npm run cleanup-bookings                       # cancel any leftover bookings from an
                                                # interrupted live-booking run
```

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
| `BOOKING_CONTACT_EMAIL_BASE` | Real mailbox; a unique `+tag` is inserted per booking |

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

`.github/workflows/playwright.yml` runs on push, PR, and manual dispatch.
`LIVE_BOOKING` can only become `1` via a manual `workflow_dispatch` run with
its checkbox explicitly ticked — push/PR events always resolve to `0`
regardless of repo state, so the booking suite cannot fire from a routine
commit.

**Parallelism**: the workflow runs plain `npx playwright test` with no
`--workers` override, so it inherits `workers: 1` from `playwright.config.ts`
— the single source of truth. The booking suite must run serially against the
live shared calendar (see [Slot allocation strategy](#slot-allocation-strategy));
a CLI `--workers` flag would silently win over the config and reintroduce the
contention the design removes, so there deliberately isn't one.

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
