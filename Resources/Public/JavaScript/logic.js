/**
 * <powermail-studio-logic>: the rules of a form as sentences that can be edited in place.
 *
 *   Show [Phone number] when [Call me back] [is filled in]
 *
 * Every part of a sentence is a native control, so the keyboard, screen
 * readers and the phone's own pickers work without any code of ours. The
 * element owns no state: it renders the document it is given and answers
 * every change with a `document-change` event that carries the next document.
 *
 * Light DOM, so the backend's own form, button and callout styles apply.
 */

import { html, LitElement, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import * as rules from './rules.js';
import { localize } from './i18n.js';

export const LABELS = {
  title: 'Logic',
  intro: 'Show or hide fields and form pages depending on what a visitor answers.',
  empty: 'This form has no rules yet. Every field is always shown.',
  addRule: 'Add rule',
  addCondition: 'Add condition',
  removeRule: 'Remove rule',
  removeCondition: 'Remove condition',
  action: 'What the rule does',
  target: 'What it shows or hides',
  source: 'Which answer it reads',
  operator: 'How it compares',
  value: 'Compared with',
  join: 'How the conditions combine',
  pages: 'Form pages',
  choose: 'Choose …',
  problems: {
    'rule.target.missing': 'The field or form page this rule acts on no longer exists. Choose another one or remove the rule.',
    'rule.source.missing': 'This condition reads an answer that no longer exists.',
    'rule.value.missing': 'This condition needs something to compare with.',
    'rule.self': 'A rule cannot read the field it shows or hides.',
    'rule.later': 'This answer is on a later form page. Visitors have not given it yet when the rule runs.',
    'rule.conflict': 'Another rule does the opposite with the same field. Which of the two wins is not predictable.',
    'rule.cycle': 'These rules depend on each other in a circle.',
    'jev.unavailable': 'This condition asks Jev, and Jev is not installed.',
  },
};

const encodeTarget = target => `${target.kind}:${target.id}`;
const decodeTarget = value => ({ kind: value.slice(0, value.indexOf(':')), id: value.slice(value.indexOf(':') + 1) });
const encodeSource = source => (source.kind === 'jev' ? `jev:${source.decision}:${source.question}` : `field:${source.id}`);
const decodeSource = value => {
  const [kind, first, ...rest] = value.split(':');
  return kind === 'jev' ? { kind, decision: Number(first), question: rest.join(':') } : { kind: 'field', id: [first, ...rest].join(':') };
};

/** Choices in the order given, grouped by `group` for <optgroup>. */
function grouped(choices) {
  const groups = new Map();
  choices.forEach(choice => groups.set(choice.group, [...(groups.get(choice.group) ?? []), choice]));
  return [...groups];
}

export class PowermailStudioLogic extends LitElement {
  static properties = {
    document: { attribute: false },
    words: { attribute: false },
    labels: { attribute: false },
    /** Client id of the field or page a new rule should act on, when the editor has one selected. */
    selection: { attribute: false },
  };

  constructor() {
    super();
    this.document = null;
    this.words = localize(rules.WORDS, 'words');
    this.labels = localize(LABELS, 'logic');
    this.selection = null;
    this.focusAfterUpdate = null;
  }

  createRenderRoot() {
    return this;
  }

  /** Hand the next document to whoever owns it. */
  change(next, focus = null) {
    if (next === this.document) {
      return;
    }
    this.focusAfterUpdate = focus;
    this.dispatchEvent(new CustomEvent('document-change', { detail: { document: next }, bubbles: true, composed: true }));
  }

  updated() {
    // A control that was removed or added: keep the keyboard where the work is.
    if (this.focusAfterUpdate !== null) {
      this.querySelector(this.focusAfterUpdate)?.focus();
      this.focusAfterUpdate = null;
    }
  }

  addRule() {
    const { fields, pages } = rules.targetChoices(this.document);
    const hasRule = target => rules.rulesFor(this.document, target).length > 0;
    const wanted = this.selection !== null && [...fields, ...pages].find(choice => choice.target.id === this.selection);
    const target = (wanted || fields.find(choice => !hasRule(choice.target)) || fields[0] || pages[0])?.target;
    if (target === undefined) {
      return;
    }
    const { document, id } = rules.addRule(this.document, target);
    this.change(document, `[data-rule="${id}"] [data-part="target"]`);
  }

  problemsAt(problems, kind, id) {
    return problems.filter(problem => problem.at.kind === kind && problem.at.id === id);
  }

  renderProblems(problems) {
    if (problems.length === 0) {
      return nothing;
    }
    return html`
      <ul class="ps-problems">
        ${problems.map(problem => html`
          <li class="ps-problem ps-problem--${problem.severity}">
            <span class="ps-problem__mark" aria-hidden="true">${problem.severity === 'error' ? '!' : '?'}</span>
            ${this.labels.problems[problem.code] ?? problem.code}
          </li>`)}
      </ul>`;
  }

  renderTarget(rule) {
    const { pages, fields } = rules.targetChoices(this.document);
    const current = encodeTarget(rule.target);
    const known = [...pages, ...fields].some(choice => encodeTarget(choice.target) === current);
    return html`
      <select
        class="form-select form-select-sm ps-token ps-token--target"
        data-part="target"
        aria-label=${this.labels.target}
        aria-invalid=${known ? nothing : 'true'}
        .value=${current}
        @change=${event => this.change(rules.updateRule(this.document, rule.id, { target: decodeTarget(event.target.value) }))}
      >
        ${known ? nothing : html`<option value=${current} selected disabled>${rule.target.kind === 'page' ? this.words.deletedPage : this.words.deletedField}</option>`}
        <optgroup label=${this.labels.pages}>
          ${pages.map(choice => html`<option value=${encodeTarget(choice.target)} ?selected=${encodeTarget(choice.target) === current}>${choice.label}</option>`)}
        </optgroup>
        ${grouped(fields).map(([group, choices]) => html`
          <optgroup label=${group}>
            ${choices.map(choice => html`<option value=${encodeTarget(choice.target)} ?selected=${encodeTarget(choice.target) === current}>${choice.label}</option>`)}
          </optgroup>`)}
      </select>`;
  }

  renderSource(rule, when) {
    const { fields, jev } = rules.sourceChoices(this.document);
    const current = encodeSource(when.source);
    const known = [...fields, ...jev].some(choice => encodeSource(choice.source) === current);
    return html`
      <select
        class="form-select form-select-sm ps-token ps-token--source"
        data-part="source"
        aria-label=${this.labels.source}
        aria-invalid=${known ? nothing : 'true'}
        .value=${current}
        @change=${event => this.change(rules.updateWhen(this.document, rule.id, when.id, { source: decodeSource(event.target.value) }))}
      >
        ${known ? nothing : html`<option value=${current} selected disabled>${rules.sourceLabel(this.document, when.source, this.words).text}</option>`}
        ${grouped(fields).map(([group, choices]) => html`
          <optgroup label=${group}>
            ${choices.map(choice => html`<option value=${encodeSource(choice.source)} ?selected=${encodeSource(choice.source) === current}>${choice.label}</option>`)}
          </optgroup>`)}
        ${grouped(jev).map(([group, choices]) => html`
          <optgroup label="${this.words.jev}: ${group}">
            ${choices.map(choice => html`<option value=${encodeSource(choice.source)} ?selected=${encodeSource(choice.source) === current}>${choice.label}</option>`)}
          </optgroup>`)}
      </select>`;
  }

  renderOperator(rule, when) {
    const fitting = rules.operatorsFor(this.document, when.source);
    const known = fitting.some(entry => entry.key === when.operator);
    return html`
      <select
        class="form-select form-select-sm ps-token ps-token--operator"
        data-part="operator"
        aria-label=${this.labels.operator}
        .value=${when.operator}
        ?disabled=${fitting.length === 0}
        @change=${event => this.change(rules.updateWhen(this.document, rule.id, when.id, { operator: event.target.value }))}
      >
        ${known ? nothing : html`<option value=${when.operator} selected disabled>${rules.operatorLabel(this.document, when.operator, this.words)}</option>`}
        ${fitting.map(entry => html`<option value=${entry.key} ?selected=${entry.key === when.operator}>${rules.operatorLabel(this.document, entry.key, this.words)}</option>`)}
      </select>`;
  }

  renderValue(rule, when) {
    const needs = rules.operator(this.document, when.operator)?.needs;
    const set = patch => this.change(rules.updateWhen(this.document, rule.id, when.id, patch));
    if (needs === undefined || needs === 'none') {
      return nothing;
    }
    if (needs === 'field') {
      const choices = rules.compareChoices(this.document, when);
      return html`
        <select class="form-select form-select-sm ps-token ps-token--value" data-part="value" aria-label=${this.labels.value}
          aria-invalid=${when.compareField === null ? 'true' : nothing}
          .value=${when.compareField ?? ''} @change=${event => set({ compareField: event.target.value })}>
          ${when.compareField === null ? html`<option value="" selected disabled>${this.labels.choose}</option>` : nothing}
          ${grouped(choices).map(([group, entries]) => html`
            <optgroup label=${group}>
              ${entries.map(choice => html`<option value=${choice.source.id} ?selected=${choice.source.id === when.compareField}>${choice.label}</option>`)}
            </optgroup>`)}
        </select>`;
    }
    const choices = rules.valueChoices(this.document, when);
    if (choices !== null) {
      const known = choices.some(choice => choice.value === when.value);
      return html`
        <select class="form-select form-select-sm ps-token ps-token--value" data-part="value" aria-label=${this.labels.value}
          aria-invalid=${known ? nothing : 'true'}
          .value=${when.value} @change=${event => set({ value: event.target.value })}>
          ${known ? nothing : html`<option value=${when.value} selected disabled>${when.value === '' ? this.labels.choose : when.value}</option>`}
          ${choices.map(choice => html`<option value=${choice.value} ?selected=${choice.value === when.value}>${choice.label}</option>`)}
        </select>`;
    }
    return html`
      <input class="form-control form-control-sm ps-token ps-token--value ${needs === 'number' ? 'ps-token--number' : ''}" data-part="value"
        type=${needs === 'number' ? 'number' : 'text'} step="any" inputmode=${needs === 'number' ? 'decimal' : nothing}
        aria-label=${this.labels.value} aria-invalid=${String(when.value ?? '').trim() === '' ? 'true' : nothing}
        .value=${when.value ?? ''} @change=${event => set({ value: event.target.value })}>`;
  }

  renderRule(rule, problems) {
    const ruleProblems = this.problemsAt(problems, 'rule', rule.id);
    const whenProblems = rule.when.flatMap(when => this.problemsAt(problems, 'when', when.id));
    const all = [...ruleProblems, ...whenProblems];
    const severity = all.some(problem => problem.severity === 'error') ? 'error' : (all.length > 0 ? 'warning' : 'none');
    const select = `[data-rule="${rule.id}"]`;

    return html`
      <li class="ps-rule" data-rule=${rule.id} data-severity=${severity}>
        <div class="ps-rule__body" role="group" aria-label=${rules.sentenceText(this.document, rule, this.words)}>
          <div class="ps-line">
            <select class="form-select form-select-sm ps-token ps-token--action" data-part="action" aria-label=${this.labels.action}
              .value=${rule.action} @change=${event => this.change(rules.updateRule(this.document, rule.id, { action: event.target.value }))}>
              <option value="show" ?selected=${rule.action === 'show'}>${this.words.show}</option>
              <option value="hide" ?selected=${rule.action === 'hide'}>${this.words.hide}</option>
            </select>
            ${this.renderTarget(rule)}
            <span class="ps-word">${rule.when.length === 0 ? this.words.always : this.words.when}</span>
          </div>
          ${repeat(rule.when, when => when.id, (when, index) => html`
            <div class="ps-line ps-line--when" data-when=${when.id}>
              ${index === 0 ? nothing : html`
                <select class="form-select form-select-sm ps-token ps-token--join" data-part="join" aria-label=${this.labels.join}
                  .value=${rule.match} @change=${event => this.change(rules.updateRule(this.document, rule.id, { match: event.target.value }))}>
                  <option value="all" ?selected=${rule.match === 'all'}>${this.words.all}</option>
                  <option value="any" ?selected=${rule.match === 'any'}>${this.words.any}</option>
                </select>`}
              ${when.source.kind === 'jev' ? html`<span class="ps-word ps-word--jev">${this.words.jev}</span>` : nothing}
              ${this.renderSource(rule, when)}
              ${this.renderOperator(rule, when)}
              ${this.renderValue(rule, when)}
              <button type="button" class="btn btn-sm btn-default ps-remove" data-part="remove-when"
                aria-label=${this.labels.removeCondition} title=${this.labels.removeCondition}
                @click=${() => this.change(rules.removeWhen(this.document, rule.id, when.id), `${select} [data-part="add-when"]`)}>
                <span aria-hidden="true">×</span>
              </button>
            </div>`)}
          ${this.renderProblems(all)}
        </div>
        <div class="ps-rule__actions">
          <button type="button" class="btn btn-sm btn-default" data-part="add-when"
            @click=${() => {
              const next = rules.addWhen(this.document, rule.id);
              const added = next.rules.find(entry => entry.id === rule.id)?.when.at(-1);
              this.change(next, added === undefined ? null : `[data-when="${added.id}"] [data-part="source"]`);
            }}>${this.labels.addCondition}</button>
          <button type="button" class="btn btn-sm btn-default" data-part="remove-rule"
            @click=${() => this.change(rules.removeRule(this.document, rule.id), '[data-part="add-rule"]')}>${this.labels.removeRule}</button>
        </div>
      </li>`;
  }

  render() {
    if (this.document === null) {
      return nothing;
    }
    const problems = rules.problems(this.document);
    return html`
      <section class="ps-logic" aria-labelledby="ps-logic-title">
        <header class="ps-logic__head">
          <div>
            <h2 id="ps-logic-title" class="ps-logic__title">${this.labels.title}</h2>
            <p class="ps-logic__intro">${this.labels.intro}</p>
          </div>
          <button type="button" class="btn btn-primary" data-part="add-rule" @click=${() => this.addRule()}>${this.labels.addRule}</button>
        </header>
        ${this.document.rules.length === 0
          ? html`<p class="ps-empty">${this.labels.empty}</p>`
          : html`<ol class="ps-rules">${repeat(this.document.rules, rule => rule.id, rule => this.renderRule(rule, problems))}</ol>`}
      </section>`;
  }
}

if (!customElements.get('powermail-studio-logic')) {
  customElements.define('powermail-studio-logic', PowermailStudioLogic);
}
