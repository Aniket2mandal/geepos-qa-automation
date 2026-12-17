// import { test, expect } from '@playwright/test';

// const BAD = /deal|offer|most liked/i;
// const NOT_CATEGORY = /^(log ?in|sign ?(in|up)|pick ?up|delivery|dine ?in|call|directions|hours|book|home|contact|about|cart|open cart|checkout|skip|add|x add|confirm|today|tomorrow|search|close|menu|schedule|more info|pizza boys|lunch\/dinner|merchandise)/i;
// const TIME = /\d{1,2}:\d{2}\s?[ap]m/i;

// // Polls instead of waitFor, so a missing optional element is not shown as a red failure in the trace
// const isVisible = async (locator, timeout = 5000) => {
//   const end = Date.now() + timeout;
//   while (Date.now() < end) {
//     if (await locator.isVisible().catch(() => false)) return true;
//     await new Promise((r) => setTimeout(r, 250));
//   }
//   return false;
// };

// test('pizzaboyz order flow', async ({ page }) => {
//   await page.goto('https://pizzaboyz.com.au/');

//   // ---- Open ordering site (popup) ----
//   const popupPromise = page.waitForEvent('popup');
//   await page.getByRole('link', { name: 'Order Now' }).first().click();
//   const shop = await popupPromise;
//   await shop.waitForLoadState('domcontentloaded');
//   await shop.bringToFront();

//   // ---- Order type popup: click PickUp INSIDE the popup (page also has a PickUp toggle behind it) ----
//   const popupText = shop.getByText(/select one of the order types/i).first();

//   if (await isVisible(popupText, 20000)) {
//     const popupBox = shop
//       .locator('div')
//       .filter({ has: shop.getByRole('button', { name: 'PickUp', exact: true }) })
//       .filter({ hasText: /select one of the order types/i })
//       .last();

//     await popupBox.getByRole('button', { name: 'PickUp', exact: true }).click();
//     await popupText.waitFor({ state: 'hidden', timeout: 5000 });
//   } else {
//     console.log('Order type popup did not appear, continuing');
//   }

//   // ---- Schedule (Tomorrow), only if the site asks for it ----
//   const tomorrow = shop.getByText(/^tomorrow$/i).first();
//   if (await isVisible(tomorrow, 3000)) {
//     await tomorrow.click();
//     const slot = shop.getByText(TIME).first();
//     if (await isVisible(slot, 3000)) await slot.click();
//     const confirmSchedule = shop.getByRole('button', { name: /confirm schedule/i }).first();
//     if (await isVisible(confirmSchedule, 3000)) await confirmSchedule.click();
//   } else {
//     console.log('No schedule option, continuing');
//   }

//   // ---- Collect categories (buttons), skipping Deals / Offers / Most liked ----
//   const btnLoc = shop.getByRole('button');
//   const btnCount = Math.min(await btnLoc.count(), 60);
//   const categories = [];
//   for (let i = 0; i < btnCount; i++) {
//     const btn = btnLoc.nth(i);
//     if (!(await btn.isVisible().catch(() => false))) continue;
//     const text = (await btn.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
//     if (!text || text.length > 30 || /\$/.test(text)) continue;
//     if (BAD.test(text) || NOT_CATEGORY.test(text)) continue;
//     if (!categories.includes(text)) categories.push(text);
//   }
//   console.log('Categories found:', categories);
//   if (categories.length === 0) categories.push(null); // no categories: use what is on screen

//   // ---- Pick first category, then first item on screen that is not a deal/offer ----
//   const addToCart = shop.getByRole('button', { name: /add to cart/i }).first();
//   const items = shop.getByRole('link').filter({ hasText: /\$\s*\d/ });
//   const viewportHeight = shop.viewportSize()?.height ?? 720;
//   const tried = [];
//   let added = false;

//   for (const category of categories.slice(0, 8)) {
//     if (added) break;

//     if (category) {
//       try {
//         await shop.getByRole('button', { name: category, exact: true }).first().click({ timeout: 3000 });
//       } catch {
//         tried.push(`[${category}] -> category click failed`);
//         continue;
//       }
//       await shop.waitForTimeout(1000); // let the page scroll to that category
//     }

//     // items currently on screen (the clicked category scrolls into view)
//     const count = Math.min(await items.count(), 60);
//     const onScreen = [];
//     for (let i = 0; i < count && onScreen.length < 6; i++) {
//       const box = await items.nth(i).boundingBox().catch(() => null);
//       if (box && box.y >= 0 && box.y + box.height <= viewportHeight) onScreen.push(i);
//     }
//     if (onScreen.length === 0) tried.push(`[${category}] -> no priced items on screen`);

//     for (const i of onScreen) {
//       const item = items.nth(i);
//       const label = (await item.innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 50);

//       // only the item's own text is checked for deal/offer
//       if (BAD.test(label)) {
//         tried.push(`[${category}] #${i} "${label}" -> skipped (deal/offer)`);
//         continue;
//       }
//       try {
//         await item.click({ timeout: 3000 });
//       } catch {
//         tried.push(`[${category}] #${i} "${label}" -> click failed`);
//         continue;
//       }
//       if (!(await isVisible(addToCart, 4000))) {
//         tried.push(`[${category}] #${i} "${label}" -> no "Add to Cart" appeared`);
//         await shop.keyboard.press('Escape');
//         continue;
//       }
//       console.log(`picked [${category}] "${label}"`);
//       added = true;
//       break;
//     }
//   }

//   if (!added) console.log('TRIED:\n' + tried.join('\n'));
//   expect(added, 'no non-deal menu item opened').toBeTruthy();

//   // ---- Add-on (e.g. extra cheese), first one if any ----
//   const addOn = shop
//     .getByRole('button', { name: /^add\b/i })
//     .filter({ hasNotText: /add to cart/i })
//     .first();
//   if (await isVisible(addOn, 1500)) await addOn.click();

//   // ---- Required choices (size etc.): first option in each radio group ----
//   const groups = await shop
//     .locator('input[type=radio]')
//     .evaluateAll((els) => [...new Set(els.map((e) => e.name))])
//     .catch(() => []);
//   for (const g of groups) {
//     await shop.locator(`input[type=radio][name="${g}"]`).first().check({ force: true }).catch(() => {});
//   }

//   await addToCart.click();
//   await shop.getByRole('button', { name: /open cart/i }).click();
//   await shop.getByRole('link', { name: /checkout/i }).click();

//   // ---- Guest checkout, only if the login/guest screen appears ----
//   const guestLink = shop.getByRole('link', { name: /order as guest/i }).first();
//   if (await isVisible(guestLink, 8000)) {
//     await guestLink.click();

//     await shop.getByRole('textbox', { name: 'First Name' }).fill('Tester');
//     await shop.getByRole('textbox', { name: 'Last Name' }).fill('tester');
//     await shop.getByRole('textbox', { name: /email/i }).fill(process.env.TEST_EMAIL ?? 'test@example.com');
//     await shop.locator('#phoneNo').fill(process.env.TEST_PHONE ?? '9824790012');
//     await shop.getByRole('button', { name: /confirm as guest/i }).click();
//   }

//   // ---- Stripe card (iframe name changes every run, so match the prefix) ----
//   const stripeIframe = shop.locator('iframe[name^="__privateStripeFrame"]').first();
//   if (await isVisible(stripeIframe, 15000)) {
//     const stripe = shop.frameLocator('iframe[name^="__privateStripeFrame"]').first();
//     await stripe.getByRole('textbox', { name: 'Card number' }).fill('4242 4242 4242 4242');
//     await stripe.getByRole('textbox', { name: 'Expiration date' }).fill('04 / 44');
//     await stripe.getByRole('textbox', { name: 'Security code' }).fill('123');

//     await shop.getByRole('button', { name: /confirm and make payment/i }).click();
//   } else {
//     console.log('Stripe form did not appear');
//   }
// });

import { test, expect } from '@playwright/test';
import { stores } from '../stores.js';

const BAD = /deal|offer|most liked/i;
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

// Index of the first item that is not under a deal/offer section (-1 if none)
const pickIndex = (items) =>
  items.evaluateAll((els, src) => {
    const bad = new RegExp(src, 'i');
    const headings = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')];
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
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
  }, BAD.source);

// Fallback: first item fully on screen whose own text/link is not deal/offer
const pickOnScreen = (items) =>
  items.evaluateAll((els, src) => {
    const bad = new RegExp(src, 'i');
    for (let i = 0; i < els.length; i++) {
      const r = els[i].getBoundingClientRect();
      if (!r.width || !r.height || r.top < 0 || r.bottom > window.innerHeight) continue;
      if (bad.test(`${els[i].innerText} ${els[i].getAttribute('href') ?? ''}`)) continue;
      return i;
    }
    return -1;
  }, BAD.source);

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

    // ---- PickUp, only if present ----
    // Some sites show a popup with PickUp while the page behind also has a PickUp toggle,
    // so click the one INSIDE the popup when the popup is there.
    if (await isVisible(orderTypeMsg(shop), 10000)) {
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
    const allItems = store.itemSelector
      ? shop.locator(store.itemSelector)
      : shop.getByRole('link').filter({ hasText: /\$\s*\d/ });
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

    await shop.getByRole('button', { name: /add to cart/i }).first().click();
    await shop.getByRole('button', { name: /open cart/i }).first().click();
    await shop
      .getByRole('link', { name: /checkout/i })
      .or(shop.getByRole('button', { name: /checkout/i }))
      .first()
      .click();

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