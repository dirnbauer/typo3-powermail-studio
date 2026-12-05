/**
 * <powermail-studio-settings>: what every form of a site starts from.
 *
 * Sender, receiver and the folders are site settings (`powermailStudio.*`, the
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
import { icu, localize } from './i18n.js';

export const LABELS = {
  title: 'Settings',
  heading: icu('Settings of {site}', 'site'),
  intro: 'What every form of this site starts from. The content element that shows a form can still set its own sender and receiver.',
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
  mailStorageHelp: 'Empty: the page of the site that shows the form.',
  confirmationPage: 'Page of the site shown after sending',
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

/** The address check, the same as the server's (SettingsValidator::EMAIL_PATTERN). */
export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

export function isAddress(value) {
  return EMAIL.test(String(value ?? '').trim());
}

/** Field names that cannot be saved as they are. */
export function invalidFields(settings) {
  const value = complete(settings);
  const wrong = [];
  if (!isAddress(value.sender.email)) wrong.push('sender.email');
  if (!isAddress(value.receiver.email)) wrong.push('receiver.email');
  if (!(Number(value.storagePid) > 0)) wrong.push('storagePid');
  ['mailStoragePid', 'confirmationPage'].forEach(key => { if (Number(value[key]) < 0 || !Number.isInteger(Number(value[key]))) wrong.push(key); });
  if (value.newForm.privacyCheckbox && !(Number(value.newForm.privacyPage) > 0)) wrong.push('newForm.privacyPage');
  return wrong;
}

export class PowermailStudioSettings extends LitElement {
  static properties = {
    settings: { attribute: false },
    labels: { attribute: false },
    saving: { type: Boolean },
    readonly: { type: Boolean },
    external: { type: Boolean },
    siteTitle: { type: String, attribute: 'site-title' },
    draft: { state: true },
    tried: { state: true },
  };

  constructor() {
    super();
    this.settings = null;
    this.labels = localize(LABELS, 'settings');
    this.saving = false;
    this.readonly = false;
    this.external = false; // true: Save is the DocHeader's (the module), not the element's own
    this.siteTitle = '';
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

  updated() {
    const state = { canSave: !this.readonly && this.changed && !this.saving };
    const key = JSON.stringify(state);
    if (key !== this.lastState) {
      this.lastState = key;
      this.dispatchEvent(new CustomEvent('settings-state', { detail: state, bubbles: true }));
    }
  }

  /** Save from the DocHeader's button: the same checks as the form's own button. */
  requestSave() {
    this.save(new Event('submit', { cancelable: true }));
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
    const id = `ps-setting-${path.replace('.', '-')}`;
    return html`
      <div class="ps-prop">
        <label class="ps-prop__label" for=${id}>${label}</label>
        <input class="form-control" id=${id} type=${type} autocomplete=${autocomplete} ?disabled=${this.readonly}
          aria-invalid=${invalid ? 'true' : nothing} aria-describedby=${help === '' ? nothing : `${id}-help`}
          .value=${this.value(path)} @change=${event => this.set(path, event.target.value.trim())}>
        ${help === '' ? nothing : html`<span class="ps-prop__help" id="${id}-help">${help}</span>`}
      </div>`;
  }

  page(path, label, help = '') {
    const invalid = this.tried && invalidFields(this.draft).includes(path);
    const id = `ps-setting-${path.replace('.', '-')}`;
    const uid = Number(this.value(path)) || 0;
    const title = this.draft.titles[String(uid)];
    const known = Object.keys(this.settings?.titles ?? {}).length > 0;
    return html`
      <div class="ps-prop">
        <label class="ps-prop__label" for=${id}>${label}</label>
        <div class="ps-page">
          <input class="form-control ps-page__id" id=${id} type="number" min="0" step="1" inputmode="numeric" ?disabled=${this.readonly}
            aria-invalid=${invalid ? 'true' : nothing} aria-describedby="${id}-help"
            .value=${uid === 0 ? '' : String(uid)} placeholder=${this.labels.pageId}
            @change=${event => this.set(path, Number(event.target.value) || 0)}>
          ${uid > 0 && title !== undefined ? html`<span class="ps-page__title">${title}</span>` : nothing}
          ${uid > 0 && title === undefined && known ? html`<span class="ps-page__title ps-page__title--unknown">${this.labels.unknownPage}</span>` : nothing}
        </div>
        <span class="ps-prop__help" id="${id}-help">${help}</span>
      </div>`;
  }

  check(path, label) {
    return html`
      <label class="form-check ps-check">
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
      <form class="ps-settings" novalidate aria-labelledby="ps-settings-title" @submit=${event => this.save(event)}>
        <header>
          <h1 id="ps-settings-title">${this.siteTitle === '' ? this.labels.title : this.labels.heading(this.siteTitle)}</h1>
          <p class="ps-logic__intro">${this.labels.intro}</p>
        </header>
        <fieldset class="ps-settings__group">
          <legend>${this.labels.mail}</legend>
          ${this.text('sender.name', this.labels.senderName, { autocomplete: 'organization' })}
          ${this.text('sender.email', this.labels.senderEmail, { type: 'email', help: this.labels.senderHelp })}
          ${this.text('receiver.email', this.labels.receiverEmail, { type: 'email', help: this.labels.receiverHelp })}
          ${this.text('receiver.subject', this.labels.receiverSubject)}
        </fieldset>
        <fieldset class="ps-settings__group">
          <legend>${this.labels.storage}</legend>
          ${this.page('storagePid', this.labels.storagePid, this.labels.storageHelp)}
          ${this.page('mailStoragePid', this.labels.mailStoragePid, this.labels.mailStorageHelp)}
          ${this.page('confirmationPage', this.labels.confirmationPage, this.labels.confirmationHelp)}
        </fieldset>
        <fieldset class="ps-settings__group">
          <legend>${this.labels.newForms}</legend>
          ${this.check('newForm.spamProtection', this.labels.spamProtection)}
          ${this.check('newForm.privacyCheckbox', this.labels.privacyCheckbox)}
          ${this.draft.newForm.privacyCheckbox ? this.page('newForm.privacyPage', this.labels.privacyPage) : nothing}
        </fieldset>
        ${this.readonly
          ? html`<p class="ps-prop__help" data-readonly>${this.labels.readonly}</p>`
          : html`
            <div class="ps-settings__actions">
              ${this.external ? nothing : html`<button type="submit" class="btn btn-primary" ?disabled=${!this.changed || this.saving}><typo3-backend-icon identifier="actions-save" size="small"></typo3-backend-icon> ${this.labels.save}</button>`}
              <span class="ps-bar__saved" role="status">${wrong.length > 0 ? this.labels.invalid : (this.changed ? this.labels.unsaved : this.labels.saved)}</span>
            </div>`}
      </form>`;
  }
}

if (!customElements.get('powermail-studio-settings')) {
  customElements.define('powermail-studio-settings', PowermailStudioSettings);
}
