/**
 * The interface in a real browser, against the design harness (Build/Harness).
 *
 *   node --test Tests/Browser/interface.browser.mjs
 *
 * Needs the harness served (see Build/Harness/README.md) and Playwright with
 * axe from the project the extension is developed in:
 *   HARNESS_URL       default https://webconsulting-typo3-lab.ddev.site/_assets/webcon-forms-dev/Build/Harness
 *   PLAYWRIGHT_FROM   a package.json next to node_modules with @playwright/test and @axe-core/playwright
 *                     default ../../../../package.json (the lab's root)
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(process.env.PLAYWRIGHT_FROM ?? fileURLToPath(new URL('../../../../package.json', import.meta.url)));
const { chromium } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');
const base = process.env.HARNESS_URL ?? 'https://webconsulting-typo3-lab.ddev.site/_assets/webcon-forms-dev/Build/Harness';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function open(file, width = 1440) {
  const page = await (await browser.newContext({ viewport: { width, height: 1000 }, ignoreHTTPSErrors: true })).newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  await page.goto(`${base}/${file}`, { waitUntil: 'networkidle' });
  return { page, errors };
}

/** WCAG 2.2 A/AA findings inside a region, as short strings. */
async function findings(page, region) {
  // Colours are measured where they come to rest: a button that has just
  // been enabled is still fading in, and axe would measure the fade.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map(animation => animation.finished)));
  const result = await new AxeBuilder({ page }).include(region).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  return result.violations.map(violation => `${violation.id} (${violation.nodes.length}): ${violation.nodes[0].target.join(' ')}`);
}

const firstPage = page => page.evaluate(() => window.harnessDocument.pages[0].fields.map(field => field.label).join(' | '));

test('logic: sentences, problems and both colour schemes are accessible', async () => {
  const { page, errors } = await open('logic.html', 1180);
  await page.waitForSelector('.wf-rule');
  assert.deepEqual(await page.locator('.wf-rule [role="group"]').evaluateAll(groups => groups.map(group => group.getAttribute('aria-label'))), [
    'Show Invoice number when Topic is Billing',
    'Show Phone number when Call me back is filled in',
    'Show Urgent callback slot when Jev Support triage: Urgency is answered with High or Jev Support triage: Frustration scores at least 0.8',
  ]);
  assert.deepEqual(await findings(page, '#logic'), []);
  await page.click('#break');
  assert.equal(await page.locator('#state').textContent(), '5 rules, 2 errors, 3 warnings');
  assert.deepEqual(await findings(page, '#logic'), []);
  await page.click('#scheme');
  assert.deepEqual(await findings(page, '#logic'), [], 'problems in the dark scheme');
  await page.click('#empty');
  assert.deepEqual(await findings(page, '#logic'), []);
  assert.deepEqual(errors, []);
});

test('logic: a rule is built from native controls and settles when its source changes', async () => {
  const { page, errors } = await open('logic.html', 1180);
  await page.waitForSelector('.wf-rule');
  await page.click('[data-part="add-rule"]');
  const rule = page.locator('.wf-rule').last();
  await rule.locator('[data-part="source"]').selectOption({ label: 'Is a complaint' });
  await rule.locator('[data-part="value"]').fill('0.6');
  await rule.locator('[data-part="value"]').blur();
  await rule.locator('[data-part="add-when"]').click();
  await rule.locator('[data-part="join"]').selectOption('any');
  assert.match(await rule.locator('[role="group"]').getAttribute('aria-label'), /^Show Name when Jev Support triage: Is a complaint likelihood is at least 0\.6 or /);
  await page.locator('.wf-rule').first().locator('[data-part="remove-rule"]').click();
  assert.equal(await page.locator('#state').textContent(), '3 rules, 0 errors, 0 warnings');
  assert.deepEqual(errors, []);
});

test('editor: reorder by keyboard and pointer, undo, a new field, a rule from the inspector, save', async () => {
  const { page, errors } = await open('editor.html');
  await page.waitForSelector('.wf-outline__field');

  // Keyboard: lift Topic, two up, drop. One history step, focus stays on the handle.
  await page.focus('[data-field="field-9003"] [data-handle]');
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.locator('[role="status"]').textContent(), 'Topic, position 1 of 6 on Your request');
  await page.keyboard.press('Space');
  assert.equal(await firstPage(page), 'Topic | Name | Email | Invoice number | Call me back | Phone number');
  assert.equal(await page.evaluate(() => document.activeElement?.closest('[data-field]')?.dataset.field), 'field-9003');

  // Escape puts a lifted field back.
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.querySelector('webcon-forms-editor').draft.pages[0].fields[0].label), 'Topic');

  await page.locator('.wf-bar__state button', { hasText: 'Undo' }).click();
  assert.equal(await firstPage(page), 'Name | Email | Topic | Invoice number | Call me back | Phone number');

  // A new choice field starts with options; marker and option value follow what is typed.
  await page.click('[data-add-field="page-3001"]');
  await page.click('.wf-types__type:has-text("Radio buttons")');
  await page.locator('[data-inspector] input').first().fill('Preferred contact');
  await page.locator('[data-inspector] input').first().blur();
  await page.locator('[data-option="0"] input').first().fill('By email');
  await page.locator('[data-option="0"] input').first().blur();
  const added = await page.evaluate(() => { const field = window.harnessDocument.pages[0].fields.at(-1); return [field.label, field.marker, field.options[0].value]; });
  assert.deepEqual(added, ['Preferred contact', 'preferred_contact', 'by_email']);
  assert.deepEqual(await findings(page, '#logic'), [], 'build view');

  // "Show only when …" writes the rule and opens it in the logic view.
  await page.click('text=Show only when …');
  await page.waitForSelector('webcon-forms-logic .wf-rule');
  assert.equal(await page.locator('.wf-rule').last().locator('[role="group"]').getAttribute('aria-label'), 'Show Preferred contact when Call me back is Yes, please call me');

  // Under the rules: the decision this form asks, with the way to it and to a new one.
  assert.equal((await page.locator('.wf-jev__list li').innerText()).replace(/\s+/g, ' '), 'Support triage 1 rule');
  assert.equal(await page.locator('.wf-jev__list a').getAttribute('href'), '#jev-decision-293');
  assert.equal(await page.locator('[data-jev-new]').getAttribute('href'), '#jev-decision-0');
  assert.equal(await page.locator('[data-jev-all]').getAttribute('href'), '#jev-decisions');
  assert.deepEqual(await findings(page, '#logic'), [], 'logic view with Jev');
  // Without the links (an editor who may not open Jev's module) the decision is named, nothing leads away.
  await page.evaluate(() => { document.querySelector('webcon-forms-editor').links = {}; });
  assert.equal(await page.locator('.wf-jev__list li').count(), 1);
  assert.equal(await page.locator('.wf-jev a').count(), 0);
  await page.evaluate(() => { document.querySelector('webcon-forms-editor').links = { settings: '#settings', jevDecisions: '#jev-decisions', jevDecision: '#jev-decision-__DECISION__' }; });

  await page.click('[data-save]');
  await page.waitForFunction(() => document.querySelector('.wf-bar__saved')?.textContent.trim() === 'Saved');

  // Pointer: Phone number above Name.
  await page.click('#wf-tab-build');
  await page.locator('[data-field="field-9006"]').dragTo(page.locator('[data-field="field-9001"]'), { targetPosition: { x: 60, y: 3 } });
  assert.match(await firstPage(page), /^Phone number \| Name \| /);

  await page.click('#wf-tab-delivery');
  assert.deepEqual(await findings(page, '#logic'), [], 'delivery view');
  // Sender and receiver as the site has them; a site without them says so and leads to the settings.
  const facts = () => page.locator('.wf-facts dd').allInnerTexts();
  assert.deepEqual(await facts(), ['Webconsulting <office@webconsulting.at>', 'office@webconsulting.at']);
  assert.equal(await page.locator('[data-delivery-unset]').count(), 0);
  await page.evaluate(() => {
    const editor = document.querySelector('webcon-forms-editor');
    const bare = structuredClone(editor.document);
    bare.meta.defaults = { senderName: '', senderEmail: '', receiverEmail: '' };
    editor.document = bare;
  });
  await page.click('#wf-tab-delivery');
  assert.deepEqual(await facts(), ['Not set', 'Not set']);
  assert.equal(await page.locator('[data-delivery-unset] a').getAttribute('href'), '#settings');
  assert.deepEqual(await findings(page, '#logic'), [], 'delivery view without a sender');
  // Routing: a decision is chosen, and the way to it appears.
  assert.equal(await page.locator('[data-routing-open]').count(), 0);
  await page.locator('.wf-routing select').first().selectOption('293');
  assert.equal(await page.locator('[data-routing-open]').getAttribute('href'), '#jev-decision-293');
  assert.deepEqual(await findings(page, '#logic'), [], 'delivery view with routing');
  await page.locator('.wf-bar__state button', { hasText: 'Undo' }).click();

  // The preview is the saved form: it loads when it is chosen and again after a save, not on every edit.
  await page.evaluate(() => {
    const editor = document.querySelector('webcon-forms-editor');
    const saved = structuredClone(editor.document);
    saved.meta.preview = { url: 'logic.html' };
    saved.hash = 'preview-1';
    editor.document = saved;
    window.previewLoads = 0;
    editor.addEventListener('load', event => { if (event.target.matches('iframe.wf-preview')) { window.previewLoads += 1; } }, true);
  });
  await page.click('#wf-tab-build');
  await page.click('[data-view="preview"]');
  await page.waitForFunction(() => window.previewLoads === 1);
  await page.locator('[data-field="field-9001"] [data-select]').click();
  await page.locator('[data-inspector] input').first().fill('Full name');
  await page.locator('[data-inspector] input').first().blur();
  assert.equal(await page.locator('.wf-canvas__note').textContent(), 'The preview shows the saved form. Save to see your changes.');
  assert.equal(await page.evaluate(() => window.previewLoads), 1);
  await page.click('[data-save]');
  await page.waitForFunction(() => window.previewLoads === 2);
  assert.equal(await page.locator('.wf-canvas__note').count(), 0);
  assert.deepEqual(await findings(page, '#logic'), [], 'preview view');
  assert.deepEqual(errors, []);
});

test('overview: rename, create from a template, delete with the pages named', async () => {
  const { page, errors } = await open('overview.html', 1280);
  await page.waitForSelector('.wf-table');
  const last = () => page.evaluate(() => window.harnessLast);
  assert.deepEqual(await findings(page, '#logic'), []);

  await page.click('[data-form="1402"] [data-rename]');
  await page.keyboard.type('Newsletter sign-up');
  await page.keyboard.press('Enter');
  assert.equal(await last(), 'rename 1402');
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-open')), true, 'focus returns to the name');

  await page.click('[data-form="1401"] [data-rename]');
  await page.keyboard.type('X');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-form="1401"] [data-open]').textContent(), 'Contact');

  await page.click('[data-new]');
  await page.keyboard.type('Event registration');
  await page.locator('.wf-template', { hasText: 'Appointment' }).click();
  assert.deepEqual(await findings(page, '#logic'), [], 'create panel');
  await page.click('[data-create] button[type="submit"]');
  assert.equal(await last(), 'create appointment');

  // Two pages use "Contact": the dialog names them, the safe answer has the focus, Escape closes.
  await page.click('[data-form="1401"] [data-remove]');
  await page.waitForSelector('dialog[open]');
  const said = (await page.locator('dialog').innerText()).replace(/\s+/g, ' ');
  assert.match(said, /2 pages show this form\..*Contact Imprint The 31 mails it received stay\./);
  assert.equal(await page.evaluate(() => document.activeElement?.textContent.trim()), 'Cancel');
  assert.deepEqual(await findings(page, '#logic'), [], 'delete dialog');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-form="1401"]').count(), 1);
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-remove')), true, 'focus returns to Delete');
  await page.click('[data-form="1401"] [data-remove]');
  await page.click('[data-remove-confirm]');
  assert.equal(await last(), 'remove 1401 confirmUsage=true');
  assert.deepEqual(errors, []);
});

test('app: a lock, a conflict kept and a conflict given up, then a save', async () => {
  const { page, errors } = await open('app.html');
  await page.waitForSelector('.wf-table');
  const message = () => page.locator('.wf-message .callout-body').innerText();

  await page.click('[data-form="1403"] [data-rename]');
  await page.keyboard.type('Callback');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.wf-message');
  assert.equal((await message()).trim(), 'Editor Anna is editing this form at the moment.');

  await page.locator('[data-form="1486"] [data-open]').click();
  await page.waitForSelector('.wf-outline__field');
  const rename = async label => {
    await page.click('[data-field="field-9001"] [data-select]');
    await page.locator('[data-inspector] input').first().fill(label);
    await page.locator('[data-inspector] input').first().blur();
  };
  await rename('Full name');
  assert.equal(await page.evaluate(() => window.harnessApp.unsaved), true);

  // Someone else saves first: nothing is written, and the work in the editor survives the message.
  await page.click('#someone');
  await page.click('[data-save]');
  await page.waitForSelector('.wf-message');
  assert.match(await message(), /^Someone else changed this form while you were editing\./);
  assert.deepEqual(await findings(page, '#mount'), []);
  await page.locator('.wf-message__actions button', { hasText: 'Keep editing mine' }).click();
  assert.equal(await page.locator('[data-field="field-9001"] .wf-outline__label').textContent(), 'Full name');

  await page.click('[data-save]');
  await page.waitForSelector('.wf-message');
  await page.locator('.wf-message__actions button', { hasText: 'Load their version' }).click();
  await page.waitForFunction(() => document.querySelector('[data-field="field-9001"] .wf-outline__label')?.textContent === 'Name');
  assert.equal(await page.evaluate(() => window.harnessApp.unsaved), false);

  await rename('Your name');
  await page.click('[data-save]');
  await page.waitForFunction(() => document.querySelector('.wf-bar__saved')?.textContent.trim() === 'Saved');
  assert.equal(await page.evaluate(() => window.harnessApp.unsaved), false);
  assert.deepEqual(errors, []);
});

test('settings: wrong values are named, right ones are saved, the folder shows its title', async () => {
  const { page, errors } = await open('app.html', 1180);
  await page.waitForSelector('.wf-table');
  await page.click('#settings');
  await page.waitForSelector('.wf-settings');
  assert.deepEqual(await findings(page, '#mount'), []);
  assert.equal(await page.locator('.wf-page__title').first().textContent(), 'Forms');
  assert.equal(await page.locator('.wf-settings button[type="submit"]').isDisabled(), true, 'nothing to save yet');

  // An address that is none: nothing is sent, the field is marked and takes the focus.
  const sender = page.locator('#wf-setting-sender-email');
  await sender.fill('office@');
  await sender.blur();
  await page.click('.wf-settings button[type="submit"]');
  assert.equal(await sender.getAttribute('aria-invalid'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'wf-setting-sender-email');
  assert.equal((await page.locator('.wf-settings__actions [role="status"]').textContent()).trim(), 'Please correct the marked fields.');
  assert.deepEqual(await findings(page, '#mount'), [], 'with a marked field');

  // A privacy checkbox asks for its page.
  await sender.fill('forms@webconsulting.at');
  await sender.blur();
  await page.locator('.wf-check', { hasText: 'privacy checkbox' }).locator('input').check();
  await page.click('.wf-settings button[type="submit"]');
  assert.equal(await page.locator('#wf-setting-newForm-privacyPage').getAttribute('aria-invalid'), 'true');
  await page.locator('#wf-setting-newForm-privacyPage').fill('45');
  await page.locator('#wf-setting-newForm-privacyPage').blur();
  await page.locator('#wf-setting-mailStoragePid').fill('730');
  await page.locator('#wf-setting-mailStoragePid').blur();
  assert.equal(await page.evaluate(() => window.harnessApp.unsaved), true);

  await page.click('.wf-settings button[type="submit"]');
  await page.waitForFunction(() => document.querySelector('.wf-settings__actions [role="status"]')?.textContent.trim() === 'Saved');
  assert.equal(await page.evaluate(() => window.harnessApp.unsaved), false);
  assert.deepEqual(await page.locator('.wf-page__title').allTextContents(), ['Forms', 'Received mails', 'Privacy']);
  assert.deepEqual(errors, []);
});
