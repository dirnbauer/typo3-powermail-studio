/**
 * <powermail-studio-mail-defaults>: where mail goes for every form that does
 * not set its own: the site's sender and receiver (site settings
 * `powermailStudio.sender.*`, `powermailStudio.receiver.*`).
 *
 * One quiet band; a TYPO3 warning callout when sender or receiver address is
 * missing. With `editable` (administrators) it turns into a form in place:
 * sender name, sender address, receiver address, subject, Save and Cancel.
 * Addresses are checked while typing with the server's own check. The element
 * asks for a save with a `mail-defaults-save` event whose detail carries the
 * settings to send and `reply(result)`, which the host calls with `{ ok: true }`
 * or `{ ok: false, fields: { 'sender.email': '…' }, message }`.
 *
 * Used on the overview and on the editor's Delivery tab. Light DOM, so the
 * backend's callout, form and button styles apply.
 */

import { html, LitElement, nothing } from 'lit';
import { isAddress } from './settings.js';
import { icu, localize } from './i18n.js';
import { mailDefaults, missingDefaults } from './overview-state.js';

export const LABELS = {
  title: 'Mail defaults',
  from: 'From',
  to: 'To',
  subject: 'Subject',
  notSet: 'Not set',
  edit: 'Edit',
  editLabel: 'Edit mail defaults',
  set: 'Set mail defaults',
  save: 'Save',
  cancel: 'Cancel',
  saved: 'Saved',
  senderName: 'Sender name',
  senderEmail: 'Sender address',
  receiverEmail: 'Receiver address',
  receiverSubject: 'Subject',
  invalidAddress: 'Enter an address like name@example.org.',
  missingSender: 'No sender address is set. Forms cannot send mail to visitors until an administrator sets one.',
  missingReceiver: 'No receiver address is set. Forms whose content element names no receiver cannot deliver what visitors send until an administrator sets one.',
  askAdmin: 'Ask an administrator.',
  // For administrators, who have the button next to it: what is wrong, and what to do.
  missingSenderAdmin: 'No sender address is set. Forms cannot send mail to visitors.',
  missingReceiverAdmin: 'No receiver address is set. Forms whose content element names no receiver cannot deliver what visitors send.',
  setIt: icu('{count, plural, one {Set it here.} other {Set them here.}}', 'count'),
  scope: 'For every form that does not set its own.',
};

const FIELDS = [
  { key: 'senderName', path: 'sender.name', type: 'text', autocomplete: 'organization' },
  { key: 'senderEmail', path: 'sender.email', type: 'email', autocomplete: 'off', address: true },
  { key: 'receiverEmail', path: 'receiver.email', type: 'email', autocomplete: 'off', address: true },
  { key: 'receiverSubject', path: 'receiver.subject', type: 'text', autocomplete: 'off' },
];

let instances = 0;

export class PowermailStudioMailDefaults extends LitElement {
  static properties = {
    defaults: { attribute: false },
    labels: { attribute: false },
    editable: { type: Boolean },
    editing: { state: true },
    draft: { state: true },
    touched: { state: true },
    tried: { state: true },
    saving: { state: true },
    serverFields: { state: true },
    announcement: { state: true },
  };

  constructor() {
    super();
    this.defaults = null;
    this.labels = localize(LABELS, 'defaults');
    this.editable = false;
    this.editing = false;
    this.draft = null;
    this.touched = new Set();
    this.tried = false;
    this.saving = false;
    this.serverFields = {};
    this.announcement = '';
    this.focusAfterUpdate = null;
    this.uid = `ps-defaults-${(instances += 1)}`;
  }

  createRenderRoot() {
    return this;
  }

  updated() {
    if (this.focusAfterUpdate !== null) {
      this.querySelector(this.focusAfterUpdate)?.focus();
      this.focusAfterUpdate = null;
    }
  }

  get values() {
    return mailDefaults(this.defaults);
  }

  /** What is wrong with the draft, by field key: the interface's own check, then what the server said. */
  problems() {
    const wrong = {};
    FIELDS.filter(field => field.address).forEach(field => {
      if (!isAddress(this.draft[field.key])) {
        wrong[field.key] = this.labels.invalidAddress;
      }
    });
    FIELDS.forEach(field => {
      const said = this.serverFields[field.path];
      if (said !== undefined && wrong[field.key] === undefined) {
        wrong[field.key] = said;
      }
    });
    return wrong;
  }

  open() {
    this.draft = { ...this.values };
    this.touched = new Set();
    this.tried = false;
    this.serverFields = {};
    this.editing = true;
    this.announcement = '';
    this.focusAfterUpdate = `#${this.uid}-senderName`;
  }

  close() {
    this.editing = false;
    this.focusAfterUpdate = '[data-defaults-edit]';
  }

  input(field, value) {
    this.draft = { ...this.draft, [field.key]: value };
    if (this.serverFields[field.path] !== undefined) {
      const { [field.path]: _, ...rest } = this.serverFields;
      this.serverFields = rest;
    }
  }

  submit(event) {
    event.preventDefault();
    this.tried = true;
    const wrong = this.problems();
    if (Object.keys(wrong).length > 0) {
      this.focusAfterUpdate = '[aria-invalid="true"]';
      this.requestUpdate();
      return;
    }
    const draft = Object.fromEntries(Object.entries(this.draft).map(([key, value]) => [key, String(value).trim()]));
    const settings = {
      sender: { name: draft.senderName, email: draft.senderEmail },
      receiver: { email: draft.receiverEmail, subject: draft.receiverSubject },
    };
    this.saving = true;
    const reply = result => {
      this.saving = false;
      if (result?.ok) {
        this.editing = false;
        this.announcement = this.labels.saved;
        this.focusAfterUpdate = '[data-defaults-edit]';
      } else {
        this.serverFields = result?.fields ?? {};
        this.focusAfterUpdate = '[aria-invalid="true"]';
      }
    };
    this.dispatchEvent(new CustomEvent('mail-defaults-save', { detail: { settings, reply }, bubbles: true, composed: true }));
  }

  renderValue(value) {
    return value === '' ? html`<span class="text-variant">${this.labels.notSet}</span>` : value;
  }

  renderValues() {
    const { senderName, senderEmail, receiverEmail, receiverSubject } = this.values;
    const from = senderEmail === '' ? '' : senderName === '' ? senderEmail : `${senderName} <${senderEmail}>`;
    return html`
      <dl class="ps-defaults__values">
        <div class="ps-defaults__value"><dt>${this.labels.from}</dt><dd data-defaults-from>${this.renderValue(from)}</dd></div>
        <div class="ps-defaults__value"><dt>${this.labels.to}</dt><dd data-defaults-to>${this.renderValue(receiverEmail)}</dd></div>
        <div class="ps-defaults__value"><dt>${this.labels.subject}</dt><dd data-defaults-subject>${this.renderValue(receiverSubject)}</dd></div>
      </dl>`;
  }

  renderEditButton(missing) {
    if (!this.editable) {
      return nothing;
    }
    const label = missing ? this.labels.set : this.labels.edit;
    return html`
      <button type="button" class="btn btn-default btn-sm" data-defaults-edit aria-expanded="false"
        aria-label=${missing ? this.labels.set : this.labels.editLabel} title=${missing ? this.labels.set : this.labels.editLabel}
        @click=${() => this.open()}>
        <typo3-backend-icon identifier="actions-open" size="small"></typo3-backend-icon>
        ${label}
      </button>`;
  }

  renderForm() {
    const wrong = this.problems();
    const show = field => (this.tried || this.touched.has(field.key) || this.serverFields[field.path] !== undefined) && wrong[field.key] !== undefined;
    return html`
      <form class="ps-defaults__form" novalidate aria-labelledby="${this.uid}-title" data-defaults-form
        @submit=${event => this.submit(event)}
        @keydown=${event => { if (event.key === 'Escape') { event.stopPropagation(); this.close(); } }}>
        <div class="ps-defaults__fields">
          ${FIELDS.map(field => {
            const id = `${this.uid}-${field.key}`;
            const invalid = show(field);
            return html`
              <div class="ps-prop">
                <label class="ps-prop__label" for=${id}>${this.labels[field.key]}</label>
                <input class="form-control form-control-sm" id=${id} name=${field.path} type=${field.type} autocomplete=${field.autocomplete}
                  ?required=${field.address === true}
                  aria-invalid=${invalid ? 'true' : nothing} aria-describedby=${invalid ? `${id}-problem` : nothing}
                  .value=${this.draft[field.key]}
                  @input=${event => this.input(field, event.target.value)}
                  @blur=${() => { this.touched = new Set([...this.touched, field.key]); }}>
                ${invalid ? html`<span class="ps-prop__help ps-prop__help--error" id="${id}-problem">${wrong[field.key]}</span>` : nothing}
              </div>`;
          })}
        </div>
        <div class="ps-defaults__actions">
          <button type="submit" class="btn btn-primary btn-sm" ?disabled=${this.saving}>
            <typo3-backend-icon identifier="actions-save" size="small"></typo3-backend-icon> ${this.labels.save}
          </button>
          <button type="button" class="btn btn-default btn-sm" @click=${() => this.close()}>
            <typo3-backend-icon identifier="actions-close" size="small"></typo3-backend-icon> ${this.labels.cancel}
          </button>
        </div>
      </form>`;
  }

  render() {
    if (this.defaults === null) {
      return nothing;
    }
    const missing = missingDefaults(this.values);
    const status = html`<span class="ps-defaults__saved" role="status" aria-live="polite">${this.announcement}</span>`;
    if (missing.length > 0 && !this.editing) {
      return html`
        <section class="callout callout-warning ps-defaults ps-defaults--missing" aria-labelledby="${this.uid}-title" data-defaults="missing">
          <div class="callout-icon"><span class="icon-emphasized"><typo3-backend-icon identifier="actions-exclamation" size="small"></typo3-backend-icon></span></div>
          <div class="callout-content">
            <h2 class="callout-title" id="${this.uid}-title">${this.labels.title}</h2>
            <div class="callout-body">
              ${this.editable
                ? html`
                  ${missing.includes('sender') ? html`<p>${this.labels.missingSenderAdmin}</p>` : nothing}
                  ${missing.includes('receiver') ? html`<p>${this.labels.missingReceiverAdmin}</p>` : nothing}
                  <p data-defaults-hint>${this.labels.setIt(missing.length)}</p>`
                : html`
                  ${missing.includes('sender') ? html`<p>${this.labels.missingSender}</p>` : nothing}
                  ${missing.includes('receiver') ? html`<p>${this.labels.missingReceiver}</p>` : nothing}`}
              ${this.renderValues()}
              ${this.editable ? html`<p class="ps-defaults__actions">${this.renderEditButton(true)}</p>` : html`<p>${this.labels.askAdmin}</p>`}
            </div>
          </div>
          ${status}
        </section>`;
    }
    return html`
      <section class="ps-defaults" aria-labelledby="${this.uid}-title" data-defaults=${this.editing ? 'editing' : 'set'}>
        <h2 class="ps-defaults__title" id="${this.uid}-title">${this.labels.title}</h2>
        ${this.editing ? this.renderForm() : html`${this.renderValues()}${this.renderEditButton(false)}`}
        ${status}
      </section>`;
  }
}

if (!customElements.get('powermail-studio-mail-defaults')) {
  customElements.define('powermail-studio-mail-defaults', PowermailStudioMailDefaults);
}
