import { test, expect } from '@playwright/test';
import { stores } from '../stores.js';

const BAD = /deal|offer|most liked/i;
const OUT_OF_STOCK = /out of stock|sold out|unavailable/i; // FIX: never pick these items
const NOT_CATEGORY = /^(log ?in|sign ?(in|up)|pick ?up|delivery|dine ?in|call|directions|hours|book|home|contact|about|cart|open cart|checkout|skip|add|x add|confirm|today|tomorrow|search|close|menu|schedule|more info)/i;
const STRIPE_FRAME = 'iframe[name^="__privateStripeFrame"]:not([aria-hidden="true"])';

// Polls, so a missing optional element does not show up as a red failure in the trace
const isVisible = async (locator, timeout = 5000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await locator.first().isVisible().catch(() => false)) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
};

// Index of the first item that is not under a deal/offer section and is in stock (-1 if none)
const pickIndex = (items) =>
  items.evaluateAll((els, [src, oosSrc]) => {
    const bad = new RegExp(src, 'i');
    const oos = new RegExp(oosSrc, 'i');
    const headings = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')];
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      if (oos.test(el.innerText || '')) continue; // FIX: skip out of stock
      let text = `${el.innerText} ${el.getAttribute('href') ?? ''}`;
      let n = el;
      for (let up = 0; up < 4 && n && n !== document.body; up++, n = n.parentElement) {
        text += ` ${n.id} ${n.className?.toString?.() ?? ''} ${n.getAttribute('aria-label') ?? ''}`;
      }
      if (bad.test(text)) continue;
      let heading = null;
      for (const h of headings) {
        if (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) heading = h;
        else break;
      }
      if (heading && bad.test(heading.innerText)) continue;
      return i;
    }
    return -1;
  }, [BAD.source, OUT_OF_STOCK.source]);

// Fallback: first item fully on screen whose own text/link is not deal/offer
const pickOnScreen = (items) =>
  items.evaluateAll((els, [src, oosSrc]) => {
    const bad = new RegExp(src, 'i');
    const oos = new RegExp(oosSrc, 'i');
    for (let i = 0; i < els.length; i++) {
      const r = els[i].getBoundingClientRect();
      if (!r.width || !r.height || r.top < 0 || r.bottom > window.innerHeight) continue;
      if (oos.test(els[i].innerText || '')) continue; // FIX: skip out of stock
      if (bad.test(`${els[i].innerText} ${els[i].getAttribute('href') ?? ''}`)) continue;
      return i;
    }
    return -1;
  }, [BAD.source, OUT_OF_STOCK.source]);

for (const store of stores) {
  test(`order flow: ${store.name}`, async ({ page }) => {
    test.setTimeout(120000);
    let shop = page;
    await page.goto(store.url);

    const pickUpBtn = (p) => p.getByRole('button', { name: 'PickUp', exact: true });
    const orderTypeMsg = (p) => p.getByText(/select one of the order types/i).first();

    // ---- Landing page: click "Order Now" only if we are not already in the ordering site ----
    const orderNow = page
      .getByRole('link', { name: /order now/i })
      .or(page.getByRole('button', { name: /order now/i }))
      .locator('visible=true')
      .first();

    const alreadyInStore =
      (await isVisible(pickUpBtn(page), 3000)) || (await isVisible(orderTypeMsg(page), 1000));

    if (!alreadyInStore && (await isVisible(orderNow, 3000))) {
      const popupPromise = page.waitForEvent('popup', { timeout: 8000 }).catch(() => null);
      await orderNow.click();
      const popup = await popupPromise;
      if (popup) {
        shop = popup;
        await shop.waitForLoadState('domcontentloaded');
      }
    }
    await shop.bringToFront();

    // ---- FIX: new-format popup ("We're closed right now" / "How would you like your order" / "When do you want it?") ----
    // Safe to call any time. Returns true if the popup was shown and handled.
    const newPopupText = shop
      .getByText(/we.re closed right now|how would you like your order|when do you want it/i)
      .first();

    const handleNewPopup = async (waitMs = 1000) => {
      if (!(await isVisible(newPopupText, waitMs))) return false;
      console.log(`[${store.name}] new-format order popup shown`);

      const asap = shop.getByRole('button', { name: /pickup\s*·\s*as soon as possible/i }).first();
      if (await isVisible(asap, 1500)) {
        // Store open
        await asap.click();
      } else {
        // Store closed: Later -> Tomorrow -> first time slot -> "Choose a time"
        const later = shop.getByRole('button', { name: 'Later', exact: true }).first();
        if (await isVisible(later, 1500)) await later.click({ timeout: 2000 }).catch(() => {});

        const tomorrowBtn = shop.getByRole('button', { name: /^tomorrow/i }).first();
        if (await isVisible(tomorrowBtn, 2000)) await tomorrowBtn.click({ timeout: 2000 }).catch(() => {});

        const popupSlot = shop
          .getByRole('button', { name: /^\d{1,2}(:\d{2})?\s?[ap]m$/i })
          .locator('visible=true')
          .first();
        if (await isVisible(popupSlot, 6000)) {
          await popupSlot.click();
          console.log(`[${store.name}] picked a time slot`);
        } else {
          console.log(`[${store.name}] no time slots found`);
        }

        // FIX: after picking a time, the popup's own "Choose a time" button must be clicked.
        // "last" = the one inside the popup (the page behind also has "Choose a time" buttons)
        let confirmed = false;
        const chooseBtn = shop.getByRole('button', { name: /^choose a time$/i }).last();
        if (await isVisible(chooseBtn, 3000)) {
          await expect(chooseBtn).toBeEnabled({ timeout: 3000 }).catch(() => {});
          if (await chooseBtn.isEnabled().catch(() => false)) {
            console.log(`[${store.name}] confirming schedule via "Choose a time"`);
            await chooseBtn.click({ timeout: 3000 }).catch(() => {});
            confirmed = true;
          }
        }

        // Fallback: a button reading "Pickup · Tomorrow 4:15 pm"
        if (!confirmed) {
          const scheduledBtn = shop
            .getByRole('button', { name: /pickup\s*·\s*(today|tomorrow|mon|tue|wed|thu|fri|sat|sun)/i })
            .last();
          if (await isVisible(scheduledBtn, 3000)) {
            const label = ((await scheduledBtn.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
            console.log(`[${store.name}] confirming schedule via "${label}"`);
            await scheduledBtn.click({ timeout: 3000 }).catch(() => {});
          }
        }
      }

      const closed = await newPopupText
        .waitFor({ state: 'hidden', timeout: 6000 })
        .then(() => true)
        .catch(() => false);
      if (!closed) {
        console.log(`[${store.name}] popup still open, using "View the menu"`);
        const viewMenu = shop.getByRole('button', { name: /view the menu|just browse the menu/i }).first();
        if (await isVisible(viewMenu, 1000)) await viewMenu.click().catch(() => {});
        await newPopupText.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
      }
      return true;
    };

    const newPopupHandled = await handleNewPopup(4000);

    // ---- PickUp, only if present ----
    // Some sites show a popup with PickUp while the page behind also has a PickUp toggle,
    // so click the one INSIDE the popup when the popup is there.
    if (newPopupHandled) {
      // new-format popup already handled above, nothing to do here
    } else if (await isVisible(orderTypeMsg(shop), 10000)) {
      const popupBox = shop
        .locator('div')
        .filter({ has: pickUpBtn(shop) })
        .filter({ hasText: /select one of the order types/i })
        .last();
      await pickUpBtn(popupBox).first().click();
      await orderTypeMsg(shop).waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    } else if (await isVisible(pickUpBtn(shop).locator('visible=true'), 5000)) {
      await pickUpBtn(shop).locator('visible=true').first().click();
    } else {
      console.log(`[${store.name}] no PickUp option, continuing`);
    }

    // ---- Schedule (Tomorrow + first time slot), only if the site asks for it ----
    const tomorrow = shop.getByText(/^tomorrow$/i).first();
    if (await isVisible(tomorrow, 3000)) {
      await tomorrow.click();

      // A slot is exactly a time like "11:45 AM". The ^...$ anchors stop it matching
      // opening hours such as "5:00 PM - 9:00 PM" on the page behind the popup.
      const slot = shop.getByText(/^\d{1,2}:\d{2}\s?[ap]m$/i).locator('visible=true').first();
      if (await isVisible(slot, 5000)) {
        await slot.click();
      } else {
        console.log(`[${store.name}] no time slots found after selecting Tomorrow`);
      }

      // Confirm Schedule stays disabled until a slot is chosen, so this also checks the slot click worked
      const confirmSchedule = shop.getByRole('button', { name: /confirm schedule/i }).first();
      if (await isVisible(confirmSchedule, 3000)) await confirmSchedule.click();
    }

    // ---- Find priced menu items ----
    // When the store has no itemSelector, also accept the new-format menu layout (items are not links there)
    const allItems = store.itemSelector
      ? shop.locator(store.itemSelector)
      : shop
          .getByRole('link')
          .filter({ hasText: /\$\s*\d/ })
          .or(shop.locator('[id^="menu-"] .grid > li .flex.min-w-0').filter({ hasText: /\$\s*\d/ }));
    await allItems.first().waitFor({ timeout: 15000 });

    let goodIndex = await pickIndex(allItems);

    // Fallback: click each category button and take the first non-deal item on screen
    if (goodIndex < 0) {
      const btns = shop.getByRole('button');
      const count = Math.min(await btns.count(), 60);
      const categories = [];
      for (let i = 0; i < count; i++) {
        const b = btns.nth(i);
        if (!(await b.isVisible().catch(() => false))) continue;
        const text = (await b.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
        if (!text || text.length > 30 || /\$/.test(text)) continue;
        if (BAD.test(text) || NOT_CATEGORY.test(text)) continue;
        if (!categories.includes(text)) categories.push(text);
      }
      console.log(`[${store.name}] categories:`, categories);

      for (const category of categories.slice(0, 8)) {
        await shop.getByRole('button', { name: category, exact: true }).first()
          .click({ timeout: 3000 }).catch(() => {});
        await shop.waitForTimeout(1000);
        goodIndex = await pickOnScreen(allItems);
        if (goodIndex >= 0) break;
      }
    }

    console.log(`[${store.name}] items found: ${await allItems.count()}, picking #${goodIndex}`);
    expect(goodIndex, 'no non-deal item found').toBeGreaterThanOrEqual(0);
    await allItems.nth(goodIndex).click();

    // FIX: the schedule popup can appear when an item is clicked: set it, then re-open the item
    if (await handleNewPopup(1500)) {
      await allItems.nth(goodIndex).click().catch(() => {});
    }

    // ---- Add-on (first one, if any) ----
    const addOn = shop
      .getByRole('button', { name: /^add\b/i })
      .filter({ hasNotText: /add to cart/i })
      .first();
    if (await isVisible(addOn, 1500)) await addOn.click();

    // ---- Required choices (size etc.): first option in each radio group ----
    const groups = await shop
      .locator('input[type=radio]')
      .evaluateAll((els) => [...new Set(els.map((e) => e.name))])
      .catch(() => []);
    for (const g of groups) {
      await shop.locator(`input[type=radio][name="${g}"]`).first().check({ force: true }).catch(() => {});
    }

    // FIX: popup can also appear around Add to cart / Open cart / Checkout
    await handleNewPopup(800);
    const addToCartBtn = shop.getByRole('button', { name: /add to cart/i }).first();
    await addToCartBtn.click();
    if (await handleNewPopup(1200)) {
      if (await isVisible(addToCartBtn, 1500)) await addToCartBtn.click();
    }

    await shop.getByRole('button', { name: /open cart/i }).first().click();
    const checkoutEl = shop
      .getByRole('link', { name: /checkout/i })
      .or(shop.getByRole('button', { name: /checkout/i }))
      .first();
    await handleNewPopup(500);
    await checkoutEl.click();
    if (await handleNewPopup(1200)) {
      await checkoutEl.click().catch(() => {});
    }

    // ---- Checkout: guest or login, whichever the site/credentials allow ----
    const prefix = store.loginEnv ?? 'TEST';
    const phone = process.env[`${prefix}_PHONE`];
    const pass = process.env[`${prefix}_PASSWORD`];
    const wantsGuest = store.checkout === 'guest' || (store.checkout !== 'login' && !(phone && pass));

    const guestLink = shop.getByRole('link', { name: /order as guest|continue as guest/i }).first();
    const password = shop.locator('input[type=password]').first();

    if (wantsGuest && (await isVisible(guestLink, 8000))) {
      await guestLink.click();

      const guestEmail = process.env.TEST_EMAIL ?? 'test@example.com';
      const guestPhone = process.env.TEST_PHONE ?? '9824790012';

      const firstName = shop.getByRole('textbox', { name: /first name/i }).first();
      await firstName.waitFor({ state: 'visible', timeout: 10000 });
      await firstName.fill('Tester');
      await shop.getByRole('textbox', { name: /last name/i }).first().fill('tester');

      const emailField = shop.getByRole('textbox', { name: /email/i }).first();
      await emailField.fill(guestEmail);

      // Phone: the last VISIBLE #phoneNo (the login screen can leave a hidden/older one in the page).
      // Fallback: a phone/mobile textbox whose name does not contain "email".
      let phoneField = shop.locator('#phoneNo').locator('visible=true').last();
      if (!(await isVisible(phoneField, 3000))) {
        phoneField = shop.getByRole('textbox', { name: /^(?!.*email).*(phone|mobile)/i }).last();
      }
      await phoneField.fill(guestPhone);

      // Check the form really holds what we typed (digits only, in case the field adds spaces)
      expect(await firstName.inputValue(), 'first name not filled').toBe('Tester');
      expect(await emailField.inputValue(), 'email not filled').toBe(guestEmail);
      expect(
        (await phoneField.inputValue()).replace(/\D/g, ''),
        'phone not filled'
      ).toBe(guestPhone.replace(/\D/g, ''));

      const confirmGuest = shop.getByRole('button', { name: /confirm as guest/i }).first();
      await confirmGuest.click();

      // If the form is rejected (validation error), the button stays and the test fails here
      await expect(confirmGuest, 'guest form was not accepted').toBeHidden({ timeout: 10000 });
    } else if (await isVisible(password, 5000)) {
      expect(phone && pass, `Set ${prefix}_PHONE and ${prefix}_PASSWORD`).toBeTruthy();
      await shop
        .locator('#phoneNo')
        .or(shop.getByRole('textbox', { name: /^(?!.*email).*(phone|mobile)|username/i }))
        .locator('visible=true')
        .last()
        .fill(phone);
      await password.fill(pass);
      await shop.getByRole('button', { name: /log ?in|sign ?in/i }).first().click();
    }

    // ---- Payment (only for stores with pay: true) ----
    if (store.pay && (await isVisible(shop.locator(STRIPE_FRAME), 15000))) {
      const stripe = shop.frameLocator(STRIPE_FRAME).first();
      await stripe.getByRole('textbox', { name: 'Card number' }).fill('4242 4242 4242 4242');
      await stripe.getByRole('textbox', { name: 'Expiration date' }).fill('04 / 44');
      await stripe.getByRole('textbox', { name: 'Security code' }).fill('123');
      await shop.getByRole('button', { name: /confirm and make payment/i }).click();
    } else {
      await expect(shop).toHaveURL(/checkout/i);
    }
  });
}