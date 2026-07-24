import { qase } from 'playwright-qase-reporter';
import { test, expect } from '../fixtures/index.ts';

/**
 * The WPCF7 form and the Calendly widget sit side-by-side on the same
 * /contact-valtive/ page as independent CTAs ("drop us a message OR schedule a
 * call with us") — not a sequential "submit form -> land on Calendly" flow, as
 * the original task assumed. See README "Contact form vs. Calendly widget"
 * for the full recon writeup. This suite exercises the form on its own,
 * separately from the booking suite in calendly-booking.spec.ts.
 *
 * Deliberately does not submit: ContactFormPage has no submit() method, so
 * there is nothing here that could send a real email to ceo@valtive.io.
 */

// Set once you've created the matching case in Qase; left unset it's fine —
// Qase auto-creates a case from the test title on first report. See README
// "Qase reporting" for how to pin this down to a real case ID.
const CONTACT_FORM_CASE_ID = process.env.QASE_CONTACT_FORM_CASE_ID
  ? Number(process.env.QASE_CONTACT_FORM_CASE_ID)
  : undefined;

// Fixed placeholder input, intentionally NOT env-driven like the booking
// suite's data: this test never submits (ContactFormPage has no submit()), so
// nothing is sent anywhere and there's no uniqueness or real-inbox requirement.
const SAMPLE_INPUT = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  message: 'Interested in your automation testing services.',
} as const;

test.describe('Contact form (WPCF7)', () => {
  test('accepts name, email, and message input', async ({ contactFormPage }) => {
    if (CONTACT_FORM_CASE_ID !== undefined) qase.id(CONTACT_FORM_CASE_ID);

    await contactFormPage.fillName(SAMPLE_INPUT.name);
    await contactFormPage.fillEmail(SAMPLE_INPUT.email);
    await contactFormPage.fillMessage(SAMPLE_INPUT.message);

    // Assert on the page object's own locators — no re-declared selector strings.
    await expect(contactFormPage.nameInput).toHaveValue(SAMPLE_INPUT.name);
    await expect(contactFormPage.emailInput).toHaveValue(SAMPLE_INPUT.email);
    await expect(contactFormPage.messageInput).toHaveValue(SAMPLE_INPUT.message);
  });
});
