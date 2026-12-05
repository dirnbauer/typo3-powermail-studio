import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, createApi, ROUTES } from '../../Resources/Public/JavaScript/api.js';

const urls = Object.fromEntries(ROUTES.map(route => [`powermail_studio_${route}`, `/typo3/ajax/powermail-studio/${route}?token=abc`]));

/** A fetch that records what it was asked and answers from a queue. */
function fakeFetch(...answers) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body === undefined ? null : JSON.parse(init.body), headers: init.headers });
    const [status, body] = answers.shift();
    return { ok: status >= 200 && status < 300, status, json: async () => { if (body === undefined) { throw new SyntaxError('no json'); } return body; } };
  };
  return { fetch, calls };
}

test('reads go out as GET with their parameters and keep the route token', async () => {
  const { fetch, calls } = fakeFetch([200, { forms: [] }], [200, { version: 1 }]);
  const api = createApi(urls, fetch);

  assert.deepEqual(await api.list('desiderio'), { forms: [] });
  assert.deepEqual(await api.get(1486), { version: 1 });

  assert.equal(calls[0].method, 'GET');
  assert.equal(new URL(calls[0].url).searchParams.get('site'), 'desiderio');
  assert.equal(new URL(calls[0].url).searchParams.get('token'), 'abc');
  assert.equal(new URL(calls[1].url).searchParams.get('form'), '1486');
  assert.equal(calls[1].body, null);
});

test('a save posts the document as JSON and names the hash it was based on', async () => {
  const { fetch, calls } = fakeFetch([200, { document: { hash: 'new' }, messages: [] }]);
  const api = createApi(urls, fetch);
  const document = { version: 1, hash: 'old', form: { uid: 1486 } };

  const saved = await api.save(document, 'old');

  assert.equal(saved.document.hash, 'new');
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(calls[0].body, document);
  assert.equal(new URL(calls[0].url).searchParams.get('baseHash'), 'old');
  assert.equal(calls[0].headers['Content-Type'], 'application/json');
});

test('the small writes send exactly what the contract names', async () => {
  const { fetch, calls } = fakeFetch(...Array.from({ length: 7 }, () => [200, {}]));
  const api = createApi(urls, fetch);

  await api.create('desiderio', 'Event', 'appointment');
  await api.duplicate(1486, 'Support (copy)');
  await api.rename(1486, 'Support');
  await api.setVisibility(1486, true);
  await api.remove(1486);
  await api.remove(1486, true);
  await api.saveSettings('desiderio', { storagePid: 712 });

  assert.deepEqual(calls.map(call => [new URL(call.url).pathname.split('/').at(-1), call.body]), [
    ['create', { site: 'desiderio', title: 'Event', template: 'appointment' }],
    ['duplicate', { form: 1486, title: 'Support (copy)' }],
    ['rename', { form: 1486, title: 'Support' }],
    ['visibility', { form: 1486, hidden: true }],
    ['delete', { form: 1486, confirmUsage: false }],
    ['delete', { form: 1486, confirmUsage: true }],
    ['settings_save', { site: 'desiderio', settings: { storagePid: 712 } }],
  ]);
});

test('a conflict on save carries the current document', async () => {
  const { fetch } = fakeFetch([409, { error: { code: 'conflict', message: 'Changed by someone else' }, document: { hash: 'theirs' } }]);
  const error = await createApi(urls, fetch).save({}, 'mine').catch(caught => caught);

  assert.ok(error instanceof ApiError);
  assert.equal(error.isConflict, true);
  assert.equal(error.isInUse, false);
  assert.equal(error.document.hash, 'theirs');
  assert.equal(error.message, 'Changed by someone else');
});

test('a form in use, a lock and invalid input are told apart', async () => {
  const { fetch } = fakeFetch(
    [409, { error: { code: 'inUse', message: 'Used on 2 pages' }, usage: [{ page: 640, pageTitle: 'Contact' }] }],
    [423, { error: { code: 'locked', message: 'Locked' }, lockedBy: { user: 'Editor Anna' } }],
    [400, { error: { code: 'invalid', message: 'Not valid', field: 'title' }, problems: [{ code: 'title.empty' }] }],
    [403, { error: { code: 'forbidden', message: 'Not allowed' } }],
  );
  const api = createApi(urls, fetch);

  const inUse = await api.remove(1401).catch(caught => caught);
  assert.deepEqual([inUse.isInUse, inUse.isConflict, inUse.usage[0].pageTitle], [true, false, 'Contact']);

  const locked = await api.rename(1403, 'X').catch(caught => caught);
  assert.deepEqual([locked.isLocked, locked.lockedBy.user], [true, 'Editor Anna']);

  const invalid = await api.save({}, 'h').catch(caught => caught);
  assert.deepEqual([invalid.status, invalid.code, invalid.field, invalid.problems[0].code], [400, 'invalid', 'title', 'title.empty']);

  const forbidden = await api.list('x').catch(caught => caught);
  assert.deepEqual([forbidden.status, forbidden.code], [403, 'forbidden']);
});

test('an answer that is no JSON still becomes an error with its status', async () => {
  const { fetch } = fakeFetch([500, undefined]);
  const error = await createApi(urls, fetch).list('x').catch(caught => caught);
  assert.deepEqual([error.status, error.code, error.message], [500, 'unknown', 'Request failed (500)']);
});

test('a route the module did not hand out fails loudly', () => {
  assert.throws(() => createApi({}, async () => ({})).list('x'), /No URL for route powermail_studio_list/);
});
