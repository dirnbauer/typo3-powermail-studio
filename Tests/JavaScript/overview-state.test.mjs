import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  counts, mailDefaults, missingDefaults, offeredFilters, readState, sortBy, usualFolder, visibleForms, writeState,
} from '../../Resources/Public/JavaScript/overview-state.js';

const form = (uid, title, { used = false, hidden = false, mails = 0, last = 0, changed = 0, pid = 712 } = {}) => ({
  uid, pid, title, hidden, changed, location: { pid, title: pid === 712 ? 'Forms' : 'Elsewhere' },
  usage: used ? [{ page: uid * 10, pageTitle: title, content: 1, language: 0, hidden: false }] : [],
  mails: { count: mails, last },
});

const forms = [
  form(1, 'Support request', { used: true, mails: 12, last: 300, changed: 50 }),
  form(2, 'Contact', { used: true, mails: 31, last: 200, changed: 40 }),
  form(3, 'Newsletter', { changed: 30 }),
  form(4, 'Callback (old)', { hidden: true, mails: 1, last: 100, changed: 10, pid: 650 }),
  form(5, 'Élan survey', { changed: 20 }),
];
const titles = list => list.map(entry => entry.title);

test('the state is read from the address, and anything unknown falls back', () => {
  assert.deepEqual(readState(''), { q: '', filter: 'all', sort: 'name', dir: 'asc' });
  assert.deepEqual(readState('?filter=unused&q=news'), { q: 'news', filter: 'unused', sort: 'name', dir: 'asc' });
  // A column without a direction starts in its own: the most mails first.
  assert.deepEqual(readState('?sort=mails'), { q: '', filter: 'all', sort: 'mails', dir: 'desc' });
  assert.deepEqual(readState('?filter=nonsense&sort=uid&dir=sideways'), { q: '', filter: 'all', sort: 'name', dir: 'asc' });
  assert.deepEqual(readState(new URLSearchParams('sort=changed&dir=asc')).dir, 'asc');
});

test('the state is written into the address without defaults, and the module’s parameters stay', () => {
  const base = 'https://lab.test/typo3/module/content/powermail-studio?token=abc&site=desiderio';
  const written = new URL(writeState(base, { q: ' news ', filter: 'unused', sort: 'name', dir: 'asc' }));
  assert.equal(written.searchParams.get('token'), 'abc');
  assert.equal(written.searchParams.get('site'), 'desiderio');
  assert.equal(written.searchParams.get('q'), 'news');
  assert.equal(written.searchParams.get('filter'), 'unused');
  assert.equal(written.searchParams.has('sort'), false);
  assert.equal(written.searchParams.has('dir'), false);
  // Back to the defaults: the parameters go again.
  assert.equal(writeState(written.toString(), { q: '', filter: 'all', sort: 'name', dir: 'asc' }), base);
  // A direction is written only when it is not the column's own.
  assert.equal(new URL(writeState(base, { q: '', filter: 'all', sort: 'mails', dir: 'desc' })).searchParams.has('dir'), false);
  assert.equal(new URL(writeState(base, { q: '', filter: 'all', sort: 'mails', dir: 'asc' })).searchParams.get('dir'), 'asc');
  // What is written reads back as the same state.
  const state = { q: 'c', filter: 'used', sort: 'changed', dir: 'asc' };
  assert.deepEqual(readState(new URL(writeState(base, state)).search), state);
});

test('filters count their forms, and one that shows nothing is not offered', () => {
  assert.deepEqual(counts(forms), { all: 5, used: 2, unused: 3, hidden: 1 });
  assert.deepEqual(offeredFilters(forms.filter(entry => !entry.hidden)).map(entry => entry.filter), ['all', 'used', 'unused']);
  assert.deepEqual(offeredFilters([]), [{ filter: 'all', count: 0 }]);
});

test('search and filter work together; search ignores case and accents', () => {
  const state = { q: '', filter: 'all', sort: 'name', dir: 'asc' };
  assert.deepEqual(titles(visibleForms(forms, state)), ['Callback (old)', 'Contact', 'Élan survey', 'Newsletter', 'Support request']);
  assert.deepEqual(titles(visibleForms(forms, { ...state, filter: 'unused' })), ['Callback (old)', 'Élan survey', 'Newsletter']);
  assert.deepEqual(titles(visibleForms(forms, { ...state, filter: 'unused', q: 'NEWS' })), ['Newsletter']);
  assert.deepEqual(titles(visibleForms(forms, { ...state, q: 'elan' })), ['Élan survey']);
  assert.deepEqual(titles(visibleForms(forms, { ...state, filter: 'hidden' })), ['Callback (old)']);
  assert.deepEqual(visibleForms(forms, { ...state, filter: 'used', q: 'zzz' }), []);
});

test('name, mails and changed sort; a second click turns round, another column starts in its own direction', () => {
  let state = { q: '', filter: 'all', sort: 'name', dir: 'asc' };
  state = sortBy(state, 'mails');
  assert.deepEqual([state.sort, state.dir], ['mails', 'desc']);
  assert.deepEqual(titles(visibleForms(forms, state)), ['Contact', 'Support request', 'Callback (old)', 'Élan survey', 'Newsletter']);
  state = sortBy(state, 'mails');
  assert.equal(state.dir, 'asc');
  // Ties (no mails) are named A to Z either way.
  assert.deepEqual(titles(visibleForms(forms, state)).slice(0, 2), ['Élan survey', 'Newsletter']);
  state = sortBy(state, 'changed');
  assert.deepEqual([state.sort, state.dir], ['changed', 'desc']);
  assert.deepEqual(titles(visibleForms(forms, state)), ['Support request', 'Contact', 'Newsletter', 'Élan survey', 'Callback (old)']);
  state = sortBy(state, 'name');
  assert.deepEqual([state.sort, state.dir], ['name', 'asc']);
  // Sorting does not change the list it was given.
  assert.equal(forms[0].title, 'Support request');
});

test('the usual folder is the one most forms are kept in', () => {
  assert.equal(usualFolder(forms), 712);
  assert.equal(usualFolder([form(1, 'A', { pid: 650 })]), 650);
  assert.equal(usualFolder([]), null);
});

test('mail defaults are read from the list’s settings and from a document’s meta, and what is missing is named', () => {
  const fromList = mailDefaults({ sender: { name: 'Lab', email: 'forms@example.org' }, receiver: { email: '', subject: 'New' } });
  assert.deepEqual(fromList, { senderName: 'Lab', senderEmail: 'forms@example.org', receiverEmail: '', receiverSubject: 'New' });
  const fromMeta = mailDefaults({ senderName: '', senderEmail: '', receiverEmail: 'office@example.org' });
  assert.deepEqual(fromMeta, { senderName: '', senderEmail: '', receiverEmail: 'office@example.org', receiverSubject: '' });
  assert.deepEqual(missingDefaults(fromList), ['receiver']);
  assert.deepEqual(missingDefaults(fromMeta), ['sender']);
  assert.deepEqual(missingDefaults(mailDefaults(null)), ['sender', 'receiver']);
  assert.deepEqual(missingDefaults({ senderEmail: 'a@b.cd', receiverEmail: 'e@f.gh' }), []);
});
