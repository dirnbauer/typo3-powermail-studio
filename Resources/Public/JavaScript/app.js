/**
 * <powermail-studio-app>: what the module's controller renders. It connects the
 * overview and the editor to the server and owns what neither of them should
 * know about: loading, errors, the conflict when someone else saved first,
 * and the warning before unsaved work is left behind.
 *
 *   <powermail-studio-app view="overview" site="desiderio" urls='{…}' links='{…}'></powermail-studio-app>
 *   <powermail-studio-app view="editor" form="1486" urls='{…}' links='{…}'></powermail-studio-app>
 *   <powermail-studio-app view="settings" site="desiderio" urls='{…}' links='{…}'></powermail-studio-app>
 *
 * `urls` are the AJAX routes by name. `links` are the module's own pages:
 * `{ "overview": "…", "edit": "…form=__FORM__" }`. Moving between overview
 * and editor is a page load, so the browser's back button, the module's
 * DocHeader and bookmarks keep working.
 *
 * The DocHeader is TYPO3's (ModuleTemplate's button bar). Its buttons with
 * `data-powermail-studio-action` (new, save, undo, redo) are rendered by the
 * controller and act on the element of the view; the app enables and
 * disables them as the view's state changes. Without them (the harness) the
 * editor and the settings show their own buttons.
 */

import { html, LitElement, nothing } from 'lit';
import { ApiError, createApi } from './api.js';
import { icu, localize, useLabels } from './i18n.js';
import './overview.js';
import './editor.js';
import './settings.js';

export const LABELS = {
  loading: 'Loading …',
  retry: 'Try again',
  back: 'All forms',
  saved: 'Saved.',
  created: icu('“{title}” created.', 'title'),
  duplicated: icu('“{title}” created.', 'title'),
  removed: 'Form deleted.',
  failed: 'That did not work.',
  conflict: 'Someone else changed this form while you were editing. Saving now would overwrite their work, so nothing was saved.',
  conflictTheirs: 'Load their version',
  conflictMine: 'Keep editing mine',
  locked: icu('{user} is editing this form at the moment.', 'user'),
  lockLost: 'You no longer hold the edit lock for this form. Your unsaved changes are still here, but saving is disabled.',
  lockRenewFailed: 'Could not reach the server to renew the edit lock. Your unsaved changes are still here; renewal will be tried again automatically.',
  inUse: 'Pages of the site started to use this form in the meantime. Nothing was deleted.',
  invalid: 'The form has problems that have to be solved before it can be saved.',
  forbidden: 'You are not allowed to do that.',
  leave: 'There are unsaved changes.',
  defaultsSaved: 'Mail defaults saved.',
};

/** How often an open editor renews its lock; locks older than two hours are ignored by the server. */
export const RENEW_EVERY = 5 * 60 * 1000;

/** The DocHeader's buttons the interface acts on, by action. */
function docHeaderActions(root = globalThis.document) {
  const actions = {};
  root?.querySelectorAll?.('[data-powermail-studio-action]').forEach(button => {
    actions[button.dataset.powermailStudioAction] = button;
  });
  return actions;
}

export class PowermailStudioApp extends LitElement {
  static properties = {
    view: { type: String },
    site: { type: String },
    form: { type: Number },
    urls: { type: Object },
    links: { type: Object },
    labels: { attribute: false },
    api: { attribute: false },
    state: { state: true },
    list: { state: true },
    document: { state: true },
    message: { state: true },
    saving: { state: true },
    lockLost: { state: true },
    lockWarning: { state: true },
  };

  constructor() {
    super();
    this.view = 'overview';
    this.site = '';
    this.form = 0;
    this.urls = {};
    this.links = {};
    this.labels = LABELS;
    this.api = null;
    this.state = 'loading'; // loading | ready | failed
    this.list = null;
    this.document = null;
    this.message = null; // { severity, text, actions: [{ label, run }] }
    this.saving = false;
    this.lockLost = false;
    this.lockWarning = null;
    this.lastEditorState = {};
    this.unsaved = false;
    this.actions = docHeaderActions();
    this.onAction = event => this.act(event.currentTarget.dataset.powermailStudioAction, event.currentTarget);
    this.onBeforeUnload = event => {
      if (this.unsaved) {
        event.preventDefault();
        event.returnValue = this.labels.leave;
      }
    };
  }

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('beforeunload', this.onBeforeUnload);
    Object.values(this.actions).forEach(button => button.addEventListener('click', this.onAction));
  }

  disconnectedCallback() {
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    this.stopKeepingLock();
    Object.values(this.actions).forEach(button => button.removeEventListener('click', this.onAction));
    super.disconnectedCallback();
  }

  /**
   * Opening the form locked it (`get`). While the editor stays open the lock is renewed; when the
   * page goes away (Close, back, another module, the tab closed) it is released. A form someone else
   * holds is neither renewed nor released by this editor.
   */
  keepLock() {
    const form = this.document?.form;
    if (this.lockKept || !form || form.lockedBy || this.document.meta?.permissions?.edit === false || typeof this.api.renew !== 'function') {
      return;
    }
    this.lockKept = true;
    this.renewTimer = setInterval(() => { void this.renewLock(form.uid); }, RENEW_EVERY);
    this.onPageHide = () => { this.api.release?.(form.uid); };
    // Back from the browser's cache: the lock was released on the way out, take it again.
    this.onPageShow = event => { if (event.persisted) { void this.renewLock(form.uid); } };
    window.addEventListener('pagehide', this.onPageHide);
    window.addEventListener('pageshow', this.onPageShow);
  }

  /**
   * Renews the active record lock. Only `{locked: true}` confirms the lock is still held;
   * `{locked: false}`, 423, 403 or 404 definitively lose the lock (preserving unsaved edits while
   * disabling saving); malformed responses and transient network/5xx errors show a separate lock
   * warning without overwriting actionable messages (such as save conflicts) or stopping retries.
   */
  async renewLock(formUid) {
    try {
      const answer = await this.api.renew(formUid);
      if (answer?.locked === true) {
        this.lockWarning = null;
        return;
      }
      if (answer?.locked === false) {
        this.handleLockLost(this.labels.lockLost);
        return;
      }
      this.lockWarning = this.labels.lockRenewFailed;
    } catch (error) {
      if (error instanceof ApiError && (error.isLocked || error.status === 403 || error.status === 404)) {
        this.handleLockLost(error.isLocked ? this.labels.locked(error.lockedBy?.user ?? '…') : this.explain(error));
        return;
      }
      this.lockWarning = this.labels.lockRenewFailed;
    }
  }

  handleLockLost(reason) {
    this.lockLost = true;
    this.lockWarning = null;
    this.stopKeepingLock();
    this.sync(this.lastEditorState);
    this.say('danger', reason);
  }

  stopKeepingLock() {
    clearInterval(this.renewTimer);
    this.renewTimer = null;
    if (this.onPageHide) {
      window.removeEventListener('pagehide', this.onPageHide);
      window.removeEventListener('pageshow', this.onPageShow);
    }
    this.lockKept = false;
  }

  /** Whether the DocHeader carries the view's buttons (the module) or the view shows its own (the harness). */
  get external() {
    return Object.keys(this.actions).length > 0;
  }

  /** A DocHeader button was used. */
  act(action, button) {
    if (button.disabled) {
      return;
    }
    const view = this.querySelector('powermail-studio-editor, powermail-studio-settings, powermail-studio-overview');
    if (action === 'new') {
      view?.openCreate?.(button);
    } else if (action === 'save') {
      view?.requestSave?.();
    } else if (action === 'undo') {
      view?.undo?.();
    } else if (action === 'redo') {
      view?.redo?.();
    }
  }

  /** The view tells what can be done now; the DocHeader's buttons follow. */
  sync({ canSave = false, canUndo = false, canRedo = false } = {}) {
    this.lastEditorState = { canSave, canUndo, canRedo };
    const set = (action, enabled) => {
      const button = this.actions[action];
      if (button !== undefined) {
        button.disabled = !enabled;
        button.toggleAttribute('disabled', !enabled);
      }
    };
    set('save', canSave && !this.saving && !this.lockLost);
    set('undo', canUndo);
    set('redo', canRedo);
  }

  /** Mail defaults from the overview's band or the Delivery tab: only the four values are sent. */
  async saveMailDefaults(event) {
    const { settings, reply } = event.detail;
    try {
      const answer = await this.api.saveSettings(this.site, settings);
      if (this.view === 'editor') {
        this.querySelector('powermail-studio-editor')?.setDefaults?.(answer.settings);
      } else {
        this.list = { ...this.list, settings: answer.settings };
      }
      this.message = null;
      reply({ ok: true });
    } catch (error) {
      if (error instanceof ApiError && error.fields !== null) {
        reply({ ok: false, fields: error.fields });
      } else {
        this.say('danger', this.explain(error));
        reply({ ok: false });
      }
    }
  }

  async firstUpdated() {
    this.api ??= createApi(this.urls);
    await this.loadLabels();
    this.load();
  }

  /**
   * The interface's words in the user's language: TYPO3's label provider for this extension's
   * domain (interface.xlf). Outside the backend (the harness) the import fails, the English stays.
   */
  async loadLabels() {
    try {
      const module = await import('~labels/powermail_studio.interface');
      useLabels(module.default);
    } catch {
      useLabels(null);
    }
    this.labels = localize(LABELS, 'app');
  }

  async load() {
    this.state = 'loading';
    this.lockLost = false;
    this.lockWarning = null;
    try {
      if (this.view === 'editor') {
        this.document = await this.api.get(this.form);
        this.keepLock();
      } else {
        this.list = await this.api.list(this.site);
      }
      this.state = 'ready';
    } catch (error) {
      this.state = 'failed';
      this.say('danger', this.explain(error));
    }
  }

  /** What an error means for the person in front of the screen. */
  explain(error) {
    if (!(error instanceof ApiError)) {
      return this.labels.failed;
    }
    if (error.isLocked) {
      return this.labels.locked(error.lockedBy?.user ?? '…');
    }
    if (error.isInUse) {
      return this.labels.inUse;
    }
    if (error.status === 403) {
      return this.labels.forbidden;
    }
    if (error.status === 400 && error.problems !== null) {
      return this.labels.invalid;
    }
    return error.code === 'unknown' ? this.labels.failed : error.message;
  }

  say(severity, text, actions = []) {
    this.message = { severity, text, actions };
  }

  /** A passing confirmation: the backend's own notification where there is one, the message line otherwise. */
  async confirm(text) {
    try {
      const { default: Notification } = await import('@typo3/backend/notification.js');
      Notification.success(text, '', 3);
      this.message = null;
    } catch {
      this.say('success', text);
    }
  }

  go(link, form = null) {
    const target = String(this.links[link] ?? '').replace('__FORM__', String(form ?? ''));
    const event = new CustomEvent('navigate', { detail: { link, form, url: target }, cancelable: true, bubbles: true });
    if (this.dispatchEvent(event) && target !== '') {
      window.location.assign(target);
    }
  }

  /** Run a change of the list, then show the list as the server has it now. */
  async change(action, done) {
    try {
      const result = await action();
      this.list = await this.api.list(this.site);
      if (done !== undefined) {
        await this.confirm(typeof done === 'function' ? done(result) : done);
      } else {
        this.message = null;
      }
      return result;
    } catch (error) {
      this.say('danger', this.explain(error));
      if (error instanceof ApiError && (error.isInUse || error.status === 404)) {
        this.list = await this.api.list(this.site).catch(() => this.list);
      }
      return null;
    }
  }

  async create({ site, title, template }) {
    try {
      const created = await this.api.create(site, title, template);
      this.go('edit', created.form.uid);
    } catch (error) {
      this.say('danger', this.explain(error));
    }
  }

  async save({ document, baseHash }) {
    if (this.lockLost) {
      return;
    }
    this.saving = true;
    try {
      const saved = await this.api.save(document, baseHash);
      this.document = saved.document;
      this.unsaved = false;
      await this.confirm(this.labels.saved);
    } catch (error) {
      if (error instanceof ApiError && error.isConflict) {
        const theirs = error.document;
        this.say('warning', this.labels.conflict, [
          { label: this.labels.conflictTheirs, run: () => { this.document = theirs; this.unsaved = false; this.message = null; } },
          { label: this.labels.conflictMine, run: () => { this.message = null; } },
        ]);
      } else if (error instanceof ApiError && error.isLocked) {
        this.handleLockLost(this.labels.locked(error.lockedBy?.user ?? '…'));
      } else {
        this.say('danger', this.explain(error));
      }
    } finally {
      this.saving = false;
      this.sync(this.lastEditorState);
    }
  }

  async saveSettings(settings) {
    this.saving = true;
    try {
      const answer = await this.api.saveSettings(this.site, settings);
      this.list = { ...this.list, settings: answer.settings };
      this.unsaved = false;
      await this.confirm(this.labels.saved);
    } catch (error) {
      this.say('danger', this.explain(error));
    } finally {
      this.saving = false;
    }
  }

  renderMessage() {
    if (this.message === null) {
      return nothing;
    }
    const { severity, text, actions } = this.message;
    return html`
      <div class="callout callout-${severity} ps-message" role=${severity === 'danger' || severity === 'warning' ? 'alert' : 'status'}>
        <div class="callout-content">
          <div class="callout-body">${text}</div>
          ${actions.length === 0 ? nothing : html`
            <div class="ps-message__actions">
              ${actions.map(action => html`<button type="button" class="btn btn-sm btn-default" @click=${action.run}>${action.label}</button>`)}
            </div>`}
        </div>
      </div>`;
  }

  renderLockWarning() {
    if (this.lockWarning === null) {
      return nothing;
    }
    return html`
      <div class="callout callout-warning ps-message ps-lock-warning" role="status">
        <div class="callout-content">
          <div class="callout-body">${this.lockWarning}</div>
        </div>
      </div>`;
  }

  render() {
    if (this.state === 'loading') {
      return html`<p class="ps-loading" role="status">${customElements.get('typo3-backend-spinner') ? html`<typo3-backend-spinner size="small"></typo3-backend-spinner> ` : nothing}${this.labels.loading}</p>`;
    }
    if (this.state === 'failed') {
      return html`${this.renderMessage()}<button type="button" class="btn btn-default" @click=${() => { this.message = null; this.load(); }}>${this.labels.retry}</button>`;
    }
    if (this.view === 'editor') {
      return html`
        ${this.renderMessage()}
        ${this.renderLockWarning()}
        <powermail-studio-editor .document=${this.document} .saving=${this.saving} ?save-disabled=${this.lockLost} .links=${this.links} ?external=${this.external}
          @document-change=${event => { this.unsaved = event.detail.changed; }}
          @editor-state=${event => this.sync(event.detail)}
          @mail-defaults-save=${event => this.saveMailDefaults(event)}
          @save=${event => this.save(event.detail)}></powermail-studio-editor>`;
    }
    if (this.view === 'settings') {
      return html`
        ${this.renderMessage()}
        <powermail-studio-settings .settings=${this.list.settings} .saving=${this.saving} .readonly=${this.list.permissions?.settings === false}
          site-title=${this.list.site?.title ?? ''} ?external=${this.external}
          @settings-state=${event => this.sync(event.detail)}
          @settings-change=${event => { this.unsaved = event.detail.changed; }}
          @save=${event => this.saveSettings(event.detail.settings)}></powermail-studio-settings>`;
    }
    return html`
      ${this.renderMessage()}
      <powermail-studio-overview .data=${this.list} .links=${this.links} locale=${document.documentElement.lang || 'en'}
        @open=${event => { event.preventDefault(); this.go('edit', event.detail.form); }}
        @mail-defaults-save=${event => this.saveMailDefaults(event)}
        @create=${event => this.create(event.detail)}
        @rename=${event => this.change(() => this.api.rename(event.detail.form, event.detail.title))}
        @visibility=${event => this.change(() => this.api.setVisibility(event.detail.form, event.detail.hidden))}
        @duplicate=${event => this.change(() => this.api.duplicate(event.detail.form, event.detail.title), created => this.labels.duplicated(created.form.title))}
        @remove=${event => this.change(() => this.api.remove(event.detail.form, event.detail.confirmUsage), this.labels.removed)}></powermail-studio-overview>`;
  }
}

if (!customElements.get('powermail-studio-app')) {
  customElements.define('powermail-studio-app', PowermailStudioApp);
}
