/**
 * <powermail-studio-overview>: the forms of a site.
 *
 * Top to bottom: the heading, the new-form panel (opened from the DocHeader's
 * "New form"), the site's mail defaults, one row of tools (search, filter,
 * how many forms are shown) and the table, built from TYPO3's own classes
 * (`table-fit`, `table table-striped table-hover`, `btn-group`, `callout`,
 * `badge`). Search, filter and sorting live in the address, so a reload and
 * the DocHeader's shortcut keep them (overview-state.js).
 *
 * The element shows what it is given in `data` (the answer of
 * `powermail_studio_list`) and asks for everything else with events: `open`,
 * `create`, `rename`, `duplicate`, `visibility`, `remove`, and
 * `mail-defaults-save` from the band. The host calls the API and hands the
 * new list back.
 *
 * Light DOM, so the backend's table, form and button styles apply.
 */

import { html, LitElement, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { pagesOf, placesOf } from './document.js';
import { DEFAULT_STATE, mailDefaults, offeredFilters, readState, sortBy, usualFolder, visibleForms, writeState } from './overview-state.js';
import './mail-defaults.js';

export const LABELS = {
  heading: site => `Forms of ${site}`,
  newForm: 'New form',
  search: 'Find a form',
  filter: 'Show',
  filters: { all: 'All', used: 'In use', unused: 'Not used', hidden: 'Hidden' },
  shown: (count, total) => (count === total ? (total === 1 ? '1 form' : `${total} forms`) : `${count} of ${total} forms`),
  type: 'Type',
  name: 'Name',
  pagesAndFields: 'Pages and fields',
  logic: 'Logic',
  usedOn: 'Used on',
  mails: 'Mails',
  changed: 'Changed',
  actions: 'Actions',
  form: 'Form',
  hiddenForm: 'Hidden form',
  size: (pages, fields) => `${pages === 1 ? '1 page' : `${pages} pages`} · ${fields === 1 ? '1 field' : `${fields} fields`}`,
  rules: count => (count === 1 ? '1 rule' : `${count} rules`),
  jev: 'Jev',
  isEditing: user => `${user} is editing`,
  notUsed: 'Not used',
  languages: count => `${count} languages`,
  pages: count => `${count} pages`,
  storedIn: title => `in ${title}`,
  openPage: title => `Open “${title}” in the page module`,
  sortBy: column => `Sort by ${column}`,
  edit: title => `Edit “${title}”`,
  rename: title => `Rename “${title}”`,
  duplicate: title => `Duplicate “${title}”`,
  copyOf: title => `${title} (copy)`,
  hide: title => `Hide “${title}”`,
  show: title => `Show “${title}”`,
  remove: title => `Delete “${title}”`,
  newName: title => `New name for “${title}”`,
  save: 'Save',
  cancel: 'Cancel',
  empty: 'This site has no forms yet.',
  noMatch: query => (query === '' ? 'No form matches this filter.' : `No form matches “${query}”.`),
  clear: 'Show all forms',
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

/** An icon of TYPO3's registry; the element is defined by the backend (the harness has none and shows nothing). */
const icon = (identifier, overlay = '') => html`<typo3-backend-icon identifier=${identifier} overlay=${overlay === '' ? nothing : overlay} size="small"></typo3-backend-icon>`;

export class PowermailStudioOverview extends LitElement {
  static properties = {
    data: { attribute: false },
    labels: { attribute: false },
    links: { attribute: false },
    locale: { type: String },
    state: { state: true },
    renaming: { state: true },
    creating: { state: true },
    removing: { state: true },
    template: { state: true },
  };

  constructor() {
    super();
    this.data = null;
    this.labels = LABELS;
    this.links = {};
    this.locale = 'en';
    this.state = readState(globalThis.location?.search ?? '');
    this.renaming = null; // uid of the form whose name is being edited
    this.creating = false;
    this.removing = null; // the form a delete is being confirmed for
    this.template = 'empty';
    this.focusAfterUpdate = null;
    this.returnFocus = null; // the element that opened the new-form panel (the DocHeader's button)
  }

  createRenderRoot() {
    return this;
  }

  updated() {
    if (this.focusAfterUpdate !== null) {
      const element = typeof this.focusAfterUpdate === 'string' ? this.querySelector(this.focusAfterUpdate) : this.focusAfterUpdate;
      element?.focus();
      element?.select?.();
      this.focusAfterUpdate = null;
    }
    // The confirmation is a native dialog: modal, focus trapped, Escape closes.
    const dialog = this.querySelector('dialog.ps-dialog');
    if (dialog !== null && !dialog.open) {
      dialog.showModal();
    }
  }

  ask(type, detail) {
    return this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true, cancelable: true }));
  }

  /** Change search, filter or sorting, and keep it in the address. */
  setState(next) {
    this.state = next;
    if (globalThis.location !== undefined && globalThis.history?.replaceState) {
      const href = writeState(globalThis.location.href, next);
      if (href !== globalThis.location.href) {
        globalThis.history.replaceState(globalThis.history.state, '', href);
      }
      this.dispatchEvent(new CustomEvent('state-change', { detail: { state: next, href }, bubbles: true }));
    }
  }

  /** The new-form panel; `opener` gets the focus back when it closes. */
  openCreate(opener = null) {
    if (!this.data?.permissions.create) {
      return;
    }
    this.returnFocus = opener;
    this.creating = true;
    this.focusAfterUpdate = '[data-create-name]';
  }

  closeCreate() {
    this.creating = false;
    this.focusAfterUpdate = this.returnFocus ?? '[data-new]';
    this.returnFocus = null;
  }

  date(timestamp, style = 'medium') {
    if (!(timestamp > 0)) {
      return '';
    }
    const options = style === 'full' ? { dateStyle: 'full', timeStyle: 'short' } : { dateStyle: 'medium' };
    return new Intl.DateTimeFormat(this.locale, options).format(new Date(timestamp * 1000));
  }

  editUrl(form) {
    return String(this.links?.edit ?? '').replace('__FORM__', String(form.uid));
  }

  pageUrl(uid) {
    return String(this.links?.page ?? '').replace('__PAGE__', String(uid));
  }

  startRename(form) {
    this.renaming = form.uid;
    this.focusAfterUpdate = `[data-form="${form.uid}"] [data-rename-input]`;
  }

  stopRename(form) {
    this.renaming = null;
    this.focusAfterUpdate = `[data-form="${form.uid}"] [data-rename]`;
  }

  finishRename(form, title) {
    this.stopRename(form);
    const next = String(title ?? '').trim();
    if (next !== '' && next !== form.title) {
      this.ask('rename', { form: form.uid, title: next });
    }
  }

  /** What stands after a place: how many pages share the title, how many languages show the form. */
  placeNote(place) {
    return [
      place.pages > 1 ? this.labels.pages(place.pages) : '',
      place.languages > 1 ? this.labels.languages(place.languages) : '',
    ].filter(part => part !== '').join(', ');
  }

  /** Rules and Jev as badges, on one line. */
  renderLogic(form) {
    if (form.rules === 0 && !form.jev) {
      return nothing;
    }
    return html`<span class="ps-badges">${form.rules > 0 ? html`<span class="badge badge-default">${this.labels.rules(form.rules)}</span>` : nothing}${form.jev ? html`<span class="badge badge-default">${this.labels.jev}</span>` : nothing}</span>`;
  }

  /** "Used on" as one muted line, for the narrow module where its column folds under the name. */
  usageLine(form) {
    if (form.usage.length === 0) {
      return this.labels.notUsed;
    }
    return `${this.labels.usedOn}: ${placesOf(form.usage).map(place => {
      const note = this.placeNote(place);
      return note === '' ? place.title : `${place.title} (${note})`;
    }).join(', ')}`;
  }

  renderName(form, folder) {
    if (this.renaming === form.uid) {
      return html`
        <form class="ps-rename" @submit=${event => { event.preventDefault(); this.finishRename(form, new FormData(event.target).get('title')); }}
          @keydown=${event => { if (event.key === 'Escape') { event.stopPropagation(); this.stopRename(form); } }}>
          <input class="form-control form-control-sm" name="title" data-rename-input aria-label=${this.labels.newName(form.title)} .value=${form.title} required>
          <button class="btn btn-sm btn-primary" type="submit">${this.labels.save}</button>
          <button class="btn btn-sm btn-default" type="button" @click=${() => this.stopRename(form)}>${this.labels.cancel}</button>
        </form>`;
    }
    const href = this.editUrl(form);
    const elsewhere = form.location && form.location.pid !== folder;
    return html`
      <a href=${href === '' ? '#' : href} data-open
        @click=${event => { if (!this.ask('open', { form: form.uid }) || href === '') { event.preventDefault(); } }}>${form.title}</a>
      <div class="ps-fold ps-fold--size text-variant">${this.labels.size(form.pages, form.fields)}${form.rules > 0 || form.jev ? html` · ${this.renderLogic(form)}` : nothing}</div>
      <div class="ps-fold ps-fold--usage text-variant">${this.usageLine(form)}</div>
      <div class="ps-fold ps-fold--changed text-variant">${this.labels.changed} <span title=${this.date(form.changed, 'full')}>${this.date(form.changed)}</span></div>
      ${form.lockedBy === null && !elsewhere ? nothing : html`
        <div class="ps-note text-variant">
          ${form.lockedBy === null ? nothing : html`<span class="ps-note__item" data-locked>${icon('status-user-backend')} ${this.labels.isEditing(form.lockedBy.user)}</span>`}
          ${elsewhere ? html`<span class="ps-note__item">${this.labels.storedIn(form.location.title)}</span>` : nothing}
        </div>`}`;
  }

  renderUsage(form) {
    if (form.usage.length === 0) {
      return html`<span class="text-variant">${this.labels.notUsed}</span>`;
    }
    return html`<ul class="ps-places">${placesOf(form.usage).map(place => {
      const href = place.pages === 1 ? this.pageUrl(place.page) : '';
      const note = this.placeNote(place);
      return html`<li>${href === '' ? place.title : html`<a href=${href} title=${this.labels.openPage(place.title)}>${place.title}</a>`}${note === '' ? nothing : html` <span class="text-variant">${note}</span>`}</li>`;
    })}</ul>`;
  }

  renderActions(form) {
    const may = this.data.permissions;
    const first = [
      may.edit ? html`<a class="btn btn-default btn-sm" href=${this.editUrl(form) || '#'} data-edit title=${this.labels.edit(form.title)} aria-label=${this.labels.edit(form.title)}
        @click=${event => { if (!this.ask('open', { form: form.uid }) || this.editUrl(form) === '') { event.preventDefault(); } }}>${icon('actions-open')}</a>` : nothing,
      may.edit ? html`<button type="button" class="btn btn-default btn-sm" data-rename title=${this.labels.rename(form.title)} aria-label=${this.labels.rename(form.title)}
        @click=${() => this.startRename(form)}>${icon('actions-rename')}</button>` : nothing,
      may.create ? html`<button type="button" class="btn btn-default btn-sm" data-duplicate title=${this.labels.duplicate(form.title)} aria-label=${this.labels.duplicate(form.title)}
        @click=${() => this.ask('duplicate', { form: form.uid, title: this.labels.copyOf(form.title) })}>${icon('actions-duplicate')}</button>` : nothing,
    ];
    const visibility = form.hidden ? this.labels.show(form.title) : this.labels.hide(form.title);
    const second = [
      may.edit ? html`<button type="button" class="btn btn-default btn-sm" data-visibility title=${visibility} aria-label=${visibility}
        @click=${() => this.ask('visibility', { form: form.uid, hidden: !form.hidden })}>${icon(form.hidden ? 'actions-toggle-off' : 'actions-toggle-on')}</button>` : nothing,
      may.delete ? html`<button type="button" class="btn btn-default btn-sm" data-remove title=${this.labels.remove(form.title)} aria-label=${this.labels.remove(form.title)}
        @click=${() => { this.removing = form; }}>${icon('actions-delete')}</button>` : nothing,
    ];
    const group = items => (items.every(item => item === nothing) ? nothing : html`<div class="btn-group" role="group">${items}</div>`);
    return html`<div class="ps-actions">${group(first)}${group(second)}</div>`;
  }

  renderRow(form, folder) {
    return html`
      <tr data-form=${form.uid} class=${form.hidden ? 'ps-row--hidden' : ''}>
        <td class="col-icon">
          <span title=${form.hidden ? this.labels.hiddenForm : this.labels.form}>${icon('content-form', form.hidden ? 'overlay-hidden' : '')}</span>
          <span class="visually-hidden">${form.hidden ? this.labels.hiddenForm : ''}</span>
        </td>
        <th scope="row" class="col-title-flexible ps-cell-name">${this.renderName(form, folder)}</th>
        <td class="ps-col-wide col-nowrap">${this.labels.size(form.pages, form.fields)}</td>
        <td class="ps-col-wide col-nowrap">${this.renderLogic(form)}</td>
        <td class="ps-col-usage ps-cell-usage">${this.renderUsage(form)}</td>
        <td class="ps-cell-number">${form.mails.count === 0
          ? html`<span class="text-variant">–</span>`
          : html`<span class="ps-mails"><span class="ps-mails__count">${form.mails.count}</span><span class="ps-mails__date text-variant">${this.date(form.mails.last)}</span></span>`}</td>
        <td class="ps-col-changed col-nowrap"><span title=${this.date(form.changed, 'full')}>${this.date(form.changed)}</span></td>
        <td class="col-control">${this.renderActions(form)}</td>
      </tr>`;
  }

  renderSortable(column, label) {
    const active = this.state.sort === column;
    const sort = active ? (this.state.dir === 'asc' ? 'ascending' : 'descending') : 'none';
    return html`
      <th scope="col" aria-sort=${sort} class=${{ mails: 'ps-cell-number', changed: 'ps-col-changed' }[column] ?? ''}>
        <button type="button" class="ps-sort" data-sort=${column} title=${this.labels.sortBy(label)}
          @click=${() => this.setState(sortBy(this.state, column))}>
          ${label}
          <span class=${active ? 'text-primary' : ''}>${icon(active ? `actions-sort-amount-${this.state.dir === 'asc' ? 'up' : 'down'}` : 'empty-empty')}</span>
        </button>
      </th>`;
  }

  renderTools(shown, total) {
    const filters = offeredFilters(this.data.forms);
    return html`
      <div class="ps-tools">
        <!-- TYPO3 draws its search icon (actions-search) inside a search field itself. -->
        <input class="form-control ps-tools__search" type="search" data-search aria-label=${this.labels.search} placeholder=${this.labels.search}
          .value=${this.state.q} @input=${event => this.setState({ ...this.state, q: event.target.value })}>
        <div class="btn-group" role="group" aria-label=${this.labels.filter}>
          ${filters.map(({ filter, count }) => html`
            <button type="button" class="btn btn-default ${this.state.filter === filter ? 'active' : ''}" data-filter=${filter}
              aria-pressed=${this.state.filter === filter ? 'true' : 'false'}
              @click=${() => this.setState({ ...this.state, filter })}>${this.labels.filters[filter]} <span class="badge">${count}</span></button>`)}
        </div>
        <p class="ps-tools__count text-variant" role="status" aria-live="polite">${this.labels.shown(shown, total)}</p>
      </div>`;
  }

  renderTable(forms) {
    const folder = usualFolder(this.data.forms);
    return html`
      <div class="table-fit">
        <table class="table table-striped table-hover ps-table">
          <thead>
            <tr>
              <th scope="col" class="col-icon"><span class="visually-hidden">${this.labels.type}</span></th>
              ${this.renderSortable('name', this.labels.name)}
              <th scope="col" class="ps-col-wide">${this.labels.pagesAndFields}</th>
              <th scope="col" class="ps-col-wide">${this.labels.logic}</th>
              <th scope="col" class="ps-col-usage">${this.labels.usedOn}</th>
              ${this.renderSortable('mails', this.labels.mails)}
              ${this.renderSortable('changed', this.labels.changed)}
              <th scope="col" class="col-control"><span class="visually-hidden">${this.labels.actions}</span></th>
            </tr>
          </thead>
          <tbody>${repeat(forms, form => form.uid, form => this.renderRow(form, folder))}</tbody>
        </table>
      </div>`;
  }

  renderCallout(severity, identifier, text, action = nothing) {
    return html`
      <div class="callout callout-${severity}">
        <div class="callout-icon"><span class="icon-emphasized">${icon(identifier)}</span></div>
        <div class="callout-content"><div class="callout-body"><p>${text}</p>${action}</div></div>
      </div>`;
  }

  renderCreate() {
    return html`
      <form class="ps-create" data-create aria-labelledby="ps-create-title"
        @submit=${event => {
          event.preventDefault();
          const title = String(new FormData(event.target).get('title')).trim();
          if (title !== '') {
            this.creating = false;
            this.ask('create', { site: this.data.site.identifier, title, template: this.template });
          }
        }}
        @keydown=${event => { if (event.key === 'Escape') { event.stopPropagation(); this.closeCreate(); } }}>
        <h2 class="ps-create__title" id="ps-create-title">${this.labels.createTitle}</h2>
        <div class="ps-prop">
          <label class="ps-prop__label" for="ps-create-name">${this.labels.createName}</label>
          <input class="form-control" id="ps-create-name" name="title" data-create-name required>
        </div>
        <fieldset class="ps-templates">
          <legend class="ps-prop__label">${this.labels.createStart}</legend>
          ${this.data.templates.map(template => html`
            <label class="ps-template" ?data-chosen=${this.template === template.key}>
              <input class="visually-hidden" type="radio" name="template" value=${template.key} .checked=${this.template === template.key}
                @change=${() => { this.template = template.key; }}>
              <span class="ps-template__title">${template.title}</span>
              <span class="ps-template__text">${template.description}</span>
              <span class="ps-template__size">${this.labels.templateSize(template.pages, template.fields)}</span>
            </label>`)}
        </fieldset>
        <div class="ps-create__actions">
          <button class="btn btn-primary" type="submit">${icon('actions-plus')} ${this.labels.create}</button>
          <button class="btn btn-default" type="button" @click=${() => this.closeCreate()}>${this.labels.cancel}</button>
        </div>
      </form>`;
  }

  /** Deleting names what depends on the form; the safe answer has the focus. */
  renderRemove() {
    const form = this.removing;
    if (form === null) {
      return nothing;
    }
    const close = () => { this.removing = null; this.focusAfterUpdate = `[data-form="${form.uid}"] [data-remove]`; };
    return html`
      <dialog class="ps-dialog" aria-labelledby="ps-remove-title" @close=${close} @cancel=${close}>
        <h2 id="ps-remove-title" class="ps-dialog__title">${this.labels.removeTitle(form.title)}</h2>
        ${form.usage.length === 0
          ? html`<p>${this.labels.removeUnused}</p>`
          : html`<p>${this.labels.removeUsed(pagesOf(form.usage).length)}</p><ul>${placesOf(form.usage).map(place => html`<li>${place.title}${this.placeNote(place) === '' ? nothing : ` (${this.placeNote(place)})`}</li>`)}</ul>`}
        ${form.mails.count === 0 ? nothing : html`<p>${this.labels.removeMails(form.mails.count)}</p>`}
        <div class="ps-dialog__actions">
          <button type="button" class="btn btn-default" autofocus @click=${close}>${this.labels.cancel}</button>
          <button type="button" class="btn btn-danger" data-remove-confirm
            @click=${() => { this.removing = null; this.focusAfterUpdate = '[data-search]'; this.ask('remove', { form: form.uid, confirmUsage: form.usage.length > 0 }); }}>${icon('actions-delete')} ${this.labels.removeConfirm}</button>
        </div>
      </dialog>`;
  }

  renderBody() {
    const total = this.data.forms.length;
    if (total === 0) {
      return this.renderCallout('info', 'actions-info', this.labels.empty, this.data.permissions.create ? html`
        <p><button type="button" class="btn btn-default" data-new @click=${event => this.openCreate(event.currentTarget)}>${icon('actions-plus')} ${this.labels.newForm}</button></p>` : nothing);
    }
    const forms = visibleForms(this.data.forms, this.state, this.locale);
    return html`
      ${this.renderTools(forms.length, total)}
      ${forms.length === 0
        ? this.renderCallout('info', 'actions-info', this.labels.noMatch(this.state.q.trim()), html`
          <p><button type="button" class="btn btn-default" data-clear
            @click=${() => { this.setState({ ...this.state, q: '', filter: DEFAULT_STATE.filter }); this.focusAfterUpdate = '[data-search]'; }}>${this.labels.clear}</button></p>`)
        : this.renderTable(forms)}`;
  }

  render() {
    if (this.data === null) {
      return nothing;
    }
    return html`
      <div class="ps-overview">
        <h1>${this.labels.heading(this.data.site.title)}</h1>
        ${this.creating ? this.renderCreate() : nothing}
        <powermail-studio-mail-defaults .defaults=${mailDefaults(this.data.settings)} ?editable=${this.data.permissions.settings === true}></powermail-studio-mail-defaults>
        ${this.renderBody()}
        ${this.renderRemove()}
      </div>`;
  }
}

if (!customElements.get('powermail-studio-overview')) {
  customElements.define('powermail-studio-overview', PowermailStudioOverview);
}
