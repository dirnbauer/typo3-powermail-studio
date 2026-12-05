import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { flatten, interfaceWords } from '../../Build/Scripts/interface-labels.mjs';
import { format, icu, localize } from '../../Resources/Public/JavaScript/i18n.js';

const language = file => readFileSync(new URL(`../../Resources/Private/Language/${file}`, import.meta.url), 'utf8');
const unescape = text => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const units = (xml, element) => Object.fromEntries([...xml.matchAll(new RegExp(`<unit id="([^"]+)">[\\s\\S]*?<${element}>([\\s\\S]*?)</${element}>`, 'g'))].map(match => [match[1], unescape(match[2])]));
const argumentNames = message => [...message.matchAll(/\{\s*([a-zA-Z]+)\s*[,}]/g)].map(match => match[1]).sort();

// TYPO3's own ICU formatter (the one its label provider uses), from the lab or from this package's install.
const formatter = [
  '../../../../vendor/typo3/cms-core/Resources/Public/JavaScript/Contrib/intl-messageformat.js',
  '../../.Build/vendor/typo3/cms-core/Resources/Public/JavaScript/Contrib/intl-messageformat.js',
  '../../vendor/typo3/cms-core/Resources/Public/JavaScript/Contrib/intl-messageformat.js',
].map(path => fileURLToPath(new URL(path, import.meta.url))).find(path => existsSync(path));
const IntlMessageFormat = formatter === undefined ? null : (await import(formatter)).IntlMessageFormat;

const words = flatten(await interfaceWords());
const english = units(language('interface.xlf'), 'source');
const germanXml = language('de.interface.xlf');
const german = units(germanXml, 'target');
const samples = [0, 1, 2, 5, 12];

test('interface.xlf holds exactly the elements’ English words (Build/Scripts/interface-labels.mjs)', () => {
  assert.deepEqual(Object.keys(english), words.map(([id]) => id), 'same ids, same order');
  words.forEach(([id, source]) => assert.equal(english[id], source, id));
});

test('every word has a German translation the core loads, with the same values in it', () => {
  assert.deepEqual(Object.keys(german), Object.keys(english));
  assert.equal((germanXml.match(/<segment state="final">/g) ?? []).length, Object.keys(english).length, 'every segment is final');
  Object.entries(english).forEach(([id, source]) => {
    assert.notEqual(german[id].trim(), '', `${id} is empty`);
    assert.deepEqual(argumentNames(german[id]), argumentNames(source), `${id} keeps its values`);
  });
});

test('the built-in formatter renders the English defaults as TYPO3’s formatter does', { skip: IntlMessageFormat === null && 'intl-messageformat not installed' }, () => {
  words.forEach(([id, message]) => {
    const names = argumentNames(message);
    samples.forEach(sample => {
      const values = Object.fromEntries(names.map(name => [name, /^(count|pages|fields|total|position|number|uid)$/.test(name) ? sample : `«${name}»`]));
      assert.equal(format(message, values), String(new IntlMessageFormat(message, 'en').format(values)), `${id} with ${JSON.stringify(values)}`);
    });
  });
});

test('every German message is valid ICU and renders without leftovers', { skip: IntlMessageFormat === null && 'intl-messageformat not installed' }, () => {
  Object.entries(german).forEach(([id, message]) => {
    const values = Object.fromEntries(argumentNames(message).map(name => [name, /^(count|pages|fields|total|position|number|uid)$/.test(name) ? 2 : name]));
    const rendered = String(new IntlMessageFormat(message, 'de').format(values));
    assert.doesNotMatch(rendered, /[{}]/, `${id}: ${rendered}`);
  });
  assert.equal(new IntlMessageFormat(german['overview.shownAll'], 'de').format({ count: 1 }), '1 Formular');
  assert.equal(new IntlMessageFormat(german['overview.size'], 'de').format({ pages: 2, fields: 1 }), '2 Formularseiten · 1 Feld');
});

test('localize takes each word from the label provider and keeps the English where it has none', () => {
  const calls = [];
  const provider = {
    labels: { 'demo.save': 'Speichern', 'demo.rules': '{count, plural, one {1 Regel} other {# Regeln}}', 'demo.nested.deep': 'Tief' },
    get(key, values) {
      calls.push([key, values]);
      return values === undefined ? this.labels[key] : `${this.labels[key]}|${JSON.stringify(values)}`;
    },
  };
  const defaults = { save: 'Save', cancel: 'Cancel', rules: icu('{count, plural, one {1 rule} other {# rules}}', 'count'), nested: { deep: 'Deep', flat: 'Flat' } };
  const localized = localize(defaults, 'demo', provider);
  assert.equal(localized.save, 'Speichern');
  assert.equal(localized.cancel, 'Cancel');
  assert.equal(localized.nested.deep, 'Tief');
  assert.equal(localized.nested.flat, 'Flat');
  assert.equal(localized.rules(3), '{count, plural, one {1 Regel} other {# Regeln}}|{"count":3}', 'named values go to the provider');
  assert.equal(localize(defaults, 'demo', null), defaults, 'without a provider the defaults stay');
  assert.equal(defaults.rules(1), '1 rule');
  assert.equal(defaults.rules(1200), '1,200 rules');
});

test('the formatter handles exact cases, select and nested values', () => {
  assert.equal(format('{n, plural, =0 {none} one {one} other {# items}}', { n: 0 }), 'none');
  assert.equal(format('{kind, select, page {a page} other {a field}}', { kind: 'page' }), 'a page');
  assert.equal(format('{count, plural, one {1 rule in {form}} other {# rules in {form}}}', { count: 2, form: 'Contact' }), '2 rules in Contact');
});

/*
 * Two words that are never mixed: a part of a form is a "form page" ("Formularseite"), a place on the
 * website is a "page of the site" ("Seite der Website") or stands under "Used on". A bare "page" is
 * allowed only where it can only mean the website: these ids, checked one by one.
 */
const SITE_PAGE_WORDS = new Set([
  'overview.pages', 'overview.openPage', 'overview.showPlaces', 'editor.openInPageModule', 'editor.model',
  'settings.privacyPage', 'settings.pageId', 'settings.unknownPage',
]);

test('a part of a form is always a “form page”, never a bare “page”', () => {
  const bare = /\bpages?\b/i;
  Object.entries(english).forEach(([id, source]) => {
    const withoutFormPage = source.replace(/\{\s*\w+\s*[,}]/g, '').replace(/form pages?/gi, '').replace(/pages? of the site/gi, '').replace(/page module/gi, '');
    if (bare.test(withoutFormPage)) {
      assert.ok(SITE_PAGE_WORDS.has(id), `${id}: “${source}” says “page” without saying which`);
    }
  });
  Object.entries(german).forEach(([id, target]) => {
    const withoutFormPage = target.replace(/\{\s*\w+\s*[,}]/g, '').replace(/Formularseiten?/g, '').replace(/Seiten? der Website/g, '').replace(/Seitenmodul/g, '').replace(/Datenschutzseite/g, '');
    if (/\bSeiten?\b/.test(withoutFormPage)) {
      assert.ok(SITE_PAGE_WORDS.has(id), `${id}: „${target}“ sagt „Seite“, ohne zu sagen, welche`);
    }
  });
  assert.match(english['editor.formPage'], /^Form page/);
  assert.match(german['editor.formPage'], /^Formularseite/);
});

test('the server’s messages keep the two words apart as well', () => {
  // Pages of the site named by their id, the privacy page, and the title a new form page gets.
  const allowed = new Set(['settings.problem.page', 'settings.problem.storage', 'settings.problem.privacyPage', 'template.page', 'preview.forbidden']);
  const englishMessages = units(language('messages.xlf'), 'source');
  const germanMessages = units(language('de.messages.xlf'), 'target');
  Object.entries(englishMessages).forEach(([id, source]) => {
    const rest = source.replace(/form pages?/gi, '').replace(/pages? of the site/gi, '');
    assert.ok(!/\bpages?\b/i.test(rest) || allowed.has(id), `${id}: “${source}”`);
  });
  Object.entries(germanMessages).forEach(([id, target]) => {
    const rest = target.replace(/Formularseiten?/g, '').replace(/Seiten? der Website/g, '').replace(/Datenschutzseite/g, '');
    assert.ok(!/\bSeiten?\b/.test(rest) || allowed.has(id), `${id}: „${target}“`);
  });
});
