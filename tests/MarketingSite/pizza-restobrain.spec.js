import { test, expect } from '@playwright/test';
import { newFormatStores as stores } from '../new-format-stores.js';

const BAD = /deal|offer|most liked|combo|bundle|voucher/i;
const NOT_STANDALONE = /add ?-?ons?|extras?/i; // sections that only make sense inside another item
const TIME_SLOT = /^\d{1,2}(:\d{2})?\s?[ap]m$/i; // "5:30 pm", "6 pm" (anchored so opening hours do not match)
const SCHEDULED_BTN = /pickup\s*·\s*(today|tomorrow|mon|tue|wed|thu|fri|sat|sun)/i; // "Pickup · Tomorrow 4:30 pm"

// Polls, so a missing optional element does not show up as a red failure in the trace
const isVisible = async (locator, timeout = 5000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await locator.first().isVisible().catch(() => false)) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
};

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

for (const store of stores) {
  test(`order flow: ${store.name}`, async ({ page }) => {
    test.setTimeout(150000);
    let shop = page;
    await page.goto(store.url);

    // Any of the popups that can appear: open store, closed store, schedule picker, older "order types" popup
    const popupMsgRe =
      /how would you like your order|we.re closed right now|when do you want it|select one of the order types/i;

    // ---- 1. Order now / Order ahead (landing page button; skipped if a popup is already showing) ----
    if (!(await isVisible(shop.getByText(popupMsgRe), 3000))) {
      const orderNow = shop
        .getByRole('link', { name: /order (now|ahead)/i })
        .or(shop.getByRole('button', { name: /order (now|ahead)/i }))
        .locator('visible=true')
        .first();

      if (await isVisible(orderNow, 5000)) {
        // some sites open the ordering page in a new tab, others in the same tab
        const popupPromise = page.waitForEvent('popup', { timeout: 4000 }).catch(() => null);
        await orderNow.click();
        const newTab = await popupPromise;
        if (newTab) {
          shop = newTab;
          await shop.waitForLoadState('domcontentloaded');
          await shop.bringToFront();
        }
      } else {
        console.log(`[${store.name}] no Order now/ahead button, continuing`);
      }
    }

    // ---- Schedule popup handler: OPTIONAL, safe to call any time ----
    const popupText = shop.getByText(popupMsgRe).first();
    const viewMenuRole = shop.getByRole('button', { name: /view the menu|just browse the menu/i });

    const handlePopup = async (waitMs = 1000) => {
      if (!(await isVisible(popupText, waitMs))) return false;
      console.log(`[${store.name}] order popup shown`);

      // Pickup toggle (harmless if already selected)
      const pickupToggle = shop
        .getByRole('radio', { name: 'Pickup' })
        .or(shop.getByRole('button', { name: 'Pickup', exact: true }));
      if (await isVisible(pickupToggle, 1000)) {
        await pickupToggle.first().click({ timeout: 2000 }).catch(() => {});
      }

      const startBtn = shop
        .getByRole('button', { name: /pickup\s*·\s*as soon as possible/i })
        .or(shop.getByText(/^\s*pickup\s*·\s*as soon as possible\s*$/i));

      // "last" = the one inside the popup (the page behind can have a similar chip in the header)
      const scheduledBtn = shop.getByRole('button', { name: SCHEDULED_BTN }).last();

      if (await isVisible(startBtn, 2000)) {
        // ---- Store open: Pickup · as soon as possible ----
        await startBtn.first().click();
      } else {
        // ---- Store closed / schedule picker: Later -> Tomorrow -> time slot -> confirm ----
        const later = shop
          .getByRole('button', { name: 'Later', exact: true })
          .or(shop.getByText(/^later$/i));
        if (await isVisible(later, 1500)) await later.first().click({ timeout: 2000 }).catch(() => {});

        const tomorrow = shop
          .getByRole('button', { name: /^tomorrow/i })
          .or(shop.getByText(/^tomorrow$/i));
        if (await isVisible(tomorrow, 2000)) await tomorrow.first().click({ timeout: 2000 }).catch(() => {});

        const slot = shop
          .getByRole('button', { name: TIME_SLOT })
          .or(shop.getByText(TIME_SLOT))
          .locator('visible=true');
        if (await isVisible(slot, 6000)) {
          await slot.first().click();
          console.log(`[${store.name}] picked a time slot`);
        } else {
          console.log(`[${store.name}] no time slots found`);
        }

        let confirmed = false;

        // FIX: after a slot is picked, the popup's own "Choose a time" button must be clicked.
        // "last" = the one inside the popup (the page behind also has "Choose a time" buttons/links)
        const chooseBtn = shop.getByRole('button', { name: /^choose a time$/i }).last();
        if (await isVisible(chooseBtn, 3000)) {
          await expect(chooseBtn).toBeEnabled({ timeout: 3000 }).catch(() => {});
          if (await chooseBtn.isEnabled().catch(() => false)) {
            console.log(`[${store.name}] confirming schedule via "Choose a time"`);
            await chooseBtn.click({ timeout: 3000 }).catch(() => {});
            confirmed = true;
          }
        }

        // After a slot is chosen the confirm button can also read e.g. "Pickup · Tomorrow 4:30 pm"
        if (!confirmed && (await isVisible(scheduledBtn, 4000))) {
          await expect(scheduledBtn).toBeEnabled({ timeout: 3000 }).catch(() => {});
          const label = ((await scheduledBtn.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
          console.log(`[${store.name}] confirming schedule via "${label}"`);
          await scheduledBtn.click({ timeout: 3000 }).catch(() => {});
          confirmed = true;
        }

        // Fallback 1: the button directly above "View the menu"
        if (!confirmed) {
          const primary = viewMenuRole.first().locator('xpath=preceding-sibling::button[1]');
          if ((await isVisible(primary, 1000)) && (await primary.isEnabled().catch(() => false))) {
            console.log(`[${store.name}] confirming schedule via button above "View the menu"`);
            await primary.click({ timeout: 3000 }).catch(() => {});
            confirmed = true;
          }
        }

        // Fallback 2: common confirm texts
        if (!confirmed) {
          for (const re of [/choose a time/i, /confirm/i, /schedule/i, /^set\b/i, /^done$/i, /^continue$/i, /^save$/i]) {
            const b = shop.getByRole('button', { name: re }).first();
            if ((await isVisible(b, 600)) && (await b.isEnabled().catch(() => false))) {
              console.log(`[${store.name}] confirming schedule via ${re}`);
              await b.click({ timeout: 3000 }).catch(() => {});
              confirmed = true;
              break;
            }
          }
        }

        if (!confirmed) {
          const names = await shop
            .getByRole('button')
            .evaluateAll((els) =>
              els
                .filter((e) => e.offsetParent && !e.disabled)
                .map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim())
                .filter(Boolean)
                .slice(0, 30)
            )
            .catch(() => []);
          console.log(`[${store.name}] could not find the confirm button. Enabled buttons:`, names);
        }
      }

      const closed = await popupText
        .waitFor({ state: 'hidden', timeout: 6000 })
        .then(() => true)
        .catch(() => false);

      if (!closed) {
        console.log(`[${store.name}] popup still open, using "View the menu" (time not saved)`);
        if (await isVisible(viewMenuRole, 1000)) await viewMenuRole.first().click().catch(() => {});
        await popupText.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
      }
      return true;
    };

    // ---- 2. Schedule popup at the start (optional) ----
    if (!(await handlePopup(8000))) {
      console.log(`[${store.name}] no order popup, continuing`);
    }

    // ---- 3. Categories: read section titles, skip deals/offers/add-ons ----
    const sections = shop.locator('[id^="menu-"]');
    await isVisible(sections, 15000);

    const titles = await sections.evaluateAll((els) =>
      els.map((e) => (e.innerText || '').split('\n')[0].trim())
    );
    console.log(`[${store.name}] sections:`, titles);

    const goodSections = titles
      .map((title, index) => ({ title, index }))
      .filter(({ title }) => title && !BAD.test(title) && !NOT_STANDALONE.test(title));
    console.log(`[${store.name}] usable categories:`, goodSections.map((s) => s.title));
    expect(goodSections.length, 'no non-deal category found').toBeGreaterThan(0);

    const addToCart = shop.getByRole('button', { name: /add to cart/i }).first();
    const tried = [];
    let added = false;

    for (const { title, index } of goodSections.slice(0, 6)) {
      if (added) break;
      const section = sections.nth(index);

      // click the category in the nav if it is there, otherwise just scroll to it
      const navItem = shop
        .locator('button, a, [role="tab"]')
        .filter({ hasText: new RegExp(`^\\s*${escapeRe(title)}\\s*$`) })
        .first();
      if (await isVisible(navItem, 1500)) {
        await navItem.click({ timeout: 3000 }).catch(() => {});
      } else {
        await section.scrollIntoViewIfNeeded().catch(() => {});
      }
      await shop.waitForTimeout(800);

      // ---- 4. First non-deal item in this category ----
      const items = store.itemSelector
        ? section.locator(store.itemSelector)
        : section.locator('.grid > li .flex.min-w-0');
      const count = Math.min(await items.count(), 6);

      for (let i = 0; i < count; i++) {
        const item = items.nth(i);
        const label = ((await item.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim().slice(0, 50);

        if (BAD.test(label)) {
          tried.push(`[${title}] #${i} "${label}" -> skipped (deal/offer)`);
          continue;
        }

        await item.click({ timeout: 3000 }).catch(() => {});

        // the schedule popup can come back when an item is clicked: set it again, then re-open the item
        if (await handlePopup(1200)) {
          await item.click({ timeout: 3000 }).catch(() => {});
        }

        if (await isVisible(addToCart, 4000)) {
          console.log(`[${store.name}] picked [${title}] "${label}"`);
          added = true;
          break;
        }
        tried.push(`[${title}] #${i} "${label}" -> no Add to cart appeared`);
        await shop.keyboard.press('Escape').catch(() => {});
      }
    }

    if (!added) console.log('TRIED:\n' + tried.join('\n'));
    expect(added, 'no non-deal item opened').toBeTruthy();

    // ---- 5. Extras / options (skip if none) ----
    const addOn = shop
      .getByRole('button', { name: /^add\b/i })
      .filter({ hasNotText: /add to cart/i })
      .first();
    if (await isVisible(addOn, 1500)) await addOn.click();

    // required choices (size/base etc.): first radio in each group, then buttons if Add to cart is still disabled
    const groups = await shop
      .locator('input[type=radio]')
      .evaluateAll((els) => [...new Set(els.map((e) => e.name))])
      .catch(() => []);
    for (const g of groups) {
      await shop.locator(`input[type=radio][name="${g}"]`).first().check({ force: true }).catch(() => {});
    }

    if (await addToCart.isDisabled().catch(() => false)) {
      const options = shop.locator('[role="dialog"] button:not([disabled])');
      const n = Math.min(await options.count(), 8);
      for (let i = 0; i < n && (await addToCart.isDisabled().catch(() => false)); i++) {
        await options.nth(i).click().catch(() => {});
      }
    }

    // ---- 6. Add to cart -> Checkout (schedule popup handled if it appears again) ----
    await handlePopup(800);
    await addToCart.click();
    if (await handlePopup(1200)) {
      if (await isVisible(addToCart, 1500)) await addToCart.click();
    }

    const checkoutBtn = shop
      .getByRole('button', { name: /checkout/i })
      .or(shop.getByRole('link', { name: /checkout/i }))
      .first();
    await handlePopup(500);
    await checkoutBtn.click();
    if (await handlePopup(1200)) {
      await checkoutBtn.click().catch(() => {});
    }

    // ---- 7. Guest (or login if credentials are set) ----
    const prefix = store.loginEnv ?? 'TEST';
    const phone = process.env[`${prefix}_PHONE`];
    const pass = process.env[`${prefix}_PASSWORD`];
    const wantsGuest = store.checkout === 'guest' || (store.checkout !== 'login' && !(phone && pass));

    // FIX: the "Almost there" popup (Log in / Create an account / Continue as guest).
    // Its buttons may not be real role=button, so also match by text. "last" = the one in the popup.
    const almostThere = shop.getByText(/almost there/i).first();
    const guestBtn = shop
      .getByRole('button', { name: /continue as guest|order as guest/i })
      .or(shop.getByRole('link', { name: /continue as guest|order as guest/i }))
      .or(shop.getByText(/^\s*(continue|order) as guest\s*$/i))
      .last();
    const password = shop.locator('input[type=password]').first();

    // FIX: wait for the "Almost there" popup, then take the path we want inside it
    if (await isVisible(almostThere, 8000)) {
      console.log(`[${store.name}] "Almost there" popup shown, wantsGuest=${wantsGuest}`);
      if (wantsGuest) {
        await guestBtn.click({ timeout: 5000 });
      } else {
        const popupLogin = shop
          .getByRole('button', { name: /^log ?in$/i })
          .or(shop.getByText(/^\s*log ?in\s*$/i))
          .last();
        await popupLogin.click({ timeout: 5000 });
        await password.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
      }
    }

    if (wantsGuest && (await isVisible(shop.getByRole('textbox', { name: /first name/i }), 8000))) {
      const guestEmail = process.env.TEST_EMAIL ?? 'test@example.com';
      const guestPhone = process.env.TEST_PHONE ?? '0412 345 678';

      const firstName = shop.getByRole('textbox', { name: /first name/i }).first();
      await firstName.waitFor({ state: 'visible', timeout: 10000 });
      await firstName.fill('Tester');

      const lastName = shop.getByRole('textbox', { name: /last name/i }).first();
      if (await isVisible(lastName, 1000)) await lastName.fill('tester');

      const emailField = shop.getByRole('textbox', { name: /email/i }).first();
      if (await isVisible(emailField, 1000)) await emailField.fill(guestEmail);

      const phoneField = shop.getByRole('textbox', { name: /^(?!.*email).*(phone|mobile)/i }).last();
      await phoneField.fill(guestPhone);

      expect(await firstName.inputValue(), 'first name not filled').toBe('Tester');
      expect(
        (await phoneField.inputValue()).replace(/\D/g, ''),
        'phone not filled'
      ).toBe(guestPhone.replace(/\D/g, ''));

      await shop
        .getByRole('button', { name: /continue to checkout|confirm as guest/i })
        .first()
        .click();
    } else if (await isVisible(password, 5000)) {
      expect(phone && pass, `Set ${prefix}_PHONE and ${prefix}_PASSWORD`).toBeTruthy();
      await shop
        .getByRole('textbox', { name: /^(?!.*email).*(phone|mobile)|username/i })
        .locator('visible=true')
        .last()
        .fill(phone);
      await password.fill(pass);
      await shop.getByRole('button', { name: /log ?in|sign ?in/i }).first().click();
    }

    // ---- 8. Payment: find the Stripe frame that really holds the card inputs ----
    const findStripeFrame = async (timeout = 25000) => {
      const end = Date.now() + timeout;
      while (Date.now() < end) {
        for (const f of shop.frames()) {
          if (!/stripe/i.test(f.url())) continue;
          const n = await f
            .locator('input[name="number"], input[placeholder="1234 1234 1234 1234"]')
            .count()
            .catch(() => 0);
          if (n > 0) return f;
        }
        await shop.waitForTimeout(500);
      }
      return null;
    };

    const stripeFrame = await findStripeFrame();

    if (stripeFrame) {
      const fillStripe = async (selector, value) => {
        const field = stripeFrame.locator(selector).first();
        await field.waitFor({ state: 'visible', timeout: 15000 });
        await expect(async () => {
          await field.click();
          await field.fill('');
          await field.pressSequentially(value, { delay: 60 });
          expect((await field.inputValue()).replace(/\s/g, '')).toBe(value.replace(/\s/g, ''));
        }).toPass({ timeout: 15000, intervals: [500, 1000, 2000] });
      };

      await shop.waitForTimeout(1500); // let Stripe finish mounting
      await fillStripe('input[name="number"], input[placeholder="1234 1234 1234 1234"]', '4242 4242 4242 4242');
      await fillStripe('input[name="expiry"], input[placeholder="MM / YY"]', '04 / 44');
      await fillStripe('input[name="cvc"], input[placeholder="CVC"]', '123');

      const payBtn = shop.getByRole('button', { name: /^Pay \$|confirm and make payment/i }).first();
      await expect(payBtn).toBeEnabled({ timeout: 10000 });
      await payBtn.click();
    } else {
      console.log(
        `[${store.name}] Stripe card form not found. Frames:`,
        shop.frames().map((f) => f.url())
      );
      await expect(shop).toHaveURL(/checkout/i);
    }
  });
}