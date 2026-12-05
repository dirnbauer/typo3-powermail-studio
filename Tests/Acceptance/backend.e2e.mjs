/**
 * Form Studio in the real backend, end to end:
 * create a form from the contact template, add a field, add the rule "Show <field> when Topic is
 * Sales", save, open the preview and see the field appear and disappear with the answer, then
 * rename and delete the form again.
 *
 *   WEBCON_FORMS_E2E_USER=<backend user> WEBCON_FORMS_E2E_PASSWORD_FILE=<file with the password> \
 *     node --test packages/webcon_forms/Tests/Acceptance/backend.e2e.mjs
 *
 * In the lab, packages/webcon_forms/Build/e2e.sh creates such a user for the run and removes it again.
 *
 * Optional: BASE_URL (default https://webconsulting-typo3-lab.ddev.site), SCREENSHOTS (a folder
 * for overview, editor and logic screenshots), SITE (default desiderio).
 * Needs Playwright from the lab's root (node_modules) and a backend user with access to the module.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(fileURLToPath(new URL('../../../../package.json', import.meta.url)));
const { chromium } = require('@playwright/test');

const base = process.env.BASE_URL ?? 'https://webconsulting-typo3-lab.ddev.site';
const site = process.env.SITE ?? 'desiderio';
const user = process.env.WEBCON_FORMS_E2E_USER;
const passwordFile = process.env.WEBCON_FORMS_E2E_PASSWORD_FILE;
const screenshots = process.env.SCREENSHOTS ?? '';
const title = `Form Studio E2E ${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}`;

let browser;
let context;
before(async () => {
  assert.ok(user && passwordFile, 'WEBCON_FORMS_E2E_USER and WEBCON_FORMS_E2E_PASSWORD_FILE are needed');
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, ignoreHTTPSErrors: true });
});
after(async () => { await browser?.close(); });

const shoot = async (target, name) => {
  if (screenshots !== '') {
    await target.screenshot({ path: join(screenshots, `${name}.png`), fullPage: false });
  }
};

/** The module's iframe, once the given selector is in it. */
async function moduleFrame(page, selector) {
  const handle = await page.waitForSelector('iframe[name="list_frame"]', { timeout: 30000 });
  const frame = await handle.contentFrame();
  await frame.waitForSelector(selector, { timeout: 30000 });
  return frame;
}

test('a form is built in Form Studio and its rule works in the frontend', async () => {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));

  // Log in with username and password.
  await page.goto(`${base}/typo3/login?loginProvider=1433416747`);
  await page.fill('#t3-username', user);
  await page.fill('#t3-password', readFileSync(passwordFile, 'utf8').trim());
  await Promise.all([page.waitForURL(/\/typo3\/(main|module)/, { timeout: 30000 }), page.click('#t3-login-submit')]);

  // Overview.
  await page.goto(`${base}/typo3/module/content/forms?site=${site}`);
  let frame = await moduleFrame(page, '.wf-table');
  await shoot(page, 'overview');
  const before = await frame.locator('[data-form]').count();

  // Create from the contact template: the app opens the editor.
  await frame.click('[data-new]');
  await frame.fill('[data-create-name]', title);
  await frame.locator('.wf-template', { hasText: 'Contact form' }).click();
  await frame.click('[data-create] button[type="submit"]');
  frame = await moduleFrame(page, '.wf-outline__field');
  assert.match(frame.url(), /\/forms\/edit\?/);

  // Add a text field "Company name" and move it above the send button.
  await frame.locator('[data-add-field]').first().click();
  await frame.locator('[data-types] .wf-types__type', { hasText: /input/i }).first().click();
  const label = frame.locator('[data-inspector] input').first();
  await label.fill('Company name');
  await label.blur();
  const handle = frame.locator('.wf-outline__field', { hasText: 'Company name' }).locator('[data-handle]');
  await handle.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');

  // "Show only when …": the rule reads the nearest choice field above (Topic); choose "Sales".
  await frame.getByRole('button', { name: 'Show only when …' }).click();
  await frame.waitForSelector('webcon-forms-logic .wf-rule');
  const rule = frame.locator('.wf-rule').last();
  await rule.locator('[data-part="source"]').selectOption({ label: 'Topic' });
  await rule.locator('[data-part="value"]').selectOption({ label: 'Sales' });
  assert.equal(await rule.locator('[role="group"]').getAttribute('aria-label'), 'Show Company name when Topic is Sales');
  await shoot(page, 'logic');

  await frame.click('[data-save]');
  await frame.waitForFunction(() => document.querySelector('.wf-bar__saved')?.textContent.trim() === 'Saved', null, { timeout: 30000 });
  await frame.click('#wf-tab-build');
  await frame.locator('.wf-outline__field', { hasText: 'Company name' }).locator('[data-select]').click();
  await shoot(page, 'editor');

  // The saved form, as the server has it now.
  const formUid = Number(new URL(frame.url()).searchParams.get('form'));
  const urls = JSON.parse(await frame.locator('webcon-forms-app').getAttribute('urls'));
  const saved = await (await page.request.get(new URL(`${urls.webcon_forms_get}&form=${formUid}`, base).toString())).json();
  const company = saved.pages.flatMap(p => p.fields).find(field => field.label === 'Company name');
  assert.ok(company, 'the new field is saved');
  assert.equal(saved.rules.length, 1);
  assert.deepEqual([saved.rules[0].action, saved.rules[0].target.id, saved.rules[0].when[0].operator, saved.rules[0].when[0].value], ['show', company.id, 'is', 'sales']);
  assert.notEqual(saved.meta.preview.url, '', 'a preview URL');

  // The frontend: hidden at first, shown for Sales, hidden again for Support.
  const preview = await context.newPage();
  const response = await preview.goto(saved.meta.preview.url);
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['x-robots-tag'], 'noindex, nofollow');
  const field = preview.locator(`[name="tx_powermail_pi1[field][${company.marker}]"]`);
  await field.waitFor({ state: 'attached' });
  assert.equal(await field.isVisible(), false, 'hidden before Topic is answered');
  const topic = preview.locator('[name="tx_powermail_pi1[field][topic]"]');
  await topic.selectOption('sales');
  await field.waitFor({ state: 'visible', timeout: 15000 });
  await shoot(preview, 'frontend-shown');
  await topic.selectOption('support');
  await field.waitFor({ state: 'hidden', timeout: 15000 });
  await shoot(preview, 'frontend-hidden');
  await preview.close();

  // Back to the overview: rename, then delete.
  await page.goto(`${base}/typo3/module/content/forms?site=${site}`);
  frame = await moduleFrame(page, `[data-form="${formUid}"]`);
  await frame.click(`[data-form="${formUid}"] [data-rename]`);
  await frame.fill(`[data-form="${formUid}"] [data-rename-input]`, `${title} (renamed)`);
  await page.keyboard.press('Enter');
  await frame.waitForFunction(uid => document.querySelector(`[data-form="${uid}"] [data-open]`)?.textContent.endsWith('(renamed)'), formUid, { timeout: 15000 });
  await frame.click(`[data-form="${formUid}"] [data-remove]`);
  await frame.click('[data-remove-confirm]');
  await frame.waitForFunction(uid => document.querySelector(`[data-form="${uid}"]`) === null, formUid, { timeout: 15000 });
  assert.equal(await frame.locator('[data-form]').count(), before);
  assert.deepEqual(errors, []);
});
