/**
 * The interface in a real browser, against the design harness (Build/Harness).
 *
 *   node --test Tests/Browser/interface.browser.mjs
 *
 * Needs the harness served (see Build/Harness/README.md) and Playwright with
 * axe from the project the extension is developed in:
 *   HARNESS_URL       default https://webconsulting-typo3-lab.ddev.site/_assets/powermail-studio-dev/Build/Harness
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
const base = process.env.HARNESS_URL ?? 'https://webconsulting-typo3-lab.ddev.site/_assets/powermail-studio-dev/Build/Harness';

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
  await page.waitForSelector('.ps-rule');
  assert.deepEqual(await page.locator('.ps-rule [role="group"]').evaluateAll(groups => groups.map(group => group.getAttribute('aria-label'))), [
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
  await page.waitForSelector('.ps-rule');
  await page.click('[data-part="add-rule"]');
  const rule = page.locator('.ps-rule').last();
  await rule.locator('[data-part="source"]').selectOption({ label: 'Is a complaint' });
  await rule.locator('[data-part="value"]').fill('0.6');
  await rule.locator('[data-part="value"]').blur();
  await rule.locator('[data-part="add-when"]').click();
  await rule.locator('[data-part="join"]').selectOption('any');
  assert.match(await rule.locator('[role="group"]').getAttribute('aria-label'), /^Show Name when Jev Support triage: Is a complaint likelihood is at least 0\.6 or /);
  await page.locator('.ps-rule').first().locator('[data-part="remove-rule"]').click();
  assert.equal(await page.locator('#state').textContent(), '3 rules, 0 errors, 0 warnings');
  assert.deepEqual(errors, []);
});

test('editor: reorder by keyboard and pointer, undo, a new field, a rule from the inspector, save', async () => {
  const { page, errors } = await open('editor.html');
  await page.waitForSelector('.ps-outline__field');

  // Keyboard: lift Topic, two up, drop. One history step, focus stays on the handle.
  await page.focus('[data-field="field-9003"] [data-handle]');
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.locator('.ps-editor > [aria-live="polite"]').textContent(), 'Topic, position 1 of 6 on form page “Your request”');
  await page.keyboard.press('Space');
  assert.equal(await firstPage(page), 'Topic | Name | Email | Invoice number | Call me back | Phone number');
  assert.equal(await page.evaluate(() => document.activeElement?.closest('[data-field]')?.dataset.field), 'field-9003');

  // Escape puts a lifted field back.
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.querySelector('powermail-studio-editor').draft.pages[0].fields[0].label), 'Topic');

  // Undo and redo are icon buttons, found by their names.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  assert.equal(await firstPage(page), 'Name | Email | Topic | Invoice number | Call me back | Phone number');
  // The drag handle is TYPO3's icon (the field types are, too, where the backend defines <typo3-backend-icon>).
  assert.equal(await page.locator('[data-field="field-9003"] [data-handle] typo3-backend-icon').getAttribute('identifier'), 'actions-drag');

  // A new choice field starts with options; marker and option value follow what is typed.
  await page.click('[data-add-field="page-3001"]');
  await page.click('.ps-types__type:has-text("Radio buttons")');
  await page.locator('[data-inspector] input').first().fill('Preferred contact');
  await page.locator('[data-inspector] input').first().blur();
  await page.locator('[data-option="0"] input').first().fill('By email');
  await page.locator('[data-option="0"] input').first().blur();
  const added = await page.evaluate(() => { const field = window.harnessDocument.pages[0].fields.at(-1); return [field.label, field.marker, field.options[0].value]; });
  assert.deepEqual(added, ['Preferred contact', 'preferred_contact', 'by_email']);
  assert.deepEqual(await findings(page, '#logic'), [], 'build view');

  // "Show only when …" writes the rule and opens it in the logic view.
  await page.click('text=Show only when …');
  await page.waitForSelector('powermail-studio-logic .ps-rule');
  assert.equal(await page.locator('.ps-rule').last().locator('[role="group"]').getAttribute('aria-label'), 'Show Preferred contact when Call me back is Yes, please call me');

  // Under the rules: the decision this form asks, with the way to it and to a new one.
  assert.equal((await page.locator('.ps-jev__list li').innerText()).replace(/\s+/g, ' '), 'Support triage 1 rule');
  assert.equal(await page.locator('.ps-jev__list a').getAttribute('href'), '#jev-decision-293');
  assert.equal(await page.locator('[data-jev-new]').getAttribute('href'), '#jev-decision-0');
  assert.equal(await page.locator('[data-jev-all]').getAttribute('href'), '#jev-decisions');
  assert.deepEqual(await findings(page, '#logic'), [], 'logic view with Jev');
  // Without the links (an editor who may not open Jev's module) the decision is named, nothing leads away.
  await page.evaluate(() => { document.querySelector('powermail-studio-editor').links = {}; });
  assert.equal(await page.locator('.ps-jev__list li').count(), 1);
  assert.equal(await page.locator('.ps-jev a').count(), 0);
  await page.evaluate(() => { document.querySelector('powermail-studio-editor').links = { settings: '#settings', jevDecisions: '#jev-decisions', jevDecision: '#jev-decision-__DECISION__' }; });

  await page.click('[data-save]');
  await page.waitForFunction(() => document.querySelector('.ps-bar__saved')?.textContent.trim() === 'Saved');

  // Pointer: Phone number above Name.
  await page.click('#ps-tab-build');
  await page.locator('[data-field="field-9006"]').dragTo(page.locator('[data-field="field-9001"]'), { targetPosition: { x: 60, y: 3 } });
  assert.match(await firstPage(page), /^Phone number \| Name \| /);

  await page.click('#ps-tab-delivery');
  assert.deepEqual(await findings(page, '#logic'), [], 'delivery view');
  // The site's mail defaults, in the same band as on the overview.
  const band = page.locator('powermail-studio-mail-defaults');
  assert.equal(await band.locator('[data-defaults-from]').innerText(), 'Webconsulting <office@webconsulting.at>');
  assert.equal(await band.locator('[data-defaults-to]').innerText(), 'office@webconsulting.at');
  assert.equal(await band.locator('[data-defaults-subject]').innerText(), 'Form submission');
  await page.evaluate(() => {
    const editor = document.querySelector('powermail-studio-editor');
    const bare = structuredClone(editor.document);
    bare.meta.defaults = { senderName: '', senderEmail: '', receiverEmail: '', receiverSubject: '' };
    editor.document = bare;
  });
  await page.click('#ps-tab-delivery');
  // Where they are missing, a warning callout says so; an administrator sets them right there.
  assert.equal(await band.locator('.callout-warning').count(), 1);
  // An administrator is told what to do, next to the button that does it.
  assert.match(await band.innerText(), /No sender address is set\. Forms cannot send mail to visitors\./);
  assert.match(await band.innerText(), /Set them here\./);
  assert.doesNotMatch(await band.innerText(), /until an administrator/);
  assert.deepEqual(await findings(page, '#logic'), [], 'delivery view without a sender');
  await band.getByRole('button', { name: 'Set mail defaults' }).click();
  assert.equal(await page.evaluate(() => document.activeElement?.name), 'sender.name');
  await band.getByLabel('Sender address').fill('forms@desiderio.test');
  await band.getByLabel('Receiver address').fill('office@desiderio.test');
  await band.getByRole('button', { name: 'Save' }).click();
  await page.waitForFunction(() => window.harnessLast === 'mail defaults forms@desiderio.test');
  await page.waitForSelector('powermail-studio-mail-defaults [data-defaults="set"]');
  assert.equal(await band.locator('[data-defaults-to]').innerText(), 'office@desiderio.test');
  assert.equal((await band.locator('[role="status"]').textContent()).trim(), 'Saved');
  // Editors (no permission for site settings) read them and get no button.
  await page.evaluate(() => {
    const editor = document.querySelector('powermail-studio-editor');
    const next = structuredClone(editor.document);
    next.meta.permissions.settings = false;
    next.meta.defaults = { senderName: '', senderEmail: '', receiverEmail: '', receiverSubject: '' };
    editor.document = next;
  });
  await page.click('#ps-tab-delivery');
  assert.equal(await band.getByRole('button').count(), 0);
  assert.match(await band.innerText(), /until an administrator sets one\.[\s\S]*Ask an administrator\./);
  // Routing: a decision is chosen, and the way to it appears.
  assert.equal(await page.locator('[data-routing-open]').count(), 0);
  await page.locator('.ps-routing select').first().selectOption('293');
  assert.equal(await page.locator('[data-routing-open]').getAttribute('href'), '#jev-decision-293');
  assert.deepEqual(await findings(page, '#logic'), [], 'delivery view with routing');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();

  // The preview is the saved form: it loads when it is chosen and again after a save, not on every edit.
  await page.evaluate(() => {
    const editor = document.querySelector('powermail-studio-editor');
    const saved = structuredClone(editor.document);
    saved.meta.preview = { url: 'logic.html' };
    saved.hash = 'preview-1';
    editor.document = saved;
    window.previewLoads = 0;
    editor.addEventListener('load', event => { if (event.target.matches('iframe.ps-preview')) { window.previewLoads += 1; } }, true);
  });
  await page.click('#ps-tab-build');
  await page.click('[data-view="preview"]');
  await page.waitForFunction(() => window.previewLoads === 1);
  await page.locator('[data-field="field-9001"] [data-select]').click();
  await page.locator('[data-inspector] input').first().fill('Full name');
  await page.locator('[data-inspector] input').first().blur();
  assert.equal(await page.locator('.ps-canvas__note').textContent(), 'The preview shows the saved form. Save to see your changes.');
  assert.equal(await page.evaluate(() => window.previewLoads), 1);
  await page.click('[data-save]');
  await page.waitForFunction(() => window.previewLoads === 2);
  assert.equal(await page.locator('.ps-canvas__note').count(), 0);
  assert.deepEqual(await findings(page, '#logic'), [], 'preview view');
  assert.deepEqual(errors, []);
});

test('overview: icon buttons by name, rename, create from the DocHeader, delete with the pages named', async () => {
  const { page, errors } = await open('overview.html', 1600);
  await page.waitForSelector('.ps-table');
  const last = () => page.evaluate(() => window.harnessLast);
  assert.equal(await page.locator('h1').innerText(), 'Forms of Desiderio');
  assert.deepEqual(await findings(page, '#logic'), []);

  // Every row action is an icon button with the action and the form in its name.
  const row = page.locator('[data-form="1402"]');
  for (const name of ['Edit “Newsletter”', 'Rename “Newsletter”', 'Duplicate “Newsletter”', 'Hide “Newsletter”', 'Delete “Newsletter”']) {
    const control = row.getByRole(name.startsWith('Edit') ? 'link' : 'button', { name, exact: true });
    assert.equal(await control.count(), 1, name);
    assert.equal(await control.getAttribute('title'), name);
  }
  const icons = await row.locator('.col-control typo3-backend-icon').evaluateAll(list => list.map(icon => icon.getAttribute('identifier')));
  assert.deepEqual(icons, ['actions-open', 'actions-rename', 'actions-duplicate', 'actions-toggle-on', 'actions-delete']);
  // A hidden form: the row icon carries TYPO3's hidden overlay, the button shows it again.
  assert.equal(await page.locator('[data-form="1403"] .col-icon typo3-backend-icon').getAttribute('overlay'), 'overlay-hidden');
  await page.getByRole('button', { name: 'Show “Callback (old)”', exact: true }).click();
  assert.equal(await last(), 'visibility 1403');
  await page.getByRole('button', { name: 'Duplicate “Newsletter”', exact: true }).click();
  assert.equal(await last(), 'duplicate 1402');
  await page.click('#reset');

  // Only what is unusual stands under the name: a form outside the usual folder, and who is editing.
  assert.equal(await page.locator('[data-form="1401"] .ps-note').count(), 0);
  assert.match(await page.locator('[data-form="1403"] .ps-note').innerText(), /Editor Anna is editing\s+in Archive/);
  // "Used on" leads to the page module.
  assert.equal(await page.locator('[data-form="1486"] .ps-places a').first().getAttribute('href'), '#page-716');

  // Rename in the row: Enter saves, Escape cancels, the focus returns to the button.
  await page.getByRole('button', { name: 'Rename “Newsletter”', exact: true }).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Newsletter sign-up');
  await page.keyboard.press('Enter');
  assert.equal(await last(), 'rename 1402');
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-rename')), true, 'focus returns to Rename');
  await page.click('[data-form="1401"] [data-rename]');
  await page.keyboard.type('X');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-form="1401"] [data-open]').textContent(), 'Contact');
  assert.equal(await page.evaluate(() => document.activeElement?.closest('[data-form]')?.dataset.form + ' ' + document.activeElement?.hasAttribute('data-rename')), '1401 true');

  // "New form" sits in the DocHeader; the panel opens with the name focused, Escape gives the focus back.
  const newForm = page.locator('[data-powermail-studio-action="new"]');
  await newForm.click();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'ps-create-name');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-create]').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.powermailStudioAction), 'new');
  await newForm.click();
  await page.keyboard.type('Event registration');
  await page.locator('.ps-template', { hasText: 'Appointment' }).click();
  assert.deepEqual(await findings(page, '#logic'), [], 'create panel');
  await page.click('[data-create] button[type="submit"]');
  assert.equal(await last(), 'create appointment');

  // Two pages use "Contact": the dialog names them, the safe answer has the focus, Escape closes.
  await page.getByRole('button', { name: 'Delete “Contact”', exact: true }).click();
  await page.waitForSelector('dialog[open]');
  const said = (await page.locator('dialog').innerText()).replace(/\s+/g, ' ');
  assert.match(said, /2 pages of the site show this form\..*Contact Imprint The 31 mails it received stay\./);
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

test('overview: filter, search and sorting work together and live in the address', async () => {
  const { page, errors } = await open('overview.html', 1600);
  await page.waitForSelector('.ps-table');
  const names = () => page.locator('tbody [data-open]').allTextContents();
  const filters = () => page.locator('[data-filter]').allInnerTexts();

  // The filters with their counts; one with nothing to show is left out.
  assert.deepEqual((await filters()).map(text => text.replace(/\s+/g, ' ')), ['All 4', 'In use 2', 'Not used 2', 'Hidden 1']);
  assert.equal(await page.locator('.ps-tools__count').innerText(), '4 forms');
  // Name sorts by default.
  assert.deepEqual(await names(), ['Callback (old)', 'Contact', 'Newsletter', 'Support request']);
  assert.equal(await page.locator('th[aria-sort="ascending"]').innerText(), 'Name');

  await page.click('[data-filter="unused"]');
  assert.equal(await page.locator('[data-filter="unused"]').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await names(), ['Callback (old)', 'Newsletter']);
  await page.fill('[data-search]', 'news');
  assert.deepEqual(await names(), ['Newsletter']);
  assert.equal(await page.locator('.ps-tools__count').innerText(), '1 of 4 forms');
  assert.match(page.url(), /[?&]filter=unused/);
  assert.match(page.url(), /[?&]q=news/);

  // Mails sort, most first; a second click turns round.
  await page.fill('[data-search]', '');
  await page.click('[data-filter="all"]');
  await page.click('[data-sort="mails"]');
  assert.equal(await page.locator('th[aria-sort="descending"]').innerText(), 'Mails');
  assert.deepEqual(await names(), ['Contact', 'Support request', 'Callback (old)', 'Newsletter']);
  await page.click('[data-sort="mails"]');
  assert.deepEqual(await names(), ['Newsletter', 'Callback (old)', 'Support request', 'Contact']);
  assert.match(page.url(), /[?&]sort=mails&dir=asc|[?&]dir=asc.*sort=mails/);

  // A reload keeps the state.
  await page.fill('[data-search]', 'o');
  await page.click('[data-filter="used"]');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.ps-table');
  assert.equal(await page.locator('[data-search]').inputValue(), 'o');
  assert.equal(await page.locator('[data-filter="used"]').getAttribute('aria-pressed'), 'true');
  // Sorting came back too: mails, fewest first.
  assert.equal(await page.locator('th[aria-sort="ascending"]').innerText(), 'Mails');
  assert.deepEqual(await names(), ['Support request', 'Contact']);

  // Nothing matches: a callout says so and clears search and filter.
  await page.fill('[data-search]', 'zzz');
  assert.match(await page.locator('.callout-info').innerText(), /No form matches “zzz”\./);
  assert.deepEqual(await findings(page, '#logic'), [], 'no match');
  await page.getByRole('button', { name: 'Show all forms' }).click();
  assert.equal((await names()).length, 4);
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-search')), true);

  // Narrow: pages and fields and logic fold under the name; the table does not scroll sideways.
  await page.setViewportSize({ width: 1000, height: 1000 });
  assert.equal(await page.locator('th.ps-col-wide').first().isVisible(), false);
  assert.equal(await page.locator('[data-form="1486"] .ps-fold--size').isVisible(), true);
  assert.equal(await page.evaluate(() => { const fit = document.querySelector('.table-fit'); return fit.scrollWidth <= fit.clientWidth + 1; }), true);
  assert.deepEqual(errors, []);
});

test('overview: at every module width the five row actions are whole and nothing scrolls sideways', async () => {
  const { page, errors } = await open('overview.html', 1700);
  await page.waitForSelector('.ps-table');
  // The harness frame goes; the overview gets exactly the width a module body would have.
  await page.evaluate(() => {
    const frame = document.querySelector('.harness');
    frame.style.maxWidth = 'none';
    frame.style.padding = '0';
    // A long name with many pages, as the lab has them: its folded lines have to wrap inside the name.
    const overview = document.querySelector('powermail-studio-overview');
    const data = structuredClone(overview.data);
    const long = data.forms.find(form => form.uid === 1486);
    long.title = 'Support request, routed by its text and asked again after a week';
    long.usage = [1, 2, 3, 4].map(i => ({ page: 100 + i, pageTitle: 'Element Library', content: i, language: 0, hidden: false }))
      .concat([0, 1, 2, 3].map(language => ({ page: 716, pageTitle: 'Powermail 04: Appointment request', content: 10 + language, language, hidden: false })));
    overview.data = data;
  });
  const shown = selector => page.locator(selector).first().isVisible();
  for (const width of [1360, 1100, 860, 640]) {
    await page.setViewportSize({ width: width + 40, height: 1000 });
    await page.evaluate(body => { const overview = document.querySelector('powermail-studio-overview'); overview.style.display = 'block'; overview.style.width = `${body}px`; }, width);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const check = await page.evaluate(() => {
      const fit = document.querySelector('.table-fit');
      const box = fit.getBoundingClientRect();
      const outside = [];
      document.querySelectorAll('tbody tr').forEach(row => {
        const buttons = row.querySelectorAll('.col-control .btn');
        if (buttons.length !== 5) {
          outside.push(`${row.dataset.form}: ${buttons.length} buttons`);
        }
        buttons.forEach(button => {
          const r = button.getBoundingClientRect();
          if (r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.width < 20) {
            outside.push(`${row.dataset.form} ${button.getAttribute('aria-label')}`);
          }
        });
      });
      document.querySelectorAll('.ps-cell-name').forEach(cell => {
        if (cell.scrollWidth > cell.clientWidth + 1) {
          outside.push(`${cell.closest('tr').dataset.form}: name cell overflows`);
        }
      });
      return { overflow: fit.scrollWidth - fit.clientWidth, outside, body: document.querySelector('.ps-overview').getBoundingClientRect().width };
    });
    assert.equal(Math.round(check.body), width, 'module body width');
    assert.deepEqual(check.outside, [], `all five buttons inside the table at ${width}`);
    assert.ok(check.overflow <= 0, `no horizontal overflow at ${width} (${check.overflow})`);
    // What folds, in which order.
    const expected = { 1360: [true, true, true], 1100: [false, true, true], 860: [false, false, true], 640: [false, false, false] }[width];
    assert.deepEqual([await shown('th.ps-col-wide'), await shown('th.ps-col-usage'), await shown('th.ps-col-changed')], expected, `columns at ${width}`);
    if (!expected[1]) {
      assert.equal(await page.locator('[data-form="1401"] .ps-fold--usage').innerText(), 'Used on: Contact, Imprint');
    }
    if (!expected[2]) {
      assert.match(await page.locator('[data-form="1401"] .ps-fold--changed').innerText(), /^Changed /);
    }
    // The buttons stay usable: Delete opens its dialog.
    await page.getByRole('button', { name: 'Delete “Newsletter”', exact: true }).click();
    await page.waitForSelector('dialog[open]');
    await page.keyboard.press('Escape');
    assert.deepEqual(await findings(page, '#logic'), [], `width ${width}`);
  }
  assert.deepEqual(errors, []);
});

test('overview: rules and Jev stand on one line, and rows without wrapping are equally high', async () => {
  const { page, errors } = await open('overview.html', 1700);
  await page.waitForSelector('.ps-table');
  await page.evaluate(() => {
    const frame = document.querySelector('.harness'); frame.style.maxWidth = 'none'; frame.style.padding = '0';
    const overview = document.querySelector('powermail-studio-overview'); overview.style.display = 'block'; overview.style.width = '1360px';
    // One place only, so "Used on" is one line in both rows.
    const data = structuredClone(overview.data);
    data.forms.find(form => form.uid === 1486).usage.splice(1);
    overview.data = data;
  });
  await page.waitForFunction(() => document.querySelectorAll('[data-form="1486"] .ps-places > li').length === 1);
  const badges = await page.locator('[data-form="1486"] td.ps-col-wide .badge').evaluateAll(list => list.map(badge => Math.round(badge.getBoundingClientRect().top)));
  assert.equal(badges.length, 2, '3 rules and Jev');
  assert.equal(badges[0], badges[1], 'one line');
  const height = uid => page.locator(`[data-form="${uid}"]`).evaluate(row => Math.round(row.getBoundingClientRect().height));
  // 1486: three rules, Jev and mails; 1402: none of them. Sub-pixel rounding aside, the same height.
  assert.ok(Math.abs(await height(1486) - await height(1402)) <= 1, `a row with badges and mails is as high as one without (${await height(1486)}, ${await height(1402)})`);
  assert.deepEqual(errors, []);
});

test('overview: mail defaults, set and missing, for administrators and editors', async () => {
  const { page, errors } = await open('overview.html', 1600);
  await page.waitForSelector('.ps-table');
  const band = page.locator('powermail-studio-mail-defaults');
  assert.equal(await band.locator('[data-defaults-from]').innerText(), 'Webconsulting <office@webconsulting.at>');
  assert.equal(await band.locator('[data-defaults-to]').innerText(), 'office@webconsulting.at');

  // Edit turns the band into a form in place; addresses are checked while typing.
  await band.getByRole('button', { name: 'Edit mail defaults' }).click();
  const sender = band.getByLabel('Sender address');
  await sender.fill('forms@');
  await sender.blur();
  assert.equal(await sender.getAttribute('aria-invalid'), 'true');
  assert.equal(await band.locator('.ps-prop__help--error').innerText(), 'Enter an address like name@example.org.');
  assert.deepEqual(await findings(page, '#logic'), [], 'band with a marked field');
  await sender.fill('forms@example.org');
  assert.equal(await sender.getAttribute('aria-invalid'), null, 'valid again while typing');

  // What the server refuses is named at the field.
  await sender.fill('refused@example.org');
  await band.getByRole('button', { name: 'Save' }).click();
  await page.waitForSelector('powermail-studio-mail-defaults .ps-prop__help--error');
  assert.equal(await band.locator('.ps-prop__help--error').innerText(), 'The server refuses this address.');

  // Escape cancels and gives the focus back to Edit.
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-defaults-edit')), true);

  // Saved: the overview stays, the band shows the new values and says so.
  await band.getByRole('button', { name: 'Edit mail defaults' }).click();
  await band.getByLabel('Sender name').fill('Desiderio Lab');
  await band.getByLabel('Sender address').fill('forms@example.org');
  await band.getByLabel('Receiver address').fill('office@example.org');
  await band.getByLabel('Subject').fill('New message');
  await band.getByRole('button', { name: 'Save' }).click();
  await page.waitForFunction(() => window.harnessLast === 'mail defaults forms@example.org office@example.org');
  await page.waitForSelector('powermail-studio-mail-defaults [data-defaults="set"]');
  assert.equal(await band.locator('[data-defaults-from]').innerText(), 'Desiderio Lab <forms@example.org>');
  assert.equal(await band.locator('[data-defaults-subject]').innerText(), 'New message');
  assert.equal((await band.locator('[role="status"]').textContent()).trim(), 'Saved');
  assert.equal(await page.locator('.ps-table').count(), 1);

  // Missing: a warning callout; administrators set them in it, editors are told whom to ask.
  await page.evaluate(() => {
    const overview = document.querySelector('powermail-studio-overview');
    overview.data = { ...overview.data, settings: { ...overview.data.settings, sender: { name: '', email: '' } } };
  });
  await page.waitForSelector('powermail-studio-mail-defaults .callout-warning');
  assert.match(await band.innerText(), /No sender address is set\. Forms cannot send mail to visitors\.\s+Set it here\./);
  assert.doesNotMatch(await band.innerText(), /administrator/);
  assert.equal(await band.locator('.callout-body p').first().evaluate(element => getComputedStyle(element).hyphens), 'manual', 'no automatic hyphenation');
  assert.equal(await band.getByRole('button', { name: 'Set mail defaults' }).count(), 1);
  assert.deepEqual(await findings(page, '#logic'), [], 'missing defaults');
  await page.evaluate(() => {
    const overview = document.querySelector('powermail-studio-overview');
    overview.data = { ...overview.data, permissions: { ...overview.data.permissions, settings: false } };
  });
  await page.waitForFunction(() => document.querySelector('powermail-studio-mail-defaults')?.innerText.includes('Ask an administrator.'));
  assert.match(await band.innerText(), /until an administrator sets one\./);
  assert.equal(await band.getByRole('button').count(), 0);
  // The dark scheme: still no findings.
  await page.click('#scheme');
  assert.deepEqual(await findings(page, '#logic'), [], 'missing defaults, dark');
  assert.deepEqual(errors, []);
});

test('editor: a form page says what it is, moves by its header, and the sketch shows the same boundaries', async () => {
  const { page, errors } = await open('editor.html');
  await page.waitForSelector('.ps-outline__page');
  const heads = () => page.locator('.ps-outline__page-head').allInnerTexts().then(texts => texts.map(text => text.replace(/\s+/g, ' ').trim()));
  // "Form page 1", its title, the number of fields; no bare number in a circle.
  assert.deepEqual(await heads(), ['Form page 1 Your request 6 fields', 'Form page 2 Details 3 fields']);
  assert.equal(await page.locator('.ps-outline__page-number').count(), 0);
  assert.equal(await page.locator('.ps-outline__kind typo3-backend-icon').first().getAttribute('identifier'), 'form-page');
  // One sentence under the tabs says what a form page is and how this form shows them (one place shows steps).
  // Two short sentences under the tabs, and how this form is shown on its own line (one place shows steps).
  assert.equal(await page.locator('[data-model]').innerText(), 'A form consists of form pages. Visitors see them one below the other, or one at a time when “Do you want to split each page (step by step)?” is switched on in the content element.');
  assert.equal(await page.locator('[data-model-form]').innerText(), 'This form is shown as steps on 2 of the 4 content elements that show it, elsewhere one form page below the other.');
  // The sketch: one block per form page with its header, and Powermail's step buttons where steps are on.
  assert.deepEqual(await page.locator('.ps-sketch__step').allInnerTexts(), ['Form page 1 of 2', 'Form page 2 of 2']);
  const stepText = async id => (await page.locator(`[data-sketch-page="${id}"] [data-sketch-steps]`).innerText()).replace(/\s+/g, '');
  assert.equal(await stepText('page-3001'), '>Next', 'the first form page: forward only');
  assert.equal(await stepText('page-3002'), '<Back', 'the last: back only');
  assert.deepEqual(await findings(page, '#logic'), [], 'build view with form pages');

  // Keyboard: lift form page 2 by its handle, move it up, drop: one step in the history.
  await page.focus('[data-page="page-3002"] [data-page-handle]');
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.locator('.ps-editor > [aria-live="polite"]').textContent(), 'Form page 1 of 2');
  await page.keyboard.press('Space');
  assert.deepEqual((await heads()).map(text => text.replace(/ \d+ fields$/, '')), ['Form page 1 Details', 'Form page 2 Your request']);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  assert.deepEqual((await heads()).map(text => text.replace(/ \d+ fields$/, '')), ['Form page 1 Your request', 'Form page 2 Details']);

  // Adding: the button says "form page" and has its line of help; an empty form page says so and offers a field.
  assert.equal((await page.locator('[data-add-page]').innerText()).trim(), 'Add form page');
  assert.equal(await page.locator('#ps-add-page-help').innerText(), 'A new section of the form with its own heading.');
  await page.click('[data-add-page]');
  assert.equal((await page.locator('[data-inspector] .ps-inspector__title').textContent()).trim(), 'Form page');
  assert.match(await page.locator('.ps-outline__page').last().innerText(), /This form page has no fields yet\./);
  assert.match(await page.locator('.ps-sketch__page').last().innerText(), /This form page has no fields yet\./);
  // Deleting a form page names its fields.
  assert.equal(await page.locator('[data-remove-page]').innerText(), 'Remove form page');
  await page.locator('[data-page="page-3002"] .ps-outline__page-name').click();
  assert.equal(await page.locator('[data-remove-page]').innerText(), 'Remove form page and its 3 fields');
  assert.deepEqual(errors, []);
});

test('editor: “Used on” lists every page of the site with its links, and links only where the user may go', async () => {
  const { page, errors } = await open('editor.html');
  await page.waitForSelector('[data-used-on]');
  const rows = page.locator('[data-used-on] [data-site-page]');
  assert.equal(await rows.count(), 3, 'one row per page of the site, no "(2 pages)"');
  const support = page.locator('[data-used-on] [data-site-page="716"]');
  assert.equal(await support.locator('[data-page-link]').getAttribute('href'), '#page-716');
  assert.equal(await support.locator('[data-page-link]').getAttribute('title'), 'Open “Support” in the page module');
  assert.equal(await support.locator('[data-view-link]').getAttribute('href'), 'https://lab.test/service/support');
  assert.equal(await support.locator('[data-view-link]').getAttribute('target'), '_blank');
  assert.equal(await support.locator('[data-view-link] typo3-backend-icon').getAttribute('identifier'), 'actions-view');
  assert.match(await support.innerText(), /Desiderio › Service/);
  assert.match(await support.innerText(), /Languages: English, Deutsch/);
  // Two pages called "Element Library", told apart by their path; the second the user may not open: no link.
  assert.match(await page.locator('[data-used-on] [data-site-page="1026"]').innerText(), /Desiderio › Content types/);
  assert.equal(await page.locator('[data-used-on] [data-site-page="1026"] [data-page-link]').count(), 1);
  assert.equal(await page.locator('[data-used-on] [data-site-page="1064"] [data-page-link]').count(), 0);
  assert.equal(await page.locator('[data-used-on] [data-site-page="1064"] [data-page-title]').innerText(), 'Element Library');
  assert.match(await page.locator('[data-used-on] [data-site-page="1064"]').innerText(), /Innesto › Library/);
  // Mails: a link to Powermail's mail list on the folder that holds them, plain text without access.
  assert.equal(await page.locator('[data-mails] a').getAttribute('href'), '#mails-730-1486', 'the folder, and this form');
  assert.equal(await page.locator('[data-mails] a').innerText(), '12 mails received');
  await page.evaluate(() => {
    const editor = document.querySelector('powermail-studio-editor');
    const next = structuredClone(editor.document);
    next.form.mails.access = false;
    editor.document = next;
  });
  assert.equal(await page.locator('[data-mails] a').count(), 0);
  assert.equal(await page.locator('[data-mails]').innerText(), '12 mails received');
  assert.deepEqual(await findings(page, '#logic'), [], 'form panel with its places');
  assert.deepEqual(errors, []);
});

test('overview: a title several pages share opens the list of those pages, each with its link', async () => {
  const { page, errors } = await open('overview.html', 1600);
  await page.waitForSelector('.ps-table');
  const more = page.locator('[data-form="1486"] details.ps-places__more');
  assert.equal(await more.locator('summary').innerText(), 'Element Library (2 pages)');
  assert.equal(await more.locator('[data-site-page]').first().isVisible(), false, 'closed at first');
  await more.locator('summary').click();
  assert.equal(await more.locator('[data-site-page]').count(), 2);
  assert.equal(await more.locator('[data-site-page="1026"] [data-page-link]').getAttribute('href'), '#page-1026');
  assert.equal(await more.locator('[data-site-page="1064"] [data-page-link]').count(), 0, 'no access, no link');
  assert.match(await more.innerText(), /Innesto › Library/);
  assert.deepEqual(await findings(page, '#logic'), [], 'open disclosure');
  assert.deepEqual(errors, []);
});

test('app: a lock, a conflict kept and a conflict given up, then a save', async () => {
  const { page, errors } = await open('app.html');
  await page.waitForSelector('.ps-table');
  const message = () => page.locator('.ps-message .callout-body').innerText();

  await page.click('[data-form="1403"] [data-rename]');
  await page.keyboard.type('Callback');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.ps-message');
  assert.equal((await message()).trim(), 'Editor Anna is editing this form at the moment.');

  await page.locator('[data-form="1486"] [data-open]').click();
  await page.waitForSelector('.ps-outline__field');
  // Leaving the page releases the editor's lock; coming back from the browser's cache takes it again.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await page.waitForFunction(() => window.harnessLocks.length === 2);
  assert.deepEqual(await page.evaluate(() => window.harnessLocks), ['release 1486', 'renew 1486']);
  const rename = async label => {
    await page.click('[data-field="field-9001"] [data-select]');
    await page.locator('[data-inspector] input').first().fill(label);
    await page.locator('[data-inspector] input').first().blur();
  };
  await rename('Full name');
  assert.equal(await page.evaluate(() => window.harnessApp.unsaved), true);

  // Someone else saves first: nothing is written, and the work in the editor survives the message.
  await page.click('#someone');
  // Save, Undo and Redo are the DocHeader's; the app enables them as the editor changes.
  const save = page.locator('[data-powermail-studio-action="save"]');
  assert.equal(await save.isDisabled(), false);
  assert.equal(await page.locator('[data-powermail-studio-action="undo"]').isDisabled(), false);
  assert.equal(await page.locator('[data-powermail-studio-action="redo"]').isDisabled(), true);
  assert.equal(await page.locator('powermail-studio-editor [data-save]').count(), 0, 'no second Save in the body');
  await save.click();
  await page.waitForSelector('.ps-message');
  assert.match(await message(), /^Someone else changed this form while you were editing\./);
  assert.deepEqual(await findings(page, '#mount'), []);
  await page.locator('.ps-message__actions button', { hasText: 'Keep editing mine' }).click();
  assert.equal(await page.locator('[data-field="field-9001"] .ps-outline__label').textContent(), 'Full name');

  await save.click();
  await page.waitForSelector('.ps-message');
  await page.locator('.ps-message__actions button', { hasText: 'Load their version' }).click();
  await page.waitForFunction(() => document.querySelector('[data-field="field-9001"] .ps-outline__label')?.textContent === 'Name');
  assert.equal(await page.evaluate(() => window.harnessApp.unsaved), false);

  await rename('Your name');
  await page.locator('[data-powermail-studio-action="undo"]').click();
  assert.equal(await page.locator('[data-field="field-9001"] .ps-outline__label').textContent(), 'Name');
  await page.locator('[data-powermail-studio-action="redo"]').click();
  assert.equal(await page.locator('[data-field="field-9001"] .ps-outline__label').textContent(), 'Your name');
  await save.click();
  await page.waitForFunction(() => document.querySelector('.ps-bar__saved')?.textContent.trim() === 'Saved');
  assert.equal(await save.isDisabled(), true, 'nothing left to save');
  assert.equal(await page.evaluate(() => window.harnessApp.unsaved), false);
  assert.deepEqual(errors, []);
});

test('settings: wrong values are named, right ones are saved, the folder shows its title', async () => {
  const { page, errors } = await open('app.html', 1180);
  await page.waitForSelector('.ps-table');
  await page.click('#settings');
  await page.waitForSelector('.ps-settings');
  assert.deepEqual(await findings(page, '#mount'), []);
  assert.equal(await page.locator('.ps-page__title').first().textContent(), 'Forms');
  assert.equal(await page.locator('h1').innerText(), 'Settings of Desiderio');
  const save = page.locator('[data-powermail-studio-action="save"]');
  assert.equal(await save.isDisabled(), true, 'nothing to save yet');

  // An address that is none: nothing is sent, the field is marked and takes the focus.
  const sender = page.locator('#ps-setting-sender-email');
  await sender.fill('office@');
  await sender.blur();
  await save.click();
  assert.equal(await sender.getAttribute('aria-invalid'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'ps-setting-sender-email');
  assert.equal((await page.locator('.ps-settings__actions [role="status"]').textContent()).trim(), 'Please correct the marked fields.');
  assert.deepEqual(await findings(page, '#mount'), [], 'with a marked field');

  // A privacy checkbox asks for its page.
  await sender.fill('forms@webconsulting.at');
  await sender.blur();
  await page.locator('.ps-check', { hasText: 'privacy checkbox' }).locator('input').check();
  await save.click();
  assert.equal(await page.locator('#ps-setting-newForm-privacyPage').getAttribute('aria-invalid'), 'true');
  await page.locator('#ps-setting-newForm-privacyPage').fill('45');
  await page.locator('#ps-setting-newForm-privacyPage').blur();
  await page.locator('#ps-setting-mailStoragePid').fill('730');
  await page.locator('#ps-setting-mailStoragePid').blur();
  assert.equal(await page.evaluate(() => window.harnessApp.unsaved), true);

  await save.click();
  await page.waitForFunction(() => document.querySelector('.ps-settings__actions [role="status"]')?.textContent.trim() === 'Saved');
  assert.equal(await page.evaluate(() => window.harnessApp.unsaved), false);
  assert.deepEqual(await page.locator('.ps-page__title').allTextContents(), ['Forms', 'Received mails', 'Privacy']);
  assert.deepEqual(errors, []);
});
