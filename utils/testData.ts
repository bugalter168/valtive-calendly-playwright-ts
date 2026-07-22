/**
 * Test-booking identity. Every invitee-controlled field is made unmistakably
 * identifiable as an automated test, per the condition on running live
 * bookings: nobody looking at the calendar or the inbox later should have to
 * guess what these are.
 *
 * ONE knob controls the wording: BOOKING_TEST_LABEL. The name is the label
 * verbatim, the email plus-tag is a slug of it, and the note quotes it — so
 * restyling how bookings announce themselves is a one-line change here (or one
 * env var), not 40 edits.
 */

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}. Copy .env.example to .env and set it.`);
  }
  return value;
}

/**
 * The single source of the "this is a test" wording. Deliberately NOT a
 * person's name — a real-looking name is exactly what causes the confusion
 * this labelling exists to prevent.
 */
const TEST_LABEL = process.env.BOOKING_TEST_LABEL ?? 'AUTOMATED TEST - Playwright QA';

/** Lowercase, hyphenated slug of the label for use in an email local part, e.g. "automated-test-playwright-qa". */
function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Compact UTC timestamp (YYYYMMDDHHMMSS) fixed once per process, so all bookings in a run share it and sort together. */
const RUN_TIMESTAMP = formatTimestamp(new Date());

// RFC 5321 caps an email local part at 64 chars, and some validators (possibly
// Calendly's) enforce it. Reserve room for local + "+" + tag + "-" + timestamp
// + "-" + up to a 4-digit counter, then bound the label slug to whatever budget
// remains so the address can never exceed the limit regardless of mailbox or
// label length. Cut back to a hyphen boundary so the tag never ends mid-word.
const MAX_LOCAL_PART = 64;

function emailTagFor(localLength: number): string {
  const full = slugify(TEST_LABEL);
  const reserved = localLength + '+'.length + '-'.length + RUN_TIMESTAMP.length + '-'.length + 4;
  const budget = MAX_LOCAL_PART - reserved;
  if (full.length <= budget) return full;
  const truncated = full.slice(0, Math.max(budget, 1));
  const lastDash = truncated.lastIndexOf('-');
  return lastDash > 0 ? truncated.slice(0, lastDash) : truncated;
}
function formatTimestamp(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  );
}

// Per-booking counter (the <n> in the email). Single worker + serial run makes
// a plain module-level counter deterministic: 1, 2, 3, ... across the suite.
let bookingCounter = 0;

export function getBookingName(): string {
  return TEST_LABEL;
}

export function getBookingNote(): string {
  return `${TEST_LABEL}: automated Playwright test booking — will be auto-cancelled by the suite.`;
}

function splitEmailBase(): { local: string; domain: string } {
  const base = requireEnv('BOOKING_CONTACT_EMAIL_BASE');
  const atIndex = base.indexOf('@');
  if (atIndex <= 0 || atIndex === base.length - 1) {
    throw new Error(`BOOKING_CONTACT_EMAIL_BASE must look like "name@domain.com", got "${base}"`);
  }
  return { local: base.slice(0, atIndex), domain: base.slice(atIndex + 1) };
}

/**
 * Unique per booking, and readable as a test at a glance in a notification
 * list: qa+automated-test-playwright-qa-<timestamp>-<n>@yourdomain.
 * Plus-addressing means every one lands in the same real mailbox you control.
 */
export function generateUniqueBookingEmail(): string {
  const { local, domain } = splitEmailBase();
  const n = ++bookingCounter;
  return `${local}+${emailTagFor(local.length)}-${RUN_TIMESTAMP}-${n}@${domain}`;
}

/**
 * The exact identity about to go out, for printing before any booking exists.
 * Uses `<n>` as a literal placeholder so calling this does NOT consume a
 * counter value (the real per-booking counter starts at the first actual
 * booking).
 */
export function describeBookingIdentity(): { name: string; note: string; emailPattern: string } {
  const { local, domain } = splitEmailBase();
  return {
    name: getBookingName(),
    note: getBookingNote(),
    emailPattern: `${local}+${emailTagFor(local.length)}-${RUN_TIMESTAMP}-<n>@${domain}`,
  };
}
