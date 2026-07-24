import type { Locator, Page } from '@playwright/test';

/**
 * Wraps the WPCF7 ("Contact Form 7") form on the left half of
 * /contact-valtive/ — "Your name" / "Your email" / "Tell us about you",
 * submit button labeled "Press Here".
 *
 * Deliberately fill-only: there is no submit() method. Submitting sends a
 * real email to ceo@valtive.io on the live site with no automated way to
 * verify or clean it up, unlike a Calendly booking (which has a cancel
 * flow). This form is independent of the Calendly widget on the same page —
 * see README "Contact form vs. Calendly" — so verifying it fills correctly is
 * the useful, side-effect-free assertion available here.
 *
 * Locators are declared once in the constructor and exposed as public
 * properties. The spec fills via the methods and asserts directly on these
 * locators, so a changed field label is edited in exactly one place.
 */
export class ContactFormPage {
  readonly nameInput: Locator;
  readonly emailInput: Locator;
  readonly messageInput: Locator;

  constructor(page: Page) {
    this.nameInput = page.getByLabel('Your name');
    this.emailInput = page.getByLabel('Your email');
    this.messageInput = page.getByLabel('Tell us about you');
  }

  async fillName(name: string): Promise<void> {
    await this.nameInput.fill(name);
  }

  async fillEmail(email: string): Promise<void> {
    await this.emailInput.fill(email);
  }

  async fillMessage(message: string): Promise<void> {
    await this.messageInput.fill(message);
  }
}
