/**
 * <webcon-forms-app>: what the module's controller renders. It connects the
 * overview and the editor to the server and owns what neither of them should
 * know about: loading, errors, the conflict when someone else saved first,
 * and the warning before unsaved work is left behind.
 *
 *   <webcon-forms-app view="overview" site="desiderio" urls='{…}' links='{…}'></webcon-forms-app>
 *   <webcon-forms-app view="editor" form="1486" urls='{…}' links='{…}'></webcon-forms-app>
 *   <webcon-forms-app view="settings" site="desiderio" urls='{…}' links='{…}'></webcon-forms-app>
 *
 * `urls` are the AJAX routes by name. `links` are the module's own pages:
 * `{ "overview": "…", "edit": "…form=__FORM__" }`. Moving between overview
 * and editor is a page load, so the browser's back button, the module's
 * DocHeader and bookmarks keep working.
 */

import { html, LitElement, nothing } from 'lit';
import { ApiError, createApi } from './api.js';
import './overview.js';
import './editor.js';
import './settings.js';

export const LABELS = {
  loading: 'Loading …',
  retry: 'Try again',
  back: 'All forms',
  saved: 'Saved.',
  created: title => `“${title}” created.`,
  duplicated: title => `“${title}” created.`,
  removed: 'Form deleted.',
  failed: 'That did not work.',
  conflict: 'Someone else changed this form while you were editing. Saving now would overwrite their work, so nothing was saved.',
  conflictTheirs: 'Load their version',
  conflictMine: 'Keep editing mine',
  locked: user => `${user} is editing this form at the moment.`,
  inUse: 'Pages started to use this form in the meantime. Nothing was deleted.',
  invalid: 'The form has problems that have to be solved before it can be saved.',
  forbidden: 'You are not allowed to do that.',
  leave: 'There are unsaved changes.',
};

export class WebconFormsApp extends LitElement {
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
    this.unsaved = false;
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
  }

  disconnectedCallback() {
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    super.disconnectedCallback();
  }

  firstUpdated() {
    this.api ??= createApi(this.urls);
    this.load();
  }

  async load() {
    this.state = 'loading';
    try {
      if (this.view === 'editor') {
        this.document = await this.api.get(this.form);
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
      } else {
        this.say('danger', this.explain(error));
      }
    } finally {
      this.saving = false;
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
      <div class="callout callout-${severity} wf-message" role=${severity === 'danger' || severity === 'warning' ? 'alert' : 'status'}>
        <div class="callout-content">
          <div class="callout-body">${text}</div>
          ${actions.length === 0 ? nothing : html`
            <div class="wf-message__actions">
              ${actions.map(action => html`<button type="button" class="btn btn-sm btn-default" @click=${action.run}>${action.label}</button>`)}
            </div>`}
        </div>
      </div>`;
  }

  render() {
    if (this.state === 'loading') {
      return html`<p class="wf-loading" role="status">${customElements.get('typo3-backend-spinner') ? html`<typo3-backend-spinner size="small"></typo3-backend-spinner> ` : nothing}${this.labels.loading}</p>`;
    }
    if (this.state === 'failed') {
      return html`${this.renderMessage()}<button type="button" class="btn btn-default" @click=${() => { this.message = null; this.load(); }}>${this.labels.retry}</button>`;
    }
    if (this.view === 'editor') {
      return html`
        ${this.renderMessage()}
        <webcon-forms-editor .document=${this.document} .saving=${this.saving} .links=${this.links}
          @document-change=${event => { this.unsaved = event.detail.changed; }}
          @save=${event => this.save(event.detail)}></webcon-forms-editor>`;
    }
    if (this.view === 'settings') {
      return html`
        ${this.renderMessage()}
        <webcon-forms-settings .settings=${this.list.settings} .saving=${this.saving} .readonly=${this.list.permissions?.settings === false}
          @settings-change=${event => { this.unsaved = event.detail.changed; }}
          @save=${event => this.saveSettings(event.detail.settings)}></webcon-forms-settings>`;
    }
    return html`
      ${this.renderMessage()}
      <webcon-forms-overview .data=${this.list} locale=${document.documentElement.lang || 'en'}
        @open=${event => this.go('edit', event.detail.form)}
        @create=${event => this.create(event.detail)}
        @rename=${event => this.change(() => this.api.rename(event.detail.form, event.detail.title))}
        @visibility=${event => this.change(() => this.api.setVisibility(event.detail.form, event.detail.hidden))}
        @duplicate=${event => this.change(() => this.api.duplicate(event.detail.form, event.detail.title), created => this.labels.duplicated(created.form.title))}
        @remove=${event => this.change(() => this.api.remove(event.detail.form, event.detail.confirmUsage), this.labels.removed)}></webcon-forms-overview>`;
  }
}

if (!customElements.get('webcon-forms-app')) {
  customElements.define('webcon-forms-app', WebconFormsApp);
}
