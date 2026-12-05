/**
 * <webcon-forms-settings>: what every form of a site starts from.
 *
 * Sender, receiver and the folders are site settings (`webconForms.*`, the
 * same values Site Management → Settings shows). The element edits a copy of
 * the `settings` it is given and asks for a save with a `save` event; the
 * host hands the saved settings back through `settings`.
 *
 * Folders and pages are entered by their id, as in the site settings. When
 * the server sends `settings.titles` ({ "712": "Forms" }), the title is shown
 * next to the id so a wrong number is noticed.
 *
 * Light DOM, so the backend's form styles apply.
 */

import { html, LitElement, nothing } from 'lit';

export const LABELS = {
  title: 'Settings',
  intro: 'What every form of this site starts from. A page that shows a form can still set its own sender and receiver.',
  mail: 'Mail',
  senderName: 'Sender name',
  senderEmail: 'Sender address',
  senderHelp: 'Mails to visitors come from this address.',
  receiverEmail: 'Receiver address',
  receiverHelp: 'Where a submitted form is sent unless the form or Jev says otherwise.',
  receiverSubject: 'Subject',
  storage: 'Where things are kept',
  storagePid: 'Folder for forms',
  storageHelp: 'New forms are created here. Forms stored elsewhere stay where they are and stay listed.',
  mailStoragePid: 'Folder for received mails',
  mailStorageHelp: 'Empty: the page that shows the form.',
  confirmationPage: 'Page shown after sending',
  confirmationHelp: 'Empty: the form shows its own thank-you text.',
  newForms: 'New forms',
  spamProtection: 'Start with spam protection',
  privacyCheckbox: 'Start with a privacy checkbox',
  privacyPage: 'Privacy page',
  pageId: 'Page id',
  unknownPage: 'No page with this id.',
  save: 'Save settings',
  saved: 'Saved',
  unsaved: 'Unsaved changes',
  invalid: 'Please correct the marked fields.',
  readonly: 'Only administrators can change these settings.',
};

const blank = () => ({
  storagePid: 0,
  mailStoragePid: 0,
  sender: { name: '', email: '' },
  receiver: { email: '', subject: '' },
  confirmationPage: 0,
  newForm: { spamProtection: false, privacyCheckbox: false, privacyPage: 0 },
  titles: {},
});

/** The settings with every key present, whatever the server left out. */
export function complete(settings) {
  const base = blank();
  const given = settings ?? {};
  return {
    ...base,
    ...given,
    sender: { ...base.sender, ...given.sender },
    receiver: { ...base.receiver, ...given.receiver },
    newForm: { ...base.newForm, ...given.newForm },
    titles: { ...given.titles },
  };
}

/** What is saved: everything but the titles, which only the server knows. */
export function payload(settings) {
  const { titles, ...rest } = complete(settings);
  return rest;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Field names that cannot be saved as they are. */
export function invalidFields(settings) {
  const value = complete(settings);
  const wrong = [];
  if (!EMAIL.test(value.sender.email.trim())) wrong.push('sender.email');
  if (!EMAIL.test(value.receiver.email.trim())) wrong.push('receiver.email');
  if (!(Number(value.storagePid) > 0)) wrong.push('storagePid');
  ['mailStoragePid', 'confirmationPage'].forEach(key => { if (Number(value[key]) < 0 || !Number.isInteger(Number(value[key]))) wrong.push(key); });
  if (value.newForm.privacyCheckbox && !(Number(value.newForm.privacyPage) > 0)) wrong.push('newForm.privacyPage');
  return wrong;
}

export class WebconFormsSettings extends LitElement {
  static properties = {
    settings: { attribute: false },
    labels: { attribute: false },
    saving: { type: Boolean },
    readonly: { type: Boolean },
    draft: { state: true },
    tried: { state: true },
  };

  constructor() {
    super();
    this.settings = null;
    this.labels = LABELS;
    this.saving = false;
    this.readonly = false;
    this.draft = null;
    this.tried = false;
  }

  createRenderRoot() {
    return this;
  }

  willUpdate(changed) {
    // New settings from outside (first load, or the answer to a save) start the draft over.
    if (changed.has('settings')) {
      this.draft = this.settings === null ? null : complete(this.settings);
      this.tried = false;
    }
  }

  get changed() {
    return this.draft !== null && JSON.stringify(payload(this.draft)) !== JSON.stringify(payload(this.settings));
  }

  set(path, value) {
    const next = structuredClone(this.draft);
    const keys = path.split('.');
    keys.slice(0, -1).reduce((object, key) => object[key], next)[keys.at(-1)] = value;
    this.draft = next;
    this.dispatchEvent(new CustomEvent('settings-change', { detail: { settings: payload(next), changed: this.changed } }));
  }

  save(event) {
    event.preventDefault();
    this.tried = true;
    const wrong = invalidFields(this.draft);
    if (wrong.length > 0) {
      this.updateComplete.then(() => this.querySelector('[aria-invalid="true"]')?.focus());
      return;
    }
    this.dispatchEvent(new CustomEvent('save', { detail: { settings: payload(this.draft) } }));
  }

  value(path) {
    return path.split('.').reduce((object, key) => object[key], this.draft);
  }

  text(path, label, { type = 'text', help = '', autocomplete = 'off' } = {}) {
    const invalid = this.tried && invalidFields(this.draft).includes(path);
    const id = `wf-setting-${path.replace('.', '-')}`;
    return html`
      <div class="wf-prop">
        <label class="wf-prop__label" for=${id}>${label}</label>
        <input class="form-control" id=${id} type=${type} autocomplete=${autocomplete} ?disabled=${this.readonly}
          aria-invalid=${invalid ? 'true' : nothing} aria-describedby=${help === '' ? nothing : `${id}-help`}
          .value=${this.value(path)} @change=${event => this.set(path, event.target.value.trim())}>
        ${help === '' ? nothing : html`<span class="wf-prop__help" id="${id}-help">${help}</span>`}
      </div>`;
  }

  page(path, label, help = '') {
    const invalid = this.tried && invalidFields(this.draft).includes(path);
    const id = `wf-setting-${path.replace('.', '-')}`;
    const uid = Number(this.value(path)) || 0;
    const title = this.draft.titles[String(uid)];
    const known = Object.keys(this.settings?.titles ?? {}).length > 0;
    return html`
      <div class="wf-prop">
        <label class="wf-prop__label" for=${id}>${label}</label>
        <div class="wf-page">
          <input class="form-control wf-page__id" id=${id} type="number" min="0" step="1" inputmode="numeric" ?disabled=${this.readonly}
            aria-invalid=${invalid ? 'true' : nothing} aria-describedby="${id}-help"
            .value=${uid === 0 ? '' : String(uid)} placeholder=${this.labels.pageId}
            @change=${event => this.set(path, Number(event.target.value) || 0)}>
          ${uid > 0 && title !== undefined ? html`<span class="wf-page__title">${title}</span>` : nothing}
          ${uid > 0 && title === undefined && known ? html`<span class="wf-page__title wf-page__title--unknown">${this.labels.unknownPage}</span>` : nothing}
        </div>
        <span class="wf-prop__help" id="${id}-help">${help}</span>
      </div>`;
  }

  check(path, label) {
    return html`
      <label class="form-check wf-check">
        <input class="form-check-input" type="checkbox" ?disabled=${this.readonly} .checked=${Boolean(this.value(path))} @change=${event => this.set(path, event.target.checked)}>
        <span class="form-check-label">${label}</span>
      </label>`;
  }

  render() {
    if (this.draft === null) {
      return nothing;
    }
    const wrong = this.tried ? invalidFields(this.draft) : [];
    return html`
      <form class="wf-settings" novalidate aria-labelledby="wf-settings-title" @submit=${event => this.save(event)}>
        <header>
          <h2 id="wf-settings-title" class="wf-logic__title">${this.labels.title}</h2>
          <p class="wf-logic__intro">${this.labels.intro}</p>
        </header>
        <fieldset class="wf-settings__group">
          <legend>${this.labels.mail}</legend>
          ${this.text('sender.name', this.labels.senderName, { autocomplete: 'organization' })}
          ${this.text('sender.email', this.labels.senderEmail, { type: 'email', help: this.labels.senderHelp })}
          ${this.text('receiver.email', this.labels.receiverEmail, { type: 'email', help: this.labels.receiverHelp })}
          ${this.text('receiver.subject', this.labels.receiverSubject)}
        </fieldset>
        <fieldset class="wf-settings__group">
          <legend>${this.labels.storage}</legend>
          ${this.page('storagePid', this.labels.storagePid, this.labels.storageHelp)}
          ${this.page('mailStoragePid', this.labels.mailStoragePid, this.labels.mailStorageHelp)}
          ${this.page('confirmationPage', this.labels.confirmationPage, this.labels.confirmationHelp)}
        </fieldset>
        <fieldset class="wf-settings__group">
          <legend>${this.labels.newForms}</legend>
          ${this.check('newForm.spamProtection', this.labels.spamProtection)}
          ${this.check('newForm.privacyCheckbox', this.labels.privacyCheckbox)}
          ${this.draft.newForm.privacyCheckbox ? this.page('newForm.privacyPage', this.labels.privacyPage) : nothing}
        </fieldset>
        ${this.readonly
          ? html`<p class="wf-prop__help" data-readonly>${this.labels.readonly}</p>`
          : html`
            <div class="wf-settings__actions">
              <button type="submit" class="btn btn-primary" ?disabled=${!this.changed || this.saving}>${this.labels.save}</button>
              <span class="wf-bar__saved" role="status">${wrong.length > 0 ? this.labels.invalid : (this.changed ? this.labels.unsaved : this.labels.saved)}</span>
            </div>`}
      </form>`;
  }
}

if (!customElements.get('webcon-forms-settings')) {
  customElements.define('webcon-forms-settings', WebconFormsSettings);
}
