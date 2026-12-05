import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as doc from '../../Resources/Public/JavaScript/document.js';

const fixture = () => JSON.parse(readFileSync(new URL('../Fixtures/form-document.support.json', import.meta.url), 'utf8'));

test('markers are lower-case names, transliterated and unique', () => {
  assert.equal(doc.markerFromLabel('Phone number'), 'phone_number');
  assert.equal(doc.markerFromLabel('Straße & Hausnummer'), 'strasse_hausnummer');
  assert.equal(doc.markerFromLabel('Größe (cm)'), 'groesse_cm');
  assert.equal(doc.markerFromLabel('Ünïcödé'), 'uenicoede');
  assert.equal(doc.markerFromLabel('2nd address'), 'field_2nd_address');
  assert.equal(doc.markerFromLabel('???'), 'field');
  assert.equal(doc.markerFromLabel('Email', ['email']), 'email_02');
  assert.equal(doc.markerFromLabel('Email', ['email', 'email_02']), 'email_03');
});

test('adding a field leaves the given document untouched and gives choice fields options', () => {
  const before = fixture();
  const snapshot = JSON.stringify(before);
  const { document: after, id } = doc.addField(before, 'page-3001', 'radio', 'Preferred contact', 2, ['Email', 'Phone']);

  assert.equal(JSON.stringify(before), snapshot);
  const added = doc.findField(after, id);
  assert.equal(added.fieldIndex, 2);
  assert.equal(added.field.marker, 'preferred_contact');
  assert.deepEqual(added.field.options.map(option => option.value), ['email', 'phone']);
  assert.equal(after.pages[0].fields.length, before.pages[0].fields.length + 1);
});

test('a field of an unknown type or on an unknown page is not added', () => {
  const before = fixture();
  assert.equal(doc.addField(before, 'page-3001', 'nonsense', 'X').id, null);
  assert.equal(doc.addField(before, 'page-0', 'input', 'X').id, null);
});

test('a new field takes a marker no other field has', () => {
  const { document: after, id } = doc.addField(fixture(), 'page-3002', 'input', 'Email');
  assert.equal(doc.findField(after, id).field.marker, 'email_02');
});

test('the marker follows the label only until the field is saved or the marker is set by hand', () => {
  let { document, id } = doc.addField(fixture(), 'page-3001', 'input', 'Company');
  document = doc.updateField(document, id, { label: 'Company name' });
  assert.equal(doc.findField(document, id).field.marker, 'company_name');

  document = doc.updateField(document, id, { marker: 'firm' });
  document = doc.updateField(document, id, { label: 'Organisation' });
  assert.equal(doc.findField(document, id).field.marker, 'firm');

  // A saved field keeps its marker: mails and exports refer to it.
  const saved = doc.updateField(fixture(), 'field-9006', { label: 'Mobile' });
  assert.equal(doc.findField(saved, 'field-9006').field.marker, 'phone');
});

test('fields move within a page, across pages and step over a page edge', () => {
  const start = fixture();
  const order = document => document.pages.map(page => page.fields.map(field => field.id.replace('field-', '')).join(','));

  assert.deepEqual(order(doc.moveField(start, 'field-9006', 'page-3001', 0))[0], '9006,9001,9002,9003,9004,9005');
  assert.deepEqual(order(doc.moveField(start, 'field-9006', 'page-3002', 1)), ['9001,9002,9003,9004,9005', '9007,9006,9008,9009']);

  // Last field of page 1, one step down: first field of page 2.
  assert.deepEqual(order(doc.stepField(start, 'field-9006', 1)), ['9001,9002,9003,9004,9005', '9006,9007,9008,9009']);
  // First field of page 2, one step up: last field of page 1.
  assert.deepEqual(order(doc.stepField(start, 'field-9007', -1))[0], '9001,9002,9003,9004,9005,9006,9007');
  // No page above the first field: nothing happens.
  assert.equal(doc.stepField(start, 'field-9001', -1), start);
});

test('pages move, and the last page cannot be removed', () => {
  const start = fixture();
  assert.deepEqual(doc.movePage(start, 'page-3002', 0).pages.map(page => page.id), ['page-3002', 'page-3001']);

  const onePage = doc.removePage(start, 'page-3002');
  assert.equal(onePage.pages.length, 1);
  assert.equal(doc.removePage(onePage, 'page-3001'), onePage);
});

test('removing a field keeps the rules that mention it and reports them', () => {
  const start = fixture();
  assert.deepEqual(doc.rulesTouching(start, 'field-9003').map(rule => rule.id), ['rule-77']);
  assert.deepEqual(doc.rulesTouching(start, 'field-9004').map(rule => rule.id), ['rule-77']);

  const after = doc.removeField(start, 'field-9003');
  assert.equal(doc.findField(after, 'field-9003'), null);
  assert.equal(after.rules.length, start.rules.length);
});

test('only what is saved counts as a change', () => {
  const start = fixture();
  const sameContent = doc.clone(start);
  sameContent.hash = 'another';
  sameContent.meta.defaults.senderName = 'Someone else';
  assert.equal(doc.isChanged(start, sameContent), false);
  assert.equal(doc.isChanged(start, doc.updateForm(start, { title: 'Support' })), true);
  assert.equal(doc.isChanged(start, doc.moveField(start, 'field-9006', 'page-3001', 0)), true);
});

test('the pages that show a form are counted once, whatever the number of languages', () => {
  const usage = [
    { page: 640, pageTitle: 'Kontakt', content: 1, language: 1, hidden: false },
    { page: 640, pageTitle: 'Contact', content: 2, language: 0, hidden: false },
    { page: 640, pageTitle: '联系', content: 3, language: 2, hidden: false },
    { page: 22, pageTitle: 'Imprint', content: 4, language: 0, hidden: true },
  ];
  assert.deepEqual(doc.pagesOf(usage), [
    { page: 640, title: 'Contact', plugins: 3, languages: 3, hidden: false },
    { page: 22, title: 'Imprint', plugins: 1, languages: 1, hidden: true },
  ]);
  assert.deepEqual(doc.pagesOf([]), []);
  assert.deepEqual(doc.pagesOf(undefined), []);
});

test('pages with the same title are named once', () => {
  const usage = [
    { page: 1026, pageTitle: 'Element Library', content: 1, language: 0, hidden: false },
    { page: 1064, pageTitle: 'Element Library', content: 2, language: 0, hidden: false },
    { page: 640, pageTitle: 'Contact', content: 3, language: 0, hidden: false },
    { page: 640, pageTitle: 'Kontakt', content: 4, language: 1, hidden: false },
  ];
  assert.deepEqual(doc.placesOf(usage), [
    { title: 'Element Library', page: 1026, pages: 2, languages: 1 },
    { title: 'Contact', page: 640, pages: 1, languages: 2 },
  ]);
  assert.deepEqual(doc.placesOf(undefined), []);
});
