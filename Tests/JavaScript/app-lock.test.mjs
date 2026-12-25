import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';
import { ApiError } from '../../Resources/Public/JavaScript/api.js';

// Stub Lit so app.js can be imported and tested directly in Node without a browser DOM.
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    if (specifier === 'lit' || specifier.startsWith('lit/')) {
      return {
        url: 'data:text/javascript,export const html=()=>null;export const nothing=null;export class LitElement{};export const repeat=()=>null;',
        shortCircuit: true,
      };
    }
    return next(specifier, context);
  }
`), import.meta.url);

globalThis.customElements = { get: () => undefined, define: () => {} };
globalThis.window ??= { addEventListener() {}, removeEventListener() {} };

const { PowermailStudioApp } = await import('../../Resources/Public/JavaScript/app.js');

function createHarness(renew, save = async () => ({ document: { form: { uid: 42 } } })) {
  const saveButton = {
    disabled: false,
    toggleAttribute(name, force) {
      if (name === 'disabled') {
        this.disabled = Boolean(force);
      }
    },
  };
  const app = new PowermailStudioApp();
  app.actions = { save: saveButton };
  app.api = { renew, save, release() {} };
  app.document = { form: { uid: 42 }, meta: { permissions: { edit: true } } };
  app.unsaved = true;
  app.sync({ canSave: true, canUndo: true, canRedo: false });
  app.keepLock();
  return { app, saveButton };
}

test('losing the lock with {locked: false} preserves edits, disables saving and notifies the editor', async () => {
  const { app, saveButton } = createHarness(async () => ({ locked: false }));
  try {
    assert.equal(saveButton.disabled, false);

    await app.renewLock(42);

    assert.equal(app.lockLost, true);
    assert.equal(app.lockWarning, null);
    assert.equal(app.lockKept, false);
    assert.equal(app.unsaved, true, 'unsaved edits remain intact');
    assert.equal(saveButton.disabled, true, 'saving is disabled once lock is lost');
    assert.equal(app.message?.severity, 'danger');
    assert.equal(app.message?.text, app.labels.lockLost);
  } finally {
    app.stopKeepingLock();
  }
});

test('losing the lock with 423 names the other editor and disables saving while preserving edits', async () => {
  const { app, saveButton } = createHarness(async () => {
    throw new ApiError(423, { error: { code: 'locked', message: 'Locked' }, lockedBy: { user: 'Editor Anna' } });
  });
  try {
    await app.renewLock(42);

    assert.equal(app.lockLost, true);
    assert.equal(app.lockKept, false);
    assert.equal(app.unsaved, true);
    assert.equal(saveButton.disabled, true);
    assert.equal(app.message?.severity, 'danger');
    assert.equal(app.message?.text, 'Editor Anna is editing this form at the moment.');
  } finally {
    app.stopKeepingLock();
  }
});

test('null or malformed renewal responses are treated as transient failures until {locked: true}', async () => {
  const answers = [null, {}, { locked: true }];
  const { app, saveButton } = createHarness(async () => answers.shift());
  try {
    await app.renewLock(42);
    assert.equal(app.lockLost, false);
    assert.equal(app.lockKept, true);
    assert.equal(saveButton.disabled, false);
    assert.equal(app.lockWarning, app.labels.lockRenewFailed);

    await app.renewLock(42);
    assert.equal(app.lockLost, false);
    assert.equal(app.lockWarning, app.labels.lockRenewFailed);

    await app.renewLock(42);
    assert.equal(app.lockLost, false);
    assert.equal(app.lockWarning, null, 'only explicit {locked: true} clears the renewal warning');
  } finally {
    app.stopKeepingLock();
  }
});

test('transient renewal failures do not overwrite an active save-conflict message and its actions', async () => {
  let renewAttempt = 0;
  const { app, saveButton } = createHarness(
    async () => {
      renewAttempt += 1;
      if (renewAttempt === 1) {
        throw new TypeError('Failed to fetch');
      }
      return { locked: true };
    },
    async () => {
      throw new ApiError(409, {
        error: { code: 'conflict', message: 'Conflict' },
        document: { form: { uid: 42 }, hash: 'theirs' },
      });
    },
  );
  try {
    await app.save({ document: app.document, baseHash: 'mine' });
    assert.equal(app.message?.severity, 'warning');
    assert.equal(app.message?.text, app.labels.conflict);
    assert.equal(app.message?.actions.length, 2, 'conflict actions are present');

    await app.renewLock(42);
    assert.equal(app.lockLost, false);
    assert.equal(app.lockKept, true);
    assert.equal(saveButton.disabled, false);
    assert.equal(app.lockWarning, app.labels.lockRenewFailed);
    assert.equal(app.message?.text, app.labels.conflict, 'conflict message is preserved');
    assert.equal(app.message?.actions.length, 2, 'conflict actions remain intact');

    await app.renewLock(42);
    assert.equal(app.lockWarning, null, 'lock warning clears on recovery');
    assert.equal(app.message?.text, app.labels.conflict, 'conflict message still stays until resolved');
    assert.equal(app.message?.actions.length, 2);
  } finally {
    app.stopKeepingLock();
  }
});

test('HTTP 423 during save routes immediately through handleLockLost and blocks further saves', async () => {
  let saveCalls = 0;
  const { app, saveButton } = createHarness(
    async () => ({ locked: true }),
    async () => {
      saveCalls += 1;
      throw new ApiError(423, {
        error: { code: 'locked', message: 'Locked' },
        lockedBy: { user: 'Editor Anna' },
      });
    },
  );
  try {
    await app.save({ document: app.document, baseHash: 'mine' });

    assert.equal(saveCalls, 1);
    assert.equal(app.lockLost, true);
    assert.equal(app.lockKept, false);
    assert.equal(app.unsaved, true, 'unsaved edits remain intact');
    assert.equal(saveButton.disabled, true, 'saving is disabled right away');
    assert.equal(app.message?.severity, 'danger');
    assert.equal(app.message?.text, 'Editor Anna is editing this form at the moment.');

    await app.save({ document: app.document, baseHash: 'mine' });
    assert.equal(saveCalls, 1, 'subsequent save attempts are blocked while lock is lost');
  } finally {
    app.stopKeepingLock();
  }
});
