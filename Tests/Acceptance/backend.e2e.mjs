/**
 * Powermail Studio in the real backend, end to end:
 * set the site's mail defaults on the overview (as an administrator, without leaving it), create a
 * form from the contact template with the DocHeader's "New form", add a field and the rule "Show
 * <field> when Topic is Sales", save with the DocHeader's Save, open the preview and see the field
 * appear and disappear with the answer, then rename, hide, show, duplicate and delete through the
 * row's icon buttons, found by their accessible names. The mail defaults are put back as they were.
 *
 *   POWERMAIL_STUDIO_E2E_USER=<backend user> POWERMAIL_STUDIO_E2E_PASSWORD_FILE=<file with the password> \
 *     node --test packages/webcon_forms/Tests/Acceptance/backend.e2e.mjs
 *
 * In the lab, packages/webcon_forms/Build/e2e.sh creates such a user for the run and removes it again.
 *
 * Optional: BASE_URL (default https://webconsulting-typo3-lab.ddev.site), SITE (default desiderio),
 * SCREENSHOTS (a folder: the design review's screenshots of overview, new-form panel, editor and
 * settings, light and dark, 1600 and 1100 pixels wide).
 * Needs Playwright from the lab's root (node_modules) and a backend user with access to the module.
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(fileURLToPath(new URL('../../../../package.json', import.meta.url)));
const { chromium } = require('@playwright/test');

const base = process.env.BASE_URL ?? 'https://webconsulting-typo3-lab.ddev.site';
const site = process.env.SITE ?? 'desiderio';
const user = process.env.POWERMAIL_STUDIO_E2E_USER;
const passwordFile = process.env.POWERMAIL_STUDIO_E2E_PASSWORD_FILE;
// Optional: a second backend user, the other person who has a form open (Build/e2e.sh creates one).
const secondUser = process.env.POWERMAIL_STUDIO_E2E_USER2 ?? '';
const secondPasswordFile = process.env.POWERMAIL_STUDIO_E2E_PASSWORD_FILE2 ?? '';
const screenshots = process.env.SCREENSHOTS ?? '';
const title = `Powermail Studio E2E ${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}`;

let browser;
let context;
before(async () => {
  assert.ok(user && passwordFile, 'POWERMAIL_STUDIO_E2E_USER and POWERMAIL_STUDIO_E2E_PASSWORD_FILE are needed');
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, ignoreHTTPSErrors: true });
});
after(async () => { await browser?.close(); });

const shoot = async (target, name) => {
  if (screenshots !== '') {
    // Icons arrive from the icon registry a moment after the element: let them settle.
    await target.waitForTimeout(800);
    await target.screenshot({ path: join(screenshots, `${name}.png`), fullPage: false });
  }
};

/** The lab's settings file of the site, when the journey runs next to it (to prove it is left as it was). */
const settingsFile = fileURLToPath(new URL(`../../../../config/sites/${site}/settings.yaml`, import.meta.url));

async function login(page, name, file) {
  await page.goto(`${base}/typo3/login?loginProvider=1433416747`);
  await page.fill('#t3-username', name);
  await page.fill('#t3-password', readFileSync(file, 'utf8').trim());
  await Promise.all([page.waitForURL(/\/typo3\/(main|module)/, { timeout: 30000 }), page.click('#t3-login-submit')]);
}

/** Give the module body (the overview's width) the given width, whatever the backend's sidebar takes. */
async function setBodyWidth(page, target) {
  let width = target + 300;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await page.setViewportSize({ width, height: 1000 });
    const frame = await moduleFrame(page, '.ps-overview');
    await frame.waitForTimeout(250);
    const body = await frame.locator('.ps-overview').evaluate(element => Math.round(element.getBoundingClientRect().width));
    if (Math.abs(body - target) <= 2) {
      return frame;
    }
    width += target - body;
  }
  throw new Error(`the module body does not reach ${target} px`);
}

/** Every row's five actions lie inside the table's container, which does not scroll sideways. */
async function actionsFit(frame) {
  return frame.evaluate(() => {
    const fit = document.querySelector('.table-fit');
    const box = fit.getBoundingClientRect();
    const problems = [];
    document.querySelectorAll('tbody tr').forEach(row => {
      const buttons = row.querySelectorAll('.col-control .btn');
      if (buttons.length !== 5) {
        problems.push(`${row.dataset.form}: ${buttons.length} buttons`);
      }
      buttons.forEach(button => {
        const r = button.getBoundingClientRect();
        if (r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.width < 20) {
          problems.push(button.getAttribute('aria-label'));
        }
      });
    });
    document.querySelectorAll('.ps-cell-name').forEach(cell => {
      if (cell.scrollWidth > cell.clientWidth + 1) {
        problems.push(`${cell.closest('tr').dataset.form}: name cell overflows`);
      }
    });
    if (fit.scrollWidth > fit.clientWidth) {
      problems.push(`overflow ${fit.scrollWidth - fit.clientWidth}px`);
    }
    return problems;
  });
}

/** The module's iframe, once the given selector is in it. */
async function moduleFrame(page, selector) {
  const handle = await page.waitForSelector('iframe[name="list_frame"]', { timeout: 30000 });
  const frame = await handle.contentFrame();
  await frame.waitForSelector(selector, { timeout: 30000 });
  return frame;
}

test('Powermail Studio: mail defaults, a form with a rule, and the row actions by their names', async () => {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  const settingsBefore = existsSync(settingsFile) ? readFileSync(settingsFile, 'utf8') : null;

  // Log in with username and password.
  await login(page, user, passwordFile);

  // Overview: one heading, the DocHeader's "New form" and "Settings".
  await page.goto(`${base}/typo3/module/content/powermail-studio?site=${site}`);
  let frame = await moduleFrame(page, '.ps-table');
  assert.match(await frame.locator('h1').innerText(), /^Forms of /);
  assert.equal(await frame.locator('h1').count(), 1);
  assert.equal(await frame.locator('.module-docheader [data-powermail-studio-action="new"]').count(), 1);
  assert.equal(await frame.locator('.module-docheader a', { hasText: 'Settings' }).count(), 1);
  const urls = JSON.parse(await frame.locator('powermail-studio-app').getAttribute('urls'));
  // "12 mails received" leads to Powermail's mail list on the folder, filtered to the form.
  const links = JSON.parse(await frame.locator('powermail-studio-app').getAttribute('links'));
  const mailsLink = new URL(links.mails, base);
  assert.match(mailsLink.pathname, /\/module\/powermail\/list$/);
  assert.equal(mailsLink.searchParams.get('id'), '__PID__');
  assert.equal(mailsLink.searchParams.get('filter[form]'), '__FORM__');
  // The session's cookies, not a frame: the frame changes with every view.
  const post = async (route, payload) => {
    const response = await page.request.post(new URL(urls[route], base).toString(), { data: payload, headers: { Accept: 'application/json' } });
    const text = await response.text();
    let body = null;
    try { body = JSON.parse(text); } catch { /* not JSON: kept as text for the report */ }
    return { status: response.status(), type: response.headers()['content-type'] ?? '', body, text: body === null ? text : '' };
  };
  const list = async () => (await page.request.get(new URL(`${urls.powermail_studio_list}&site=${site}`, base).toString())).json();
  const original = (await list()).settings;
  const before = (await list()).forms.length;

  try {
    // Mail defaults, set on the overview by an administrator without leaving it.
    const band = frame.locator('powermail-studio-mail-defaults');
    const opener = band.getByRole('button', { name: /^(Set mail defaults|Edit mail defaults)$/ });
    await shoot(page, 'overview-start');
    await opener.click();
    const sender = band.getByLabel('Sender address');
    await sender.fill('forms@');
    await sender.blur();
    assert.equal(await sender.getAttribute('aria-invalid'), 'true', 'checked while typing');
    await band.getByLabel('Sender name').fill('Desiderio Lab');
    await sender.fill('forms@example.org');
    await band.getByLabel('Receiver address').fill('office@example.org');
    await band.getByLabel('Subject').fill('New message');
    await band.getByRole('button', { name: 'Save', exact: true }).click();
    await frame.waitForSelector('powermail-studio-mail-defaults [data-defaults="set"]', { timeout: 15000 });
    assert.equal(await band.locator('[data-defaults-from]').innerText(), 'Desiderio Lab <forms@example.org>');
    assert.equal((await band.locator('[role="status"]').textContent()).trim(), 'Saved');
    assert.match(frame.url(), /\/powermail-studio\?/, 'still on the overview');
    const stored = (await list()).settings;
    assert.deepEqual([stored.sender, stored.receiver], [{ name: 'Desiderio Lab', email: 'forms@example.org' }, { email: 'office@example.org', subject: 'New message' }]);
    // The server checks too: an address that is none is refused, with the field named.
    const refused = await post('powermail_studio_settings_save', { site, settings: { sender: { email: 'forms@' } } });
    assert.equal(refused.status, 400, `the server refuses "forms@": ${refused.status} ${refused.type} ${JSON.stringify(refused.body)?.slice(0, 300)} ${refused.text?.slice(0, 300)}`);
    assert.deepEqual(Object.keys(refused.body.fields), ['sender.email']);

    // Create from the contact template with the DocHeader's "New form": the app opens the editor.
    await frame.click('.module-docheader [data-powermail-studio-action="new"]');
    await frame.waitForSelector('[data-create-name]');
    assert.equal(await frame.evaluate(() => document.activeElement?.hasAttribute('data-create-name')), true);
    await frame.fill('[data-create-name]', title);
    await frame.locator('.ps-template', { hasText: 'Contact form' }).click();
    await shoot(page, 'new-form');
    await frame.click('[data-create] button[type="submit"]');
    frame = await moduleFrame(page, '.ps-outline__field');
    assert.match(frame.url(), /\/powermail-studio\/edit\?/);
    const save = frame.locator('.module-docheader [data-powermail-studio-action="save"]');
    // A form page says what it is; one sentence under the tabs explains the model.
    assert.match((await frame.locator('.ps-outline__page-head').first().innerText()).replace(/\s+/g, ' '), /^Form page 1 .+ \d+ fields$/);
    assert.match(await frame.locator('[data-model]').innerText(), /^A form consists of form pages\./);
    assert.equal((await frame.locator('[data-add-page]').innerText()).trim(), 'Add form page');
    assert.match(await frame.locator('[data-used-on]').innerText(), /No page of the site shows this form yet\./);
    assert.equal(await save.isDisabled(), true, 'nothing to save yet');

    // Add a text field "Company name" and move it above the send button.
    await frame.locator('[data-add-field]').first().click();
    await frame.locator('[data-types] .ps-types__type', { hasText: /input/i }).first().click();
    const label = frame.locator('[data-inspector] input').first();
    await label.fill('Company name');
    await label.blur();
    const handle = frame.locator('.ps-outline__field', { hasText: 'Company name' }).locator('[data-handle]');
    await handle.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Space');

    // "Show only when …": the rule reads the nearest choice field above (Topic); choose "Sales".
    await frame.getByRole('button', { name: 'Show only when …' }).click();
    await frame.waitForSelector('powermail-studio-logic .ps-rule');
    const rule = frame.locator('.ps-rule').last();
    await rule.locator('[data-part="source"]').selectOption({ label: 'Topic' });
    await rule.locator('[data-part="value"]').selectOption({ label: 'Sales' });
    assert.equal(await rule.locator('[role="group"]').getAttribute('aria-label'), 'Show Company name when Topic is Sales');
    await shoot(page, 'logic');

    assert.equal(await save.isDisabled(), false);
    await save.click();
    await frame.waitForFunction(() => document.querySelector('.ps-bar__saved')?.textContent.trim() === 'Saved', null, { timeout: 30000 });
    await frame.click('#ps-tab-build');
    await frame.locator('.ps-outline__field', { hasText: 'Company name' }).locator('[data-select]').click();
    await shoot(page, 'editor-build');
    // Delivery shows the defaults just set, in the same band.
    await frame.click('#ps-tab-delivery');
    assert.equal(await frame.locator('powermail-studio-mail-defaults [data-defaults-to]').innerText(), 'office@example.org');
    await shoot(page, 'editor-delivery');

    // The saved form, as the server has it now.
    const formUid = Number(new URL(frame.url()).searchParams.get('form'));
    const saved = await (await page.request.get(new URL(`${urls.powermail_studio_get}&form=${formUid}`, base).toString())).json();
    const company = saved.pages.flatMap(p => p.fields).find(field => field.label === 'Company name');
    assert.ok(company, 'the new field is saved');
    assert.equal(saved.rules.length, 1);
    assert.deepEqual([saved.rules[0].action, saved.rules[0].target.id, saved.rules[0].when[0].operator, saved.rules[0].when[0].value], ['show', company.id, 'is', 'sales']);
    assert.equal(saved.meta.defaults.senderEmail, 'forms@example.org');
    assert.notEqual(saved.meta.preview.url, '', 'a preview URL');

    // The frontend: hidden at first, shown for Sales, hidden again for Support.
    const preview = await context.newPage();
    const response = await preview.goto(saved.meta.preview.url);
    assert.equal(response.status(), 200);
    assert.equal(response.headers()['x-robots-tag'], 'noindex, nofollow', `preview headers: ${JSON.stringify(response.headers())} url: ${response.url()} body: ${(await response.text()).slice(0, 200)}`);
    const field = preview.locator(`[name="tx_powermail_pi1[field][${company.marker}]"]`);
    await field.waitFor({ state: 'attached' });
    assert.equal(await field.isVisible(), false, 'hidden before Topic is answered');
    const topic = preview.locator('[name="tx_powermail_pi1[field][topic]"]');
    await topic.selectOption('sales');
    await field.waitFor({ state: 'visible', timeout: 15000 });
    await shoot(preview, 'frontend-shown');
    await topic.selectOption('support');
    await field.waitFor({ state: 'hidden', timeout: 15000 });
    await preview.close();

    // Someone else sees that the form is open: the overview names the editor while it is open ...
    let other = null;
    const lockNote = async () => {
      await other.goto(`${base}/typo3/module/content/powermail-studio?site=${site}`);
      const overview = await moduleFrame(other, `[data-form="${formUid}"]`);
      return overview.locator(`[data-form="${formUid}"] [data-locked]`).count();
    };
    if (secondUser !== '') {
      other = await (await browser.newContext({ viewport: { width: 1600, height: 1000 }, ignoreHTTPSErrors: true })).newPage();
      await login(other, secondUser, secondPasswordFile);
      assert.equal(await lockNote(), 1, 'the second session sees who is editing');
      const note = await moduleFrame(other, `[data-form="${formUid}"] [data-locked]`);
      assert.match(await note.locator(`[data-form="${formUid}"] [data-locked]`).innerText(), new RegExp(`${user} bearbeitet es`), 'the second admin reads German');
    }

    // Back to the overview with the DocHeader's Close; the row actions are icon buttons with names.
    await frame.locator('.module-docheader a', { hasText: 'Close' }).click();
    frame = await moduleFrame(page, `[data-form="${formUid}"]`);

    // ... and no longer once Close released the lock (sent with sendBeacon on the way out).
    if (other !== null) {
      let notes = 1;
      for (let attempt = 0; attempt < 10 && notes > 0; attempt += 1) {
        notes = await lockNote();
      }
      assert.equal(notes, 0, 'after Close the overview names nobody');
    }
    const row = frame.locator(`[data-form="${formUid}"]`);
    const named = (action, name) => row.getByRole(action === 'Edit' ? 'link' : 'button', { name: `${action} “${name}”`, exact: true });

    // Rename: Enter saves, the focus returns to the button.
    await named('Rename', title).click();
    await frame.fill(`[data-form="${formUid}"] [data-rename-input]`, `${title} (renamed)`);
    await page.keyboard.press('Enter');
    const renamed = `${title} (renamed)`;
    await named('Hide', renamed).waitFor({ timeout: 15000 });
    assert.equal(await frame.evaluate(() => document.activeElement?.hasAttribute('data-rename')), true);

    // Hide and show: the row icon gets TYPO3's hidden overlay, the button turns into "Show".
    await named('Hide', renamed).click();
    await named('Show', renamed).waitFor({ timeout: 15000 });
    assert.equal(await row.locator('.col-icon typo3-backend-icon').getAttribute('overlay'), 'overlay-hidden');
    await named('Show', renamed).click();
    await named('Hide', renamed).waitFor({ timeout: 15000 });

    // Duplicate: a copy appears; it is deleted again below.
    await named('Duplicate', renamed).click();
    const copyTitle = `${renamed} (copy)`;
    await frame.locator('tbody [data-open]', { hasText: copyTitle }).waitFor({ timeout: 30000 });
    const copyUid = Number(await frame.locator('tbody tr', { has: frame.locator('[data-open]', { hasText: copyTitle }) }).getAttribute('data-form'));
    assert.ok(copyUid > formUid);

    // Delete both through the dialog.
    for (const [uid, name] of [[copyUid, copyTitle], [formUid, renamed]]) {
      await frame.locator(`[data-form="${uid}"]`).getByRole('button', { name: `Delete “${name}”`, exact: true }).click();
      await frame.click('[data-remove-confirm]');
      await frame.waitForFunction(gone => document.querySelector(`[data-form="${gone}"]`) === null, uid, { timeout: 15000 });
    }
    assert.equal(await frame.locator('[data-form]').count(), before);

    // At every module width the five row actions are whole and the table does not scroll sideways.
    for (const width of [1360, 1100, 860, 640]) {
      const narrow = await setBodyWidth(page, width);
      assert.deepEqual(await actionsFit(narrow), [], `module body ${width} px`);
    }
    await page.setViewportSize({ width: 1600, height: 1000 });

    // The second admin's backend is German: so is every word of the module.
    if (other !== null) {
      await germanInterface(other);
      await other.context().close();
    }

    await placesOfTheSite(page);

    if (screenshots !== '') {
      await designScreenshots(page);
    }
  } finally {
    // The mail defaults go back to what they were, through the same endpoint.
    const restored = await post('powermail_studio_settings_save', { site, settings: { sender: original.sender, receiver: original.receiver } }).catch(error => ({ status: 0, body: String(error) }));
    assert.equal(restored.status, 200, `mail defaults restored: ${JSON.stringify(restored.body)}`);
  }
  const after = (await list()).settings;
  assert.deepEqual([after.sender, after.receiver], [original.sender, original.receiver]);
  if (settingsBefore !== null) {
    assert.equal(readFileSync(settingsFile, 'utf8'), settingsBefore, `${settingsFile} is as it was, comments included`);
  }
  assert.deepEqual(errors, []);
});

/**
 * Where a lab form is used, as links: the overview's disclosure for a title several pages share, and
 * the editor's list of every page of the site with its path, languages, page-module link and frontend
 * link. Only looked at; leaving the editor releases its lock.
 */
async function placesOfTheSite(page) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(`${base}/typo3/module/content/powermail-studio?site=${site}`);
  let frame = await moduleFrame(page, '.ps-table');
  // A title several pages share opens the list of them.
  const more = frame.locator('details.ps-places__more').first();
  if (await more.count() > 0) {
    const shared = await more.locator('[data-site-page]').count();
    assert.match(await more.locator('summary').innerText(), new RegExp(`\\(${shared} pages\\)$`));
    await more.locator('summary').click();
    assert.ok(await more.locator('[data-page-link]').count() === shared, 'an admin may open every page');
    assert.match(await more.locator('[data-page-link]').first().getAttribute('href'), /\/module\/web\/layout\?.*id=\d+/);
  }
  // The editor of the form used on most pages of the site.
  const rows = frame.locator('tbody tr');
  let best = { uid: 0, places: -1 };
  for (const row of await rows.all()) {
    const places = await row.locator('[data-site-page]').count();
    if (places > best.places) {
      best = { uid: Number(await row.getAttribute('data-form')), places };
    }
  }
  await frame.locator(`[data-form="${best.uid}"] [data-open]`).click();
  frame = await moduleFrame(page, '[data-used-on]');
  const places = frame.locator('[data-used-on] [data-site-page]');
  assert.ok(await places.count() >= 1, 'the form is used somewhere');
  const first = places.first();
  assert.match(await first.locator('[data-page-link]').getAttribute('href'), /\/module\/web\/layout\?.*id=\d+/);
  // Folders have no frontend address (the lab shows forms in "Element Library" folders): no link there.
  const viewable = places.filter({ has: frame.locator('[data-view-link]') }).first();
  assert.ok(await viewable.count() > 0, 'a viewable page of the site shows the form');
  const view = viewable.locator('[data-view-link]');
  assert.match(await view.getAttribute('href'), /^https?:\/\//);
  assert.equal(await view.getAttribute('target'), '_blank');
  assert.equal(await view.locator('typo3-backend-icon').getAttribute('identifier'), 'actions-view');
  assert.notEqual((await first.locator('.ps-sitepage__path').innerText()).trim(), '', 'each page shows its path');
  const titles = await places.locator('[data-page-link], [data-page-title]').allInnerTexts();
  const paths = await places.locator('.ps-sitepage__path').allInnerTexts();
  const seen = new Set(titles.map((title, index) => `${title}|${paths[index] ?? ''}`));
  assert.equal(seen.size, titles.length, 'every row is told apart by title and path');
  const response = await page.request.get(await view.getAttribute('href'));
  assert.ok(response.status() < 400, `the frontend link answers (${response.status()}): ${await view.getAttribute("href")} — ${await viewable.innerText()}`);
  await shoot(page, 'editor-used-on');
  await page.goto(`${base}/typo3/module/content/powermail-studio?site=${site}`);
  await moduleFrame(page, '.ps-table');
}

/**
 * The module for a German backend user: the overview, an editor (the lab's first form, only looked
 * at; leaving it releases its lock) and the settings, each checked by words that only the German
 * label files give, and photographed for the review when SCREENSHOTS is set.
 */
async function germanInterface(other) {
  await other.setViewportSize({ width: 1600, height: 1000 });
  await other.goto(`${base}/typo3/module/content/powermail-studio?site=${site}`);
  let frame = await moduleFrame(other, '.ps-table');
  assert.match(await frame.locator('h1').innerText(), /^Formulare von /);
  assert.equal((await frame.locator('.module-docheader [data-powermail-studio-action="new"]').innerText()).trim(), 'Neues Formular');
  assert.equal(await frame.locator('powermail-studio-mail-defaults h2').first().innerText(), 'Mail-Vorgaben');
  assert.match(await frame.locator('.ps-tools__count').innerText(), /^\d+ Formulare$/);
  assert.match((await frame.locator('[data-filter="all"]').innerText()).replace(/\s+/g, ' '), /^Alle \d+$/);
  assert.equal(await frame.locator('th[aria-sort="ascending"]').innerText(), 'Name');
  const firstRow = frame.locator('tbody tr').first();
  const firstName = (await firstRow.locator('[data-open]').innerText()).trim();
  assert.equal(await firstRow.getByRole('button', { name: `„${firstName}“ löschen`, exact: true }).count(), 1);
  assert.equal(await firstRow.getByRole('button', { name: `„${firstName}“ umbenennen`, exact: true }).count(), 1);
  await shoot(other, 'german-overview');

  await firstRow.locator('[data-open]').click();
  frame = await moduleFrame(other, '.ps-outline__field');
  assert.equal(await frame.locator('#ps-tab-build').innerText(), 'Aufbau');
  assert.equal(await frame.locator('#ps-tab-delivery').innerText(), 'Zustellung');
  assert.equal((await frame.locator('.module-docheader [data-powermail-studio-action="save"]').innerText()).trim(), 'Speichern');
  assert.equal((await frame.locator('[data-add-page]').innerText()).trim(), 'Formularseite hinzufügen');
  assert.match((await frame.locator('.ps-outline__page-head').first().innerText()).replace(/\s+/g, ' '), /^Formularseite 1 .+ \d+ Felder?$/);
  assert.match(await frame.locator('[data-model]').innerText(), /^Ein Formular besteht aus Formularseiten\./);
  assert.match(await frame.locator('.ps-sketch__step').first().innerText(), /^Formularseite 1 von \d+$/);
  assert.match(await frame.locator('[data-used-on] .ps-prop__label').innerText(), /^Verwendet auf$/);
  await shoot(other, 'german-editor');
  await shoot(other, 'editor-form-pages-german');

  await other.goto(`${base}/typo3/module/content/powermail-studio/settings?site=${site}`);
  frame = await moduleFrame(other, '.ps-settings');
  assert.match(await frame.locator('h1').innerText(), /^Einstellungen von /);
  assert.equal(await frame.locator('label[for="ps-setting-sender-email"]').innerText(), 'Absenderadresse');
  await shoot(other, 'german-settings');
  // Back to the overview: leaving the editor above released its lock.
  await other.goto(`${base}/typo3/module/content/powermail-studio?site=${site}`);
  frame = await moduleFrame(other, '.ps-table');
}

/**
 * The screenshots of the design review: the overview with mail defaults set and missing, 1600 and
 * 1100 wide, light and dark; the settings view. Taken with the defaults still set (the journey's
 * own values), then with them cleared for a moment.
 */
async function designScreenshots(page) {
  const overview = `${base}/typo3/module/content/powermail-studio?site=${site}`;
  const take = async (name, width, scheme) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(overview);
    const frame = await moduleFrame(page, '.ps-table');
    await frame.waitForTimeout(400);
    await shoot(page, name);
  };
  for (const scheme of ['light', 'dark']) {
    for (const width of [1600, 1100]) {
      await take(`overview-set-${width}-${scheme}`, width, scheme);
    }
  }
  // Narrow module bodies (these two names give the body's width, not the window's).
  await page.emulateMedia({ colorScheme: 'light' });
  for (const width of [860, 640]) {
    await page.goto(overview);
    await setBodyWidth(page, width);
    await shoot(page, `overview-set-${width}-light`);
  }
  // Missing: cleared for the screenshots, restored by the journey's finally.
  const frame = await moduleFrame(page, '.ps-table');
  const urls = JSON.parse(await frame.locator('powermail-studio-app').getAttribute('urls'));
  const cleared = await page.request.post(new URL(urls.powermail_studio_settings_save, base).toString(), {
    data: { site, settings: { sender: { name: '', email: '' }, receiver: { email: '', subject: '' } } },
  });
  assert.equal(cleared.status(), 200);
  for (const scheme of ['light', 'dark']) {
    for (const width of [1600, 1100]) {
      await take(`overview-missing-${width}-${scheme}`, width, scheme);
    }
  }
  // The module menu: TYPO3's module icon, drawn like its neighbours, light and dark.
  for (const scheme of ['light', 'dark']) {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(overview);
    await moduleFrame(page, '.ps-table');
    const item = page.locator('[data-modulemenu-identifier="powermail_studio"]').first();
    assert.equal(await item.locator('.modulemenu-icon [data-identifier]').first().getAttribute('data-identifier'), 'module-taskcenter');
    await page.waitForTimeout(800);
    const box = await item.boundingBox();
    await page.screenshot({ path: join(screenshots, `module-menu-${scheme}.png`), clip: { x: 0, y: Math.max(0, box.y - 260), width: 260, height: 520 } });
  }
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`${base}/typo3/module/content/powermail-studio/settings?site=${site}`);
  await moduleFrame(page, '.ps-settings');
  await shoot(page, 'settings');
}
