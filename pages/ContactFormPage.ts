import type { Page } from '@playwright/test';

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
 */
export class ContactFormPage {
  constructor(private readonly page: Page) {}

  async fillName(name: string): Promise<void> {
    await this.page.getByLabel('Your name').fill(name);
  }

  async fillEmail(email: string): Promise<void> {
    await this.page.getByLabel('Your email').fill(email);
  }

  async fillMessage(message: string): Promise<void> {
    await this.page.getByLabel('Tell us about you').fill(message);
  }
}
