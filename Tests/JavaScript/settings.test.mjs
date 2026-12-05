import assert from 'node:assert/strict';
import { test } from 'node:test';

// settings.js defines a custom element; node has neither Lit nor a DOM. The
// three pure functions under test need neither, so the two imports get stubs.
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    if (specifier === 'lit') return { url: 'data:text/javascript,export const html=()=>null;export const nothing=null;export class LitElement{}', shortCircuit: true };
    return next(specifier, context);
  }`), import.meta.url);
globalThis.customElements = { get: () => undefined, define: () => {} };
const { complete, invalidFields, payload } = await import('../../Resources/Public/JavaScript/settings.js');

const good = { storagePid: 712, sender: { name: 'Webconsulting', email: 'office@webconsulting.at' }, receiver: { email: 'office@webconsulting.at' } };

test('settings the server left out are filled in', () => {
  const value = complete(good);
  assert.equal(value.receiver.subject, '');
  assert.equal(value.mailStoragePid, 0);
  assert.deepEqual(value.newForm, { spamProtection: false, privacyCheckbox: false, privacyPage: 0 });
  assert.deepEqual(complete(null).sender, { name: '', email: '' });
});

test('the titles of pages are shown but never saved', () => {
  const saved = payload({ ...good, titles: { 712: 'Forms' } });
  assert.equal('titles' in saved, false);
  assert.equal(saved.storagePid, 712);
});

test('addresses, the forms folder and the privacy page are checked', () => {
  assert.deepEqual(invalidFields(good), []);
  assert.deepEqual(invalidFields({ ...good, sender: { name: '', email: 'office@' } }), ['sender.email']);
  assert.deepEqual(invalidFields({ ...good, receiver: { email: '' } }), ['receiver.email']);
  assert.deepEqual(invalidFields({ ...good, storagePid: 0 }), ['storagePid']);
  assert.deepEqual(invalidFields({ ...good, mailStoragePid: -3 }), ['mailStoragePid']);
  // A privacy checkbox needs a page to link to; without the checkbox the page does not matter.
  assert.deepEqual(invalidFields({ ...good, newForm: { privacyCheckbox: true, privacyPage: 0 } }), ['newForm.privacyPage']);
  assert.deepEqual(invalidFields({ ...good, newForm: { privacyCheckbox: false, privacyPage: 0 } }), []);
});

test('an address is checked as the server checks it', async () => {
  const { isAddress } = await import('../../Resources/Public/JavaScript/settings.js');
  for (const good of ['office@webconsulting.at', ' forms@example.org ', 'a.b+c@d.co.uk']) {
    assert.equal(isAddress(good), true, good);
  }
  for (const bad of ['', 'office@', '@example.org', 'office@example', 'two words@example.org', 'a@b@c.de']) {
    assert.equal(isAddress(bad), false, bad);
  }
});
