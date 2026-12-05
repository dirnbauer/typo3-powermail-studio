/**
 * <webcon-forms-overview>: the forms of a site.
 *
 * A table, because editors compare forms: which are in use, which receive
 * mail, which have rules. The element shows what it is given in `data`
 * (the answer of `webcon_forms_list`) and asks for everything else with
 * events: `open`, `create`, `rename`, `duplicate`, `visibility`, `remove`.
 * Each event's detail names the form; the host calls the API and hands the
 * new list back.
 *
 * Light DOM, so the backend's table, form and button styles apply.
 */

import { html, LitElement, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { pagesOf, placesOf } from './document.js';

export const LABELS = {
  title: 'Forms',
  newForm: 'New form',
  search: 'Find a form',
  name: 'Name',
  content: 'Content',
  usedOn: 'Used on',
  mails: 'Mails',
  changed: 'Changed',
  actions: 'Actions',
  pagesAndFields: (pages, fields) => `${pages === 1 ? '1 page' : `${pages} pages`}, ${fields === 1 ? '1 field' : `${fields} fields`}`,
  rules: count => (count === 1 ? '1 rule' : `${count} rules`),
  jev: 'Jev',
  hidden: 'Hidden',
  lockedBy: user => `Being edited by ${user}`,
  notUsed: 'Not used',
  languages: count => `${count} languages`,
  pages: count => `${count} pages`,
  storedIn: title => `in ${title}`,
  noMails: 'None',
  edit: 'Edit',
  rename: 'Rename',
  duplicate: 'Duplicate',
  copyOf: title => `${title} (copy)`,
  hide: 'Hide',
  show: 'Show',
  remove: 'Delete',
  save: 'Save',
  cancel: 'Cancel',
  empty: 'This site has no forms yet.',
  noMatch: 'No form matches.',
  createTitle: 'New form',
  createName: 'Name',
  createStart: 'Start from',
  create: 'Create form',
  templateSize: (pages, fields) => `${pages === 1 ? '1 page' : `${pages} pages`}, ${fields === 1 ? '1 field' : `${fields} fields`}`,
  removeTitle: title => `Delete “${title}”?`,
  removeUnused: 'No page uses this form.',
  removeUsed: count => (count === 1 ? 'One page shows this form. It will show nothing in its place:' : `${count} pages show this form. They will show nothing in its place:`),
  removeMails: count => (count === 1 ? 'The 1 mail it received stays.' : `The ${count} mails it received stay.`),
  removeConfirm: 'Delete form',
};

export class WebconFormsOverview extends LitElement {
  static properties = {
    data: { attribute: false },
    labels: { attribute: false },
    locale: { type: String },
    query: { state: true },
    renaming: { state: true },
    creating: { state: true },
    removing: { state: true },
    template: { state: true },
  };

  constructor() {
    super();
    this.data = null;
    this.labels = LABELS;
    this.locale = 'en';
    this.query = '';
    this.renaming = null; // uid of the form whose name is being edited
    this.creating = false;
    this.removing = null; // the form a delete is being confirmed for
    this.template = 'empty';
    this.focusAfterUpdate = null;
  }

  createRenderRoot() {
    return this;
  }

  updated() {
    if (this.focusAfterUpdate !== null) {
      const element = this.querySelector(this.focusAfterUpdate);
      element?.focus();
      element?.select?.();
      this.focusAfterUpdate = null;
    }
    // The confirmation is a native dialog: modal, focus trapped, Escape closes.
    const dialog = this.querySelector('dialog.wf-dialog');
    if (dialog !== null && !dialog.open) {
      dialog.showModal();
    }
  }

  ask(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  date(timestamp) {
    return timestamp > 0 ? new Intl.DateTimeFormat(this.locale, { dateStyle: 'medium' }).format(new Date(timestamp * 1000)) : '';
  }

  startRename(form) {
    this.renaming = form.uid;
    this.focusAfterUpdate = `[data-form="${form.uid}"] [data-rename-input]`;
  }

  finishRename(form, title) {
    this.renaming = null;
    this.focusAfterUpdate = `[data-form="${form.uid}"] [data-open]`;
    const next = title.trim();
    if (next !== '' && next !== form.title) {
      this.ask('rename', { form: form.uid, title: next });
    }
  }

  renderName(form) {
    if (this.renaming === form.uid) {
      return html`
        <form class="wf-rename" @submit=${event => { event.preventDefault(); this.finishRename(form, new FormData(event.target).get('title')); }}
          @keydown=${event => { if (event.key === 'Escape') { this.renaming = null; this.focusAfterUpdate = `[data-form="${form.uid}"] [data-rename]`; } }}>
          <input class="form-control form-control-sm" name="title" data-rename-input aria-label=${this.labels.name} .value=${form.title} required>
          <button class="btn btn-sm btn-primary" type="submit">${this.labels.save}</button>
          <button class="btn btn-sm btn-default" type="button" @click=${() => { this.renaming = null; this.focusAfterUpdate = `[data-form="${form.uid}"] [data-rename]`; }}>${this.labels.cancel}</button>
        </form>`;
    }
    return html`
      <button type="button" class="wf-link" data-open @click=${() => this.ask('open', { form: form.uid })}>${form.title}</button>
      ${form.hidden ? html`<span class="badge badge-default">${this.labels.hidden}</span>` : nothing}
      ${form.location && form.location.pid !== this.data.settings?.storagePid ? html`<span class="wf-muted wf-cell-name__location">${this.labels.storedIn(form.location.title)}</span>` : nothing}
      ${form.lockedBy === null ? nothing : html`<span class="badge badge-warning">${this.labels.lockedBy(form.lockedBy.user)}</span>`}`;
  }

  renderRow(form) {
    const may = this.data.permissions;
    return html`
      <tr data-form=${form.uid} class=${form.hidden ? 'wf-row--hidden' : ''}>
        <th scope="row" class="wf-cell-name">${this.renderName(form)}</th>
        <td>
          ${this.labels.pagesAndFields(form.pages, form.fields)}
          ${form.rules > 0 ? html`<span class="badge badge-info">${this.labels.rules(form.rules)}</span>` : nothing}
          ${form.jev ? html`<span class="wf-word wf-word--jev">${this.labels.jev}</span>` : nothing}
        </td>
        <td>${form.usage.length === 0
          ? html`<span class="wf-muted">${this.labels.notUsed}</span>`
          : placesOf(form.usage).map((place, index) => html`${index > 0 ? ', ' : ''}${place.title}${this.placeNote(place) === '' ? nothing : html` <span class="wf-muted">(${this.placeNote(place)})</span>`}`)}</td>
        <td class="wf-cell-number">${form.mails.count === 0
          ? html`<span class="wf-muted">${this.labels.noMails}</span>`
          : html`${form.mails.count} <span class="wf-muted">· ${this.date(form.mails.last)}</span>`}</td>
        <td class="wf-cell-date">${this.date(form.changed)}</td>
        <td class="wf-cell-actions">
          <div class="btn-group">
            ${may.edit ? html`
              <button type="button" class="btn btn-sm btn-default" @click=${() => this.ask('open', { form: form.uid })}>${this.labels.edit}</button>
              <button type="button" class="btn btn-sm btn-default" data-rename @click=${() => this.startRename(form)}>${this.labels.rename}</button>
              <button type="button" class="btn btn-sm btn-default" @click=${() => this.ask('visibility', { form: form.uid, hidden: !form.hidden })}>${form.hidden ? this.labels.show : this.labels.hide}</button>` : nothing}
            ${may.create ? html`<button type="button" class="btn btn-sm btn-default" @click=${() => this.ask('duplicate', { form: form.uid, title: this.labels.copyOf(form.title) })}>${this.labels.duplicate}</button>` : nothing}
            ${may.delete ? html`<button type="button" class="btn btn-sm btn-default" data-remove @click=${() => { this.removing = form; }}>${this.labels.remove}</button>` : nothing}
          </div>
        </td>
      </tr>`;
  }

  renderCreate() {
    return html`
      <form class="wf-create" data-create
        @submit=${event => {
          event.preventDefault();
          const title = String(new FormData(event.target).get('title')).trim();
          if (title !== '') {
            this.creating = false;
            this.ask('create', { site: this.data.site.identifier, title, template: this.template });
          }
        }}
        @keydown=${event => { if (event.key === 'Escape') { this.creating = false; this.focusAfterUpdate = '[data-new]'; } }}>
        <h3 class="wf-create__title">${this.labels.createTitle}</h3>
        <label class="wf-prop">
          <span class="wf-prop__label">${this.labels.createName}</span>
          <input class="form-control" name="title" data-create-name required>
        </label>
        <fieldset class="wf-templates">
          <legend class="wf-prop__label">${this.labels.createStart}</legend>
          ${this.data.templates.map(template => html`
            <label class="wf-template" ?data-chosen=${this.template === template.key}>
              <input class="visually-hidden" type="radio" name="template" value=${template.key} .checked=${this.template === template.key}
                @change=${() => { this.template = template.key; }}>
              <span class="wf-template__title">${template.title}</span>
              <span class="wf-template__text">${template.description}</span>
              <span class="wf-template__size">${this.labels.templateSize(template.pages, template.fields)}</span>
            </label>`)}
        </fieldset>
        <div class="wf-create__actions">
          <button class="btn btn-primary" type="submit">${this.labels.create}</button>
          <button class="btn btn-default" type="button" @click=${() => { this.creating = false; this.focusAfterUpdate = '[data-new]'; }}>${this.labels.cancel}</button>
        </div>
      </form>`;
  }

  /** Deleting names what depends on the form; the safe answer has the focus. */
  /** What stands in brackets after a place: how many pages share the title, how many languages show the form. */
  placeNote(place) {
    return [
      place.pages > 1 ? this.labels.pages(place.pages) : '',
      place.languages > 1 ? this.labels.languages(place.languages) : '',
    ].filter(part => part !== '').join(', ');
  }

  renderRemove() {
    const form = this.removing;
    if (form === null) {
      return nothing;
    }
    const close = () => { this.removing = null; this.focusAfterUpdate = `[data-form="${form.uid}"] [data-remove]`; };
    return html`
      <dialog class="wf-dialog" aria-labelledby="wf-remove-title" @close=${close} @cancel=${close}>
        <h3 id="wf-remove-title" class="wf-dialog__title">${this.labels.removeTitle(form.title)}</h3>
        ${form.usage.length === 0
          ? html`<p>${this.labels.removeUnused}</p>`
          : html`<p>${this.labels.removeUsed(pagesOf(form.usage).length)}</p><ul>${placesOf(form.usage).map(place => html`<li>${place.title}${this.placeNote(place) === '' ? nothing : ` (${this.placeNote(place)})`}</li>`)}</ul>`}
        ${form.mails.count === 0 ? nothing : html`<p>${this.labels.removeMails(form.mails.count)}</p>`}
        <div class="wf-dialog__actions">
          <button type="button" class="btn btn-default" autofocus @click=${close}>${this.labels.cancel}</button>
          <button type="button" class="btn btn-danger" data-remove-confirm
            @click=${() => { this.removing = null; this.focusAfterUpdate = '[data-new]'; this.ask('remove', { form: form.uid, confirmUsage: form.usage.length > 0 }); }}>${this.labels.removeConfirm}</button>
        </div>
      </dialog>`;
  }

  render() {
    if (this.data === null) {
      return nothing;
    }
    const needle = this.query.trim().toLowerCase();
    const forms = this.data.forms.filter(form => needle === '' || form.title.toLowerCase().includes(needle));
    return html`
      <section class="wf-overview" aria-labelledby="wf-overview-title">
        <header class="wf-logic__head">
          <h2 id="wf-overview-title" class="wf-logic__title">${this.labels.title}</h2>
          <div class="wf-overview__tools">
            ${this.data.forms.length > 6 ? html`
              <input class="form-control wf-overview__search" type="search" aria-label=${this.labels.search} placeholder=${this.labels.search}
                .value=${this.query} @input=${event => { this.query = event.target.value; }}>` : nothing}
            ${this.data.permissions.create ? html`
              <button type="button" class="btn btn-primary" data-new aria-expanded=${this.creating ? 'true' : 'false'}
                @click=${() => { this.creating = !this.creating; this.focusAfterUpdate = this.creating ? '[data-create-name]' : null; }}>${this.labels.newForm}</button>` : nothing}
          </div>
        </header>
        ${this.creating ? this.renderCreate() : nothing}
        ${this.data.forms.length === 0 ? html`<p class="wf-empty">${this.labels.empty}</p>` : html`
          <div class="table-fit">
            <table class="table table-striped table-hover wf-table">
              <thead>
                <tr>
                  <th scope="col">${this.labels.name}</th>
                  <th scope="col">${this.labels.content}</th>
                  <th scope="col">${this.labels.usedOn}</th>
                  <th scope="col">${this.labels.mails}</th>
                  <th scope="col">${this.labels.changed}</th>
                  <th scope="col"><span class="visually-hidden">${this.labels.actions}</span></th>
                </tr>
              </thead>
              <tbody>${repeat(forms, form => form.uid, form => this.renderRow(form))}</tbody>
            </table>
          </div>
          ${forms.length === 0 ? html`<p class="wf-empty">${this.labels.noMatch}</p>` : nothing}`}
        ${this.renderRemove()}
      </section>`;
  }
}

if (!customElements.get('webcon-forms-overview')) {
  customElements.define('webcon-forms-overview', WebconFormsOverview);
}
