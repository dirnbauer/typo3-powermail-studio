/**
 * <webcon-forms-editor>: one form, three ways to look at it.
 *
 *   Build     outline (pages and fields, reordered by pointer or keyboard),
 *             the form as a sketch, and the inspector for what is selected
 *   Logic     the rules as sentences (<webcon-forms-logic>)
 *   Delivery  who receives the mail, who it comes from
 *
 * `document` is the form as the server has it, and only ever set from
 * outside. The element works on a copy of its own, the draft, with a history
 * for undo; every change goes through the pure functions of document.js and
 * rules.js. It never talks to the server itself: it asks for a save with a
 * `save` event and is given the saved document back through `document`.
 * A host may hand the same document in again as often as it likes (Lit does,
 * on every render of the host); the draft only starts over for a new one.
 *
 * Light DOM, so the backend's form, button and callout styles apply.
 */

import { html, LitElement, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import * as doc from './document.js';
import * as rules from './rules.js';
import './logic.js';

export const LABELS = {
  tabs: { build: 'Build', logic: 'Logic', delivery: 'Delivery' },
  undo: 'Undo',
  redo: 'Redo',
  save: 'Save',
  saved: 'Saved',
  unsaved: 'Unsaved changes',
  problems: count => (count === 1 ? '1 problem' : `${count} problems`),
  outline: 'Pages and fields',
  addPage: 'Add page',
  addField: 'Add field',
  newPage: 'New page',
  move: name => `Move ${name}`,
  moving: 'Moving. Use the arrow keys, Space to drop, Escape to cancel.',
  moved: (name, position, total, page) => `${name}, position ${position} of ${total} on ${page}`,
  dropped: name => `${name} dropped`,
  cancelled: name => `Move of ${name} cancelled`,
  sketch: 'Sketch of the form. Select a field to change it.',
  widgetCaptcha: 'Spam protection appears here',
  widgetFile: 'Choose file',
  views: 'How the form is shown',
  viewSketch: 'Sketch',
  viewPreview: 'Preview',
  previewTitle: 'The form as visitors see it',
  previewSaved: 'The preview shows the saved form. Save to see your changes.',
  previewOpen: 'Open in a new tab',
  previewNone: 'The preview is available once the form is saved.',
  page: (number, total) => `Page ${number} of ${total}`,
  required: 'required',
  hasRule: 'shown or hidden by a rule',
  form: 'Form',
  field: 'Field',
  pageSingular: 'Page',
  name: 'Name',
  label: 'Label',
  type: 'Type',
  isRequired: 'Visitors must fill this in',
  validation: 'Must be',
  anything: 'anything',
  placeholder: 'Placeholder',
  prefill: 'Prefilled with',
  description: 'Help text',
  options: 'Options',
  optionLabel: 'Shown as',
  optionValue: 'Saved as',
  optionSelected: 'Chosen at the start',
  addOption: 'Add option',
  removeOption: 'Remove option',
  newOption: 'New option',
  multiple: 'Several can be chosen',
  text: 'Text',
  senderEmail: 'This is the visitor’s email address',
  senderName: 'This is the visitor’s name',
  visibility: 'Visibility',
  alwaysShown: 'Always shown.',
  addVisibilityRule: 'Show only when …',
  advanced: 'Advanced',
  marker: 'Variable name',
  markerHelp: 'Mails and exports know the field by this name. Changing it later changes it there too.',
  css: 'CSS class',
  note: 'Note for editors',
  remove: 'Remove',
  removeFieldWarning: count => (count === 1 ? '1 rule mentions this field and will need a new answer to read.' : `${count} rules mention this field and will need a new answer to read.`),
  usedOn: 'Used on',
  notUsed: 'No page uses this form yet.',
  pageCount: count => `${count} pages`,
  mails: count => (count === 1 ? '1 mail received' : `${count} mails received`),
  nothingSelected: 'Select a field or a page to change it.',
  deliveryIntro: 'Sender and receiver come from the site settings unless a page sets its own.',
  sender: 'Sender',
  receiver: 'Receiver',
  notSet: 'Not set',
  deliveryUnset: 'The site has no sender or receiver of its own yet. Until it has, mails use what each page that shows this form sets.',
  openSettings: 'Open the settings',
  routing: 'Let Jev choose the receiver',
  routingOff: 'Off: the form’s own receiver gets every mail',
  routingDecision: 'Decision',
  routingQuestion: 'Deciding question',
  routingNote: 'Below the decision’s confidence threshold the form’s own receiver is used.',
  routingOpen: 'Open this decision',
  jevTitle: 'What this form asks Jev',
  jevIntro: 'A decision is a set of questions Jev answers about what a visitor wrote. Rules and the choice of receiver can ask any of them.',
  jevNone: 'Nothing yet. Choose one of Jev’s questions as the condition of a rule to use a decision.',
  jevUse: entry => [
    entry.rules === 0 ? '' : entry.rules === 1 ? '1 rule' : `${entry.rules} rules`,
    entry.routing ? 'chooses the receiver' : '',
  ].filter(part => part !== '').join(', '),
  jevMissing: uid => `Decision ${uid}, which no longer exists`,
  jevNew: 'New decision',
  jevAll: 'All decisions',
  emptyPage: 'This page has no fields yet.',
};

/** Field types an editor adds most, first; the rest follow in the server's order. */
const QUICK_TYPES = ['input', 'textarea', 'select', 'radio', 'check', 'date', 'file', 'text', 'submit'];

export class WebconFormsEditor extends LitElement {
  static properties = {
    document: { attribute: false },
    labels: { attribute: false },
    words: { attribute: false },
    saving: { type: Boolean },
    links: { attribute: false },
    draft: { state: true },
    tab: { state: true },
    selection: { state: true },
    grabbed: { state: true },
    announcement: { state: true },
    adding: { state: true },
    view: { state: true },
  };

  constructor() {
    super();
    this.document = null;
    this.draft = null;
    this.labels = LABELS;
    this.words = rules.WORDS;
    this.saving = false;
    this.links = {}; // where the module can send people: `jevDecisions`, `jevDecision` (with __DECISION__) when they may go there
    this.tab = 'build';
    this.selection = null; // { kind: 'field' | 'page', id }
    this.grabbed = null; // { id, before } while a field is being moved by keyboard
    this.announcement = '';
    this.adding = null; // page id whose "add field" list is open
    this.view = 'sketch'; // what the middle column shows: 'sketch' | 'preview'
    this.past = [];
    this.future = [];
    this.focusAfterUpdate = null;
    this.dragged = null;
  }

  createRenderRoot() {
    return this;
  }

  willUpdate(changed) {
    // A new document from outside (first load, or the answer to a save) is
    // the new saved state, and the draft starts over from it.
    if (changed.has('document')) {
      this.draft = this.document;
      this.past = [];
      this.future = [];
      this.grabbed = null;
      if (this.selection !== null && (this.draft === null || !this.exists(this.selection))) {
        this.selection = null;
      }
    }
  }

  updated(changed) {
    // The preview shows the saved form, so the answer to a save has to load it
    // again: its address stays the same, and Lit leaves an unchanged `src` alone.
    const before = changed.get('document');
    if (changed.has('document') && before != null && before.hash !== this.document?.hash && this.view === 'preview') {
      const frame = this.querySelector('iframe.wf-preview');
      if (frame !== null) {
        frame.src = frame.getAttribute('src');
      }
    }
    if (this.focusAfterUpdate !== null) {
      this.querySelector(this.focusAfterUpdate)?.focus();
      this.focusAfterUpdate = null;
    }
  }

  exists(selection) {
    return selection.kind === 'page'
      ? doc.findPage(this.draft, selection.id) !== null
      : doc.findField(this.draft, selection.id) !== null;
  }

  get changed() {
    return this.document !== null && this.draft !== null && doc.isChanged(this.document, this.draft);
  }

  /** Take the next draft and remember the one before it. */
  apply(next, focus = null) {
    if (next === this.draft) {
      return;
    }
    this.past = [...this.past, this.draft].slice(-100);
    this.future = [];
    this.draft = next;
    this.focusAfterUpdate = focus;
    this.tell();
  }

  /** Let the host know the draft changed, whoever changed it. */
  tell() {
    this.dispatchEvent(new CustomEvent('document-change', { detail: { document: this.draft, changed: this.changed } }));
  }

  undo() {
    if (this.past.length === 0) {
      return;
    }
    this.future = [this.draft, ...this.future];
    this.draft = this.past.at(-1);
    this.past = this.past.slice(0, -1);
    this.tell();
  }

  redo() {
    if (this.future.length === 0) {
      return;
    }
    this.past = [...this.past, this.draft];
    [this.draft, ...this.future] = this.future;
    this.tell();
  }

  save() {
    this.dispatchEvent(new CustomEvent('save', { detail: { document: this.draft, baseHash: this.document.hash } }));
  }

  select(kind, id) {
    this.selection = { kind, id };
    this.adding = null;
  }

  /* ---------------------------------------------------------------- outline */

  addPage() {
    const { document, id } = doc.addPage(this.draft, this.labels.newPage);
    this.selection = { kind: 'page', id };
    this.apply(document, '[data-inspector] input');
  }

  addField(pageId, type) {
    const definition = doc.fieldType(this.draft, type);
    const { document, id } = doc.addField(this.draft, pageId, type, definition.label, undefined, [`${this.labels.newOption} 1`, `${this.labels.newOption} 2`]);
    if (id === null) {
      return;
    }
    this.selection = { kind: 'field', id };
    this.adding = null;
    this.apply(document, '[data-inspector] input');
  }

  describePosition(id) {
    const entry = doc.findField(this.draft, id);
    return entry === null ? '' : this.labels.moved(entry.field.label, entry.fieldIndex + 1, entry.page.fields.length, entry.page.title);
  }

  /** Keyboard reorder on the handle: Space lifts and drops, arrows move, Escape puts it back. */
  onHandleKey(event, field) {
    const handle = `[data-field="${field.id}"] [data-handle]`;
    if (this.grabbed === null) {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        this.grabbed = { id: field.id, before: this.draft };
        this.announcement = this.labels.moving;
      }
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const next = doc.stepField(this.draft, field.id, event.key === 'ArrowUp' ? -1 : 1);
      if (next !== this.draft) {
        this.draft = next;
        this.focusAfterUpdate = handle;
        this.announcement = this.describePosition(field.id);
      }
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      const { before } = this.grabbed;
      const after = this.draft;
      this.grabbed = null;
      this.announcement = this.labels.dropped(field.label);
      if (doc.isChanged(before, after)) {
        // One step in the history for the whole move, however many arrows it took.
        this.draft = before;
        this.apply(after, handle);
      }
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') {
        event.preventDefault();
      }
      this.draft = this.grabbed.before;
      this.grabbed = null;
      this.focusAfterUpdate = event.key === 'Escape' ? handle : null;
      this.announcement = this.labels.cancelled(field.label);
    }
  }

  onDragStart(event, field) {
    this.dragged = field.id;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', field.label);
  }

  onDragOver(event) {
    if (this.dragged !== null) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    }
  }

  /** Drop on a field: before it when the pointer is in its upper half, after it otherwise. Drop on a page: at its end. */
  onDrop(event, pageId, targetField = null) {
    if (this.dragged === null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const moved = this.dragged;
    this.dragged = null;
    if (targetField !== null && targetField.id === moved) {
      return;
    }
    const without = doc.findPage(this.draft, pageId).page.fields.filter(entry => entry.id !== moved);
    let index = without.length;
    if (targetField !== null) {
      const box = event.currentTarget.getBoundingClientRect();
      index = without.findIndex(entry => entry.id === targetField.id) + (event.clientY > box.top + box.height / 2 ? 1 : 0);
    }
    this.apply(doc.moveField(this.draft, moved, pageId, index));
    this.announcement = this.describePosition(moved);
  }

  isSelected(kind, id) {
    return this.selection?.kind === kind && this.selection.id === id;
  }

  renderTypeMark(type) {
    const definition = doc.fieldType(this.draft, type);
    if (customElements.get('typo3-backend-icon') !== undefined && definition?.icon) {
      return html`<typo3-backend-icon identifier=${definition.icon} size="small"></typo3-backend-icon>`;
    }
    return html`<span class="wf-type" aria-hidden="true">${(definition?.label ?? type).slice(0, 1)}</span>`;
  }

  renderOutlineField(page, field, problems) {
    const ruled = rules.rulesFor(this.draft, { kind: 'field', id: field.id }).length > 0;
    const broken = problems.some(problem => problem.at.kind === 'field' && problem.at.id === field.id && problem.severity === 'error');
    const grabbed = this.grabbed?.id === field.id;
    return html`
      <li class="wf-outline__field" data-field=${field.id} ?data-grabbed=${grabbed}
        draggable="true"
        @dragstart=${event => this.onDragStart(event, field)}
        @dragend=${() => { this.dragged = null; }}
        @dragover=${event => this.onDragOver(event)}
        @drop=${event => this.onDrop(event, page.id, field)}>
        <button type="button" class="wf-handle" data-handle
          aria-label=${this.labels.move(field.label)} aria-pressed=${grabbed ? 'true' : 'false'}
          @keydown=${event => this.onHandleKey(event, field)}
          @blur=${() => { if (this.grabbed?.id === field.id && this.focusAfterUpdate === null) { this.onHandleKey(new KeyboardEvent('keydown', { key: 'Tab' }), field); } }}>
          <span aria-hidden="true">⋮⋮</span>
        </button>
        <button type="button" class="wf-outline__name" data-select
          aria-current=${this.isSelected('field', field.id) ? 'true' : nothing}
          @click=${() => this.select('field', field.id)}>
          ${this.renderTypeMark(field.type)}
          <span class="wf-outline__label">${field.label === '' ? '—' : field.label}</span>
          ${field.required ? html`<span class="wf-flag" title=${this.labels.required}>*<span class="visually-hidden"> ${this.labels.required}</span></span>` : nothing}
          ${ruled ? html`<span class="wf-flag wf-flag--rule" title=${this.labels.hasRule}>⑂<span class="visually-hidden"> ${this.labels.hasRule}</span></span>` : nothing}
          ${broken ? html`<span class="wf-flag wf-flag--error" aria-hidden="true">!</span>` : nothing}
        </button>
      </li>`;
  }

  renderAddField(page) {
    if (this.adding !== page.id) {
      return html`
        <button type="button" class="btn btn-sm btn-default wf-outline__add" data-add-field=${page.id}
          aria-expanded="false" @click=${() => { this.adding = page.id; this.focusAfterUpdate = `[data-types="${page.id}"] button`; }}>${this.labels.addField}</button>`;
    }
    const types = this.draft.meta.fieldTypes;
    const ordered = [...QUICK_TYPES.map(type => types.find(entry => entry.type === type)).filter(Boolean), ...types.filter(entry => !QUICK_TYPES.includes(entry.type))];
    return html`
      <div class="wf-types" data-types=${page.id} role="group" aria-label=${this.labels.addField}
        @keydown=${event => { if (event.key === 'Escape') { this.adding = null; this.focusAfterUpdate = `[data-add-field="${page.id}"]`; } }}>
        ${ordered.map(entry => html`
          <button type="button" class="btn btn-sm btn-default wf-types__type" @click=${() => this.addField(page.id, entry.type)}>
            ${this.renderTypeMark(entry.type)} ${entry.label}
          </button>`)}
      </div>`;
  }

  renderOutline(problems) {
    return html`
      <nav class="wf-outline" aria-label=${this.labels.outline}>
        ${repeat(this.draft.pages, page => page.id, (page, index) => html`
          <section class="wf-outline__page" data-page=${page.id}
            @dragover=${event => this.onDragOver(event)} @drop=${event => this.onDrop(event, page.id)}>
            <button type="button" class="wf-outline__page-name" data-select
              aria-current=${this.isSelected('page', page.id) ? 'true' : nothing}
              @click=${() => this.select('page', page.id)}>
              <span class="wf-outline__page-number">${index + 1}</span>
              <span class="wf-outline__label">${page.title === '' ? '—' : page.title}</span>
              ${rules.rulesFor(this.draft, { kind: 'page', id: page.id }).length > 0 ? html`<span class="wf-flag wf-flag--rule" title=${this.labels.hasRule}>⑂</span>` : nothing}
            </button>
            <ul class="wf-outline__fields" role="list">
              ${repeat(page.fields, field => field.id, field => this.renderOutlineField(page, field, problems))}
            </ul>
            ${this.renderAddField(page)}
          </section>`)}
        <button type="button" class="btn btn-sm btn-default wf-outline__add-page" @click=${() => this.addPage()}>${this.labels.addPage}</button>
      </nav>`;
  }

  /* ----------------------------------------------------------------- sketch */

  renderSketchControl(field) {
    const definition = doc.fieldType(this.draft, field.type);
    const has = property => definition?.properties.includes(property);
    if (field.type === 'submit') {
      return html`<span class="btn btn-primary wf-sketch__button">${field.label}</span>`;
    }
    // Spam protection draws itself in the visitor's browser; here it is a marked box.
    if (field.type.includes('captcha')) {
      return html`<span class="wf-sketch__widget">${this.labels.widgetCaptcha}</span>`;
    }
    if (field.type === 'file') {
      return html`<span class="wf-sketch__widget wf-sketch__widget--file"><span class="btn btn-sm btn-default wf-sketch__button">${this.labels.widgetFile}</span></span>`;
    }
    if (has('text') && !has('placeholder')) {
      return html`<p class="wf-sketch__text">${field.text === '' ? field.label : field.text}</p>`;
    }
    if (has('options')) {
      if (field.type === 'select') {
        return html`<span class="form-select wf-sketch__control">${field.options.find(option => option.selected)?.label ?? field.options[0]?.label ?? ''}</span>`;
      }
      return html`
        <span class="wf-sketch__choices">
          ${field.options.map(option => html`<span class="wf-sketch__choice"><span class="wf-sketch__box ${field.type === 'radio' ? 'wf-sketch__box--radio' : ''}" ?data-on=${option.selected}></span>${option.label}</span>`)}
        </span>`;
    }
    return html`<span class="form-control wf-sketch__control ${field.type === 'textarea' ? 'wf-sketch__control--tall' : ''}">${field.placeholder}</span>`;
  }

  renderSketch() {
    const total = this.draft.pages.length;
    return html`
      <div class="wf-sketch" role="group" aria-label=${this.labels.sketch}>
        ${repeat(this.draft.pages, page => page.id, (page, index) => html`
          <section class="wf-sketch__page" ?data-selected=${this.isSelected('page', page.id)}>
            <header class="wf-sketch__page-head">
              <span class="wf-sketch__step">${this.labels.page(index + 1, total)}</span>
              <h3 class="wf-sketch__title">${page.title}</h3>
            </header>
            ${page.fields.length === 0 ? html`<p class="wf-sketch__empty">${this.labels.emptyPage}</p>` : nothing}
            ${repeat(page.fields, field => field.id, field => {
              const visible = field.type !== 'hidden';
              const ruled = rules.rulesFor(this.draft, { kind: 'field', id: field.id });
              return html`
                <button type="button" class="wf-sketch__field" tabindex="-1"
                  ?data-selected=${this.isSelected('field', field.id)} ?data-hidden-type=${!visible}
                  @click=${() => { this.select('field', field.id); this.focusAfterUpdate = `[data-field="${field.id}"] [data-select]`; }}>
                  ${field.type === 'submit' || (doc.fieldType(this.draft, field.type)?.properties.includes('text') && !doc.fieldType(this.draft, field.type)?.properties.includes('placeholder')) ? nothing : html`
                    <span class="wf-sketch__label">${field.label}${field.required ? html` <span class="wf-sketch__required">*</span>` : nothing}</span>`}
                  ${this.renderSketchControl(field)}
                  ${field.description === '' ? nothing : html`<span class="wf-sketch__help">${field.description}</span>`}
                  ${ruled.length === 0 ? nothing : html`<span class="wf-sketch__rule">⑂ ${rules.sentenceText(this.draft, ruled[0], this.words)}</span>`}
                </button>`;
            })}
          </section>`)}
      </div>`;
  }

  /**
   * The middle column: the sketch, which follows every change at once, or
   * the preview, which is the saved form with the site's own templates.
   */
  renderCanvas() {
    const url = this.draft.meta.preview?.url ?? '';
    const choice = (key, label) => html`
      <button type="button" class="btn btn-sm btn-default ${this.view === key ? 'active' : ''}" aria-pressed=${this.view === key ? 'true' : 'false'}
        data-view=${key} @click=${() => { this.view = key; }}>${label}</button>`;
    return html`
      <div class="wf-canvas">
        <div class="wf-canvas__bar">
          <div class="btn-group" role="group" aria-label=${this.labels.views}>
            ${choice('sketch', this.labels.viewSketch)}
            ${choice('preview', this.labels.viewPreview)}
          </div>
          ${this.view === 'preview' && url !== '' ? html`<a class="btn btn-sm btn-default" href=${url} target="_blank" rel="noopener">${this.labels.previewOpen}</a>` : nothing}
        </div>
        ${this.view === 'sketch' ? this.renderSketch() : nothing}
        ${this.view === 'preview' ? html`
          ${this.changed ? html`<p class="wf-canvas__note" role="status">${this.labels.previewSaved}</p>` : nothing}
          ${url === ''
            ? html`<p class="wf-empty">${this.labels.previewNone}</p>`
            : html`<iframe class="wf-preview" title=${this.labels.previewTitle} src=${url} loading="lazy"></iframe>`}` : nothing}
      </div>`;
  }

  /* -------------------------------------------------------------- inspector */

  text(label, value, onChange, { type = 'text', help = '', rows = 0 } = {}) {
    return html`
      <label class="wf-prop">
        <span class="wf-prop__label">${label}</span>
        ${rows > 0
          ? html`<textarea class="form-control" rows=${rows} .value=${value} @change=${event => onChange(event.target.value)}></textarea>`
          : html`<input class="form-control" type=${type} .value=${value} @change=${event => onChange(event.target.value)}>`}
        ${help === '' ? nothing : html`<span class="wf-prop__help">${help}</span>`}
      </label>`;
  }

  check(label, checked, onChange) {
    return html`
      <label class="form-check wf-check">
        <input class="form-check-input" type="checkbox" .checked=${checked} @change=${event => onChange(event.target.checked)}>
        <span class="form-check-label">${label}</span>
      </label>`;
  }

  // Not "renderOptions": LitElement keeps its own render options under that name.
  renderOptionList(field, set) {
    const update = (index, patch) => set({ options: field.options.map((option, at) => (at === index ? { ...option, ...patch } : option)) });
    return html`
      <fieldset class="wf-options">
        <legend class="wf-prop__label">${this.labels.options}</legend>
        ${field.options.map((option, index) => html`
          <div class="wf-option" data-option=${index}>
            <input class="form-control form-control-sm" aria-label=${this.labels.optionLabel} .value=${option.label}
              @change=${event => update(index, { label: event.target.value, ...(option.value === doc.markerFromLabel(option.label) ? { value: doc.markerFromLabel(event.target.value) } : {}) })}>
            <input class="form-control form-control-sm wf-option__value" aria-label=${this.labels.optionValue} .value=${option.value}
              @change=${event => update(index, { value: event.target.value })}>
            <label class="form-check wf-option__selected" title=${this.labels.optionSelected}>
              <input class="form-check-input" type=${field.type === 'check' || field.multiple ? 'checkbox' : 'radio'} name="wf-selected-${field.id}"
                .checked=${option.selected}
                @change=${event => set({ options: field.options.map((entry, at) => ({ ...entry, selected: at === index ? event.target.checked : (field.type === 'check' || field.multiple ? entry.selected : false) })) })}>
              <span class="form-check-label visually-hidden">${this.labels.optionSelected}</span>
            </label>
            <button type="button" class="btn btn-sm btn-default" aria-label=${this.labels.removeOption} title=${this.labels.removeOption}
              @click=${() => set({ options: field.options.filter((_, at) => at !== index) }, '[data-add-option]')}><span aria-hidden="true">×</span></button>
          </div>`)}
        <button type="button" class="btn btn-sm btn-default" data-add-option
          @click=${() => {
            const label = `${this.labels.newOption} ${field.options.length + 1}`;
            set({ options: [...field.options, { label, value: doc.markerFromLabel(label), selected: false }] }, `[data-option="${field.options.length}"] input`);
          }}>${this.labels.addOption}</button>
      </fieldset>`;
  }

  renderVisibility(target) {
    const acting = rules.rulesFor(this.draft, target);
    return html`
      <div class="wf-prop">
        <span class="wf-prop__label">${this.labels.visibility}</span>
        ${acting.length === 0
          ? html`<span class="wf-prop__help">${this.labels.alwaysShown}</span>`
          : html`<ul class="wf-sentences">${acting.map(rule => html`<li>${rules.sentenceText(this.draft, rule, this.words)}</li>`)}</ul>`}
        <button type="button" class="btn btn-sm btn-default wf-prop__action" @click=${() => {
          if (acting.length === 0) {
            const { document, id } = rules.addRule(this.draft, target);
            this.tab = 'logic';
            this.apply(document, `[data-rule="${id}"] [data-part="source"]`);
          } else {
            this.tab = 'logic';
            this.focusAfterUpdate = `[data-rule="${acting[0].id}"] [data-part="action"]`;
          }
        }}>${acting.length === 0 ? this.labels.addVisibilityRule : this.labels.tabs.logic}</button>
      </div>`;
  }

  renderFieldInspector(field) {
    const definition = doc.fieldType(this.draft, field.type);
    const has = property => definition?.properties.includes(property) === true;
    const set = (patch, focus = null) => this.apply(doc.updateField(this.draft, field.id, patch), focus);
    const mentions = doc.rulesTouching(this.draft, field.id).length;
    return html`
      <h3 class="wf-inspector__title">${this.labels.field}</h3>
      ${this.text(this.labels.label, field.label, value => set({ label: value }))}
      <label class="wf-prop">
        <span class="wf-prop__label">${this.labels.type}</span>
        <select class="form-select" .value=${field.type} @change=${event => set({ type: event.target.value })}>
          ${this.draft.meta.fieldTypes.map(entry => html`<option value=${entry.type} ?selected=${entry.type === field.type}>${entry.label}</option>`)}
        </select>
      </label>
      ${has('required') ? this.check(this.labels.isRequired, field.required, value => set({ required: value })) : nothing}
      ${has('options') ? this.renderOptionList(field, set) : nothing}
      ${has('multiple') ? this.check(this.labels.multiple, field.multiple, value => set({ multiple: value })) : nothing}
      ${has('text') ? this.text(this.labels.text, field.text, value => set({ text: value }), { rows: 4 }) : nothing}
      ${has('validation') ? html`
        <label class="wf-prop">
          <span class="wf-prop__label">${this.labels.validation}</span>
          <select class="form-select" .value=${field.validation} @change=${event => set({ validation: event.target.value })}>
            <option value="" ?selected=${field.validation === ''}>${this.labels.anything}</option>
            ${this.draft.meta.validations.map(entry => html`<option value=${entry.key} ?selected=${entry.key === field.validation}>${entry.label}</option>`)}
          </select>
        </label>` : nothing}
      ${has('placeholder') ? this.text(this.labels.placeholder, field.placeholder, value => set({ placeholder: value })) : nothing}
      ${has('description') ? this.text(this.labels.description, field.description, value => set({ description: value })) : nothing}
      ${has('senderEmail') ? this.check(this.labels.senderEmail, field.senderEmail, value => set({ senderEmail: value })) : nothing}
      ${has('senderName') ? this.check(this.labels.senderName, field.senderName, value => set({ senderName: value })) : nothing}
      ${definition?.canBeTarget ? this.renderVisibility({ kind: 'field', id: field.id }) : nothing}
      <details class="wf-advanced">
        <summary>${this.labels.advanced}</summary>
        ${this.text(this.labels.marker, field.marker, value => set({ marker: doc.markerFromLabel(value) }), { help: this.labels.markerHelp })}
        ${has('prefill') ? this.text(this.labels.prefill, field.prefill, value => set({ prefill: value })) : nothing}
        ${has('css') ? this.text(this.labels.css, field.css, value => set({ css: value })) : nothing}
      </details>
      <div class="wf-inspector__danger">
        ${mentions === 0 ? nothing : html`<p class="wf-prop__help">${this.labels.removeFieldWarning(mentions)}</p>`}
        <button type="button" class="btn btn-sm btn-danger" @click=${() => { this.selection = null; this.apply(doc.removeField(this.draft, field.id), '[data-select]'); }}>${this.labels.remove}</button>
      </div>`;
  }

  renderPageInspector(page) {
    const set = patch => this.apply(doc.updatePage(this.draft, page.id, patch));
    return html`
      <h3 class="wf-inspector__title">${this.labels.pageSingular}</h3>
      ${this.text(this.labels.name, page.title, value => set({ title: value }))}
      ${this.renderVisibility({ kind: 'page', id: page.id })}
      <details class="wf-advanced">
        <summary>${this.labels.advanced}</summary>
        ${this.text(this.labels.css, page.css, value => set({ css: value }))}
      </details>
      ${this.draft.pages.length === 1 ? nothing : html`
        <div class="wf-inspector__danger">
          <button type="button" class="btn btn-sm btn-danger" @click=${() => { this.selection = null; this.apply(doc.removePage(this.draft, page.id), '[data-select]'); }}>${this.labels.remove}</button>
        </div>`}`;
  }

  renderFormInspector() {
    const { form } = this.draft;
    const set = patch => this.apply(doc.updateForm(this.draft, patch));
    return html`
      <h3 class="wf-inspector__title">${this.labels.form}</h3>
      ${this.text(this.labels.name, form.title, value => set({ title: value }))}
      ${this.text(this.labels.note, form.note, value => set({ note: value }), { rows: 2 })}
      <div class="wf-prop">
        <span class="wf-prop__label">${this.labels.usedOn}</span>
        ${form.usage.length === 0
          ? html`<span class="wf-prop__help">${this.labels.notUsed}</span>`
          : html`<ul class="wf-sentences">${doc.placesOf(form.usage).map(place => html`<li>${place.title}${place.pages > 1 ? ` (${this.labels.pageCount(place.pages)})` : ''}</li>`)}</ul>`}
        <span class="wf-prop__help">${this.labels.mails(form.mails.count)}</span>
      </div>
      <p class="wf-prop__help">${this.labels.nothingSelected}</p>`;
  }

  renderInspector() {
    const field = this.selection?.kind === 'field' ? doc.findField(this.draft, this.selection.id)?.field : undefined;
    const page = this.selection?.kind === 'page' ? doc.findPage(this.draft, this.selection.id)?.page : undefined;
    return html`
      <aside class="wf-inspector" data-inspector aria-live="off">
        ${field !== undefined ? this.renderFieldInspector(field) : (page !== undefined ? this.renderPageInspector(page) : this.renderFormInspector())}
      </aside>`;
  }

  /* -------------------------------------------------------------------- jev */

  /** Where a decision is edited (0: a new one); '' when this user has no way there. */
  jevLink(uid) {
    return String(this.links?.jevDecision ?? '').replace('__DECISION__', String(uid));
  }

  /**
   * Under the rules: the decisions this form asks, each with a way to it.
   * Decisions are made in Jev's own module; here an author sees which ones
   * the form depends on and gets there in one step.
   */
  renderJev() {
    if (!this.draft.meta.jev.available) {
      return nothing;
    }
    const used = rules.jevUse(this.draft);
    const name = entry => entry.title ?? this.labels.jevMissing(entry.uid);
    return html`
      <aside class="wf-jev" aria-labelledby="wf-jev-title">
        <h3 id="wf-jev-title" class="wf-jev__title"><span class="wf-word wf-word--jev">${this.words.jev}</span> ${this.labels.jevTitle}</h3>
        <p class="wf-prop__help">${this.labels.jevIntro}</p>
        ${used.length === 0
          ? html`<p class="wf-jev__none">${this.labels.jevNone}</p>`
          : html`
            <ul class="wf-jev__list">
              ${used.map(entry => html`
                <li data-decision=${entry.uid}>
                  ${entry.title === null || this.jevLink(entry.uid) === '' ? html`<span>${name(entry)}</span>` : html`<a class="wf-anchor" href=${this.jevLink(entry.uid)}>${name(entry)}</a>`}
                  <span class="wf-muted">${this.labels.jevUse(entry)}</span>
                </li>`)}
            </ul>`}
        ${this.jevLink(0) === '' ? nothing : html`
          <p class="wf-jev__actions">
            <a class="btn btn-sm btn-default" href=${this.jevLink(0)} data-jev-new>${this.labels.jevNew}</a>
            ${(this.links?.jevDecisions ?? '') === '' ? nothing : html`<a class="btn btn-sm btn-default" href=${this.links.jevDecisions} data-jev-all>${this.labels.jevAll}</a>`}
          </p>`}
      </aside>`;
  }

  /* --------------------------------------------------------------- delivery */

  renderDelivery() {
    const { defaults, jev } = this.draft.meta;
    const { routing } = this.draft.delivery;
    const decision = jev.decisions.find(entry => entry.uid === routing.decision);
    // An address without a name stands alone; no address is said in words, not as "<>".
    const sender = defaults.senderEmail === '' ? '' : defaults.senderName === '' ? defaults.senderEmail : `${defaults.senderName} <${defaults.senderEmail}>`;
    const unset = html`<span class="wf-muted">${this.labels.notSet}</span>`;
    const setRouting = patch => {
      const next = doc.clone(this.draft);
      Object.assign(next.delivery.routing, patch);
      this.apply(next);
    };
    return html`
      <section class="wf-delivery">
        <p class="wf-logic__intro">${this.labels.deliveryIntro}</p>
        <dl class="wf-facts">
          <dt>${this.labels.sender}</dt><dd>${sender === '' ? unset : sender}</dd>
          <dt>${this.labels.receiver}</dt><dd>${defaults.receiverEmail === '' ? unset : defaults.receiverEmail}</dd>
        </dl>
        ${sender !== '' && defaults.receiverEmail !== '' ? nothing : html`
          <p class="wf-prop__help" data-delivery-unset>${this.labels.deliveryUnset}
            ${(this.links?.settings ?? '') === '' ? nothing : html`<a class="wf-anchor" href=${this.links.settings}>${this.labels.openSettings}</a>`}</p>`}
        ${!jev.available ? nothing : html`
          <fieldset class="wf-routing">
            <legend class="wf-prop__label">${this.labels.routing}</legend>
            <label class="wf-prop">
              <span class="wf-prop__label">${this.labels.routingDecision}</span>
              <select class="form-select" .value=${String(routing.decision)}
                @change=${event => setRouting({ decision: Number(event.target.value), question: '' })}>
                <option value="0" ?selected=${routing.decision === 0}>${this.labels.routingOff}</option>
                ${jev.decisions.map(entry => html`<option value=${entry.uid} ?selected=${entry.uid === routing.decision}>${entry.title}</option>`)}
              </select>
            </label>
            ${decision === undefined ? nothing : html`
              <label class="wf-prop">
                <span class="wf-prop__label">${this.labels.routingQuestion}</span>
                <select class="form-select" .value=${routing.question} @change=${event => setRouting({ question: event.target.value })}>
                  ${routing.question === '' ? html`<option value="" selected disabled>…</option>` : nothing}
                  ${decision.questions.filter(question => question.type === 'choice').map(question => html`<option value=${question.id} ?selected=${question.id === routing.question}>${question.label}</option>`)}
                </select>
              </label>
              <p class="wf-prop__help">${this.labels.routingNote}</p>
              ${this.jevLink(decision.uid) === '' ? nothing : html`<p class="wf-routing__open"><a class="wf-anchor" href=${this.jevLink(decision.uid)} data-routing-open>${this.labels.routingOpen}</a></p>`}`}
          </fieldset>`}
      </section>`;
  }

  /* ------------------------------------------------------------------ frame */

  renderTab(key, count = 0) {
    return html`
      <button type="button" role="tab" id="wf-tab-${key}" class="wf-tab" aria-selected=${this.tab === key ? 'true' : 'false'}
        aria-controls="wf-panel" tabindex=${this.tab === key ? '0' : '-1'}
        @click=${() => { this.tab = key; }}
        @keydown=${event => {
          const order = ['build', 'logic', 'delivery'];
          const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
          if (step !== undefined) {
            event.preventDefault();
            this.tab = order[(order.indexOf(key) + step + order.length) % order.length];
            this.focusAfterUpdate = `#wf-tab-${this.tab}`;
          }
        }}>
        ${this.labels.tabs[key]}${count > 0 ? html` <span class="badge badge-default">${count}</span>` : nothing}
      </button>`;
  }

  render() {
    if (this.draft === null) {
      return nothing;
    }
    const problems = rules.problems(this.draft);
    const errors = problems.filter(problem => problem.severity === 'error').length;
    return html`
      <div class="wf-editor">
        <header class="wf-bar">
          <div class="wf-tabs" role="tablist">
            ${this.renderTab('build')}
            ${this.renderTab('logic', this.draft.rules.length)}
            ${this.renderTab('delivery')}
          </div>
          <div class="wf-bar__state">
            ${problems.length === 0 ? nothing : html`<span class="badge ${errors > 0 ? 'badge-danger' : 'badge-warning'}">${this.labels.problems(problems.length)}</span>`}
            <span class="wf-bar__saved">${this.changed ? this.labels.unsaved : this.labels.saved}</span>
            <button type="button" class="btn btn-sm btn-default" ?disabled=${this.past.length === 0} @click=${() => this.undo()}>${this.labels.undo}</button>
            <button type="button" class="btn btn-sm btn-default" ?disabled=${this.future.length === 0} @click=${() => this.redo()}>${this.labels.redo}</button>
            <button type="button" class="btn btn-sm btn-primary" data-save ?disabled=${!this.changed || errors > 0 || this.saving} @click=${() => this.save()}>${this.labels.save}</button>
          </div>
        </header>
        <div id="wf-panel" role="tabpanel" aria-labelledby="wf-tab-${this.tab}" class="wf-panel wf-panel--${this.tab}">
          ${this.tab === 'build' ? html`${this.renderOutline(problems)}${this.renderCanvas()}${this.renderInspector()}` : nothing}
          ${this.tab === 'logic' ? html`
            <webcon-forms-logic .document=${this.draft} .words=${this.words} .selection=${this.selection?.id ?? null}
              @document-change=${event => { event.stopPropagation(); this.apply(event.detail.document); }}></webcon-forms-logic>
            ${this.renderJev()}` : nothing}
          ${this.tab === 'delivery' ? this.renderDelivery() : nothing}
        </div>
        <div class="visually-hidden" role="status" aria-live="polite">${this.announcement}</div>
      </div>`;
  }
}

if (!customElements.get('webcon-forms-editor')) {
  customElements.define('webcon-forms-editor', WebconFormsEditor);
}
