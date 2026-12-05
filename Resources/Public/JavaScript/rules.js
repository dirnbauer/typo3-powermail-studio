/**
 * Rules as sentences (docs/plans/2026-12-04-form-studio-spec.md, sections 3.3 and 3.4).
 *
 * "Show Phone number when Call me back is filled in" is one rule of the
 * document and one powermail_cond condition on the server. This module knows
 * what such a sentence can say: which sources exist, which operators fit a
 * source, which values an operator can take, how the sentence reads, and what
 * is wrong with a set of rules. Pure functions, no DOM, no TYPO3.
 */

import { allFields, clone, fieldType, findField, findPage, newId } from './document.js';

/** Operators in the order the picker offers them, per kind of source. */
const FOR_CHOICE_FIELD = ['is', 'isNot', 'isSet', 'isNotSet'];
const FOR_MULTIPLE_CHOICE_FIELD = ['contains', 'containsNot', 'isSet', 'isNotSet'];
const FOR_TEXT_FIELD = ['isSet', 'isNotSet', 'is', 'isNot', 'contains', 'containsNot', 'greaterThan', 'lessThan', 'containsField', 'containsFieldNot'];
const FOR_JEV = {
  choice: ['jevChoiceIs', 'jevChoiceIsNot'],
  score: ['jevScoreAtLeast', 'jevScoreBelow'],
  noul: ['jevLikelihoodAbove', 'jevLikelihoodBelow'],
};

export function operator(document, key) {
  return document.meta.operators.find(entry => entry.key === key) ?? null;
}

function hasOptions(document, field) {
  return fieldType(document, field.type)?.properties.includes('options') === true;
}

/** Several values at once: a multiple select, or checkboxes with more than one box. */
function takesSeveralValues(field) {
  return field.multiple === true || (field.type === 'check' && field.options.length > 1);
}

function jevQuestion(document, source) {
  const decision = document.meta.jev.decisions.find(entry => entry.uid === source.decision) ?? null;
  const question = decision?.questions.find(entry => entry.id === source.question) ?? null;
  return { decision, question };
}

/**
 * Everything a rule can read: the form's fields that carry a value, then one
 * entry per question of every Jev decision.
 */
export function sourceChoices(document) {
  const fields = allFields(document)
    .filter(({ field }) => fieldType(document, field.type)?.canBeSource === true)
    .map(({ field, page, pageIndex }) => ({
      source: { kind: 'field', id: field.id },
      label: field.label,
      group: page.title,
      pageIndex,
    }));
  const jev = !document.meta.jev.available ? [] : document.meta.jev.decisions.flatMap(decision =>
    decision.questions.map(question => ({
      source: { kind: 'jev', decision: decision.uid, question: question.id },
      label: question.label,
      group: decision.title,
      pageIndex: null,
    })),
  );
  return { fields, jev };
}

/** Everything a rule can show or hide: pages first, then the fields page by page. */
export function targetChoices(document) {
  const pages = document.pages.map(page => ({ target: { kind: 'page', id: page.id }, label: page.title, group: null }));
  const fields = allFields(document)
    .filter(({ field }) => fieldType(document, field.type)?.canBeTarget === true)
    .map(({ field, page }) => ({ target: { kind: 'field', id: field.id }, label: field.label, group: page.title }));
  return { pages, fields };
}

/** The operators that make sense for a source, limited to those the installation has. */
export function operatorsFor(document, source) {
  let keys = [];
  if (source.kind === 'jev') {
    keys = FOR_JEV[jevQuestion(document, source).question?.type] ?? [];
  } else {
    const field = findField(document, source.id)?.field;
    if (field === undefined) {
      keys = [];
    } else if (hasOptions(document, field)) {
      keys = takesSeveralValues(field) ? FOR_MULTIPLE_CHOICE_FIELD : FOR_CHOICE_FIELD;
    } else {
      keys = FOR_TEXT_FIELD;
    }
  }
  return keys.map(key => operator(document, key)).filter(entry => entry !== null);
}

/**
 * The values to choose from, or null when the value is typed. A choice field
 * offers its own options, a Jev choice question its options.
 */
export function valueChoices(document, when) {
  const needs = operator(document, when.operator)?.needs;
  if (needs === 'option') {
    return jevQuestion(document, when.source).question?.options.map(option => ({ value: option.id, label: option.label })) ?? [];
  }
  if (needs !== 'value' || when.source.kind !== 'field') {
    return null;
  }
  const field = findField(document, when.source.id)?.field;
  if (field === undefined || !hasOptions(document, field) || field.options.length === 0) {
    return null;
  }
  return field.options.map(option => ({ value: option.value === '' ? option.label : option.value, label: option.label }));
}

/** Fields another field can be compared with: every other field that carries a value. */
export function compareChoices(document, when) {
  return sourceChoices(document).fields.filter(choice => choice.source.id !== when.source.id);
}

function firstValue(document, when) {
  const needs = operator(document, when.operator)?.needs;
  if (needs === 'none' || needs === undefined) {
    return '';
  }
  const choices = valueChoices(document, when);
  if (choices !== null) {
    return choices.some(choice => choice.value === when.value) ? when.value : (choices[0]?.value ?? '');
  }
  if (needs === 'number') {
    return /^-?\d+([.,]\d+)?$/.test(String(when.value)) ? when.value : '';
  }
  return needs === 'field' ? '' : when.value;
}

/**
 * Bring a condition back into a state that can be said: after its source
 * changed, the operator may not fit any more, and after the operator changed,
 * the value may not.
 */
export function settle(document, when) {
  const fitting = operatorsFor(document, when.source);
  const settled = { ...when };
  if (!fitting.some(entry => entry.key === settled.operator)) {
    settled.operator = fitting[0]?.key ?? settled.operator;
  }
  settled.value = firstValue(document, settled);
  if (operator(document, settled.operator)?.needs !== 'field') {
    settled.compareField = null;
  } else if (settled.compareField === settled.source.id) {
    settled.compareField = null;
  }
  return settled;
}

/**
 * The condition a new rule starts with: the nearest field before the target
 * that offers choices, else the nearest field before it at all, else the
 * first field of the form. A rule that reads the answer just above the field
 * it shows is what editors build nine times out of ten.
 */
export function suggestedWhen(document, target) {
  const candidates = sourceChoices(document).fields.filter(choice => choice.source.id !== target.id);
  const fields = allFields(document);
  const position = id => fields.findIndex(entry => entry.field.id === id);
  const targetPosition = target.kind === 'field'
    ? position(target.id)
    : fields.findIndex(entry => entry.page.id === target.id);
  const before = candidates.filter(choice => position(choice.source.id) < targetPosition).reverse();
  const withChoices = before.find(choice => hasOptions(document, findField(document, choice.source.id).field));
  const source = (withChoices ?? before[0] ?? candidates[0])?.source;
  if (source === undefined) {
    return null;
  }
  return settle(document, { id: newId('when'), uid: 0, source, operator: '', value: '', compareField: null });
}

export function addRule(document, target, action = 'show') {
  const when = suggestedWhen(document, target);
  const rule = { id: newId('rule'), uid: 0, title: '', action, target, match: 'all', when: when === null ? [] : [when] };
  const next = clone(document);
  next.rules.push(rule);
  return { document: next, id: rule.id };
}

export function updateRule(document, ruleId, patch) {
  const next = clone(document);
  const rule = next.rules.find(entry => entry.id === ruleId);
  if (rule === undefined) {
    return document;
  }
  Object.assign(rule, patch);
  return next;
}

export function removeRule(document, ruleId) {
  const next = clone(document);
  next.rules = next.rules.filter(rule => rule.id !== ruleId);
  return next;
}

export function addWhen(document, ruleId) {
  const next = clone(document);
  const rule = next.rules.find(entry => entry.id === ruleId);
  const when = rule === undefined ? null : suggestedWhen(next, rule.target);
  if (when === null) {
    return document;
  }
  rule.when.push(when);
  return next;
}

/** Change one condition of a rule and settle what no longer fits. */
export function updateWhen(document, ruleId, whenId, patch) {
  const next = clone(document);
  const rule = next.rules.find(entry => entry.id === ruleId);
  const index = rule?.when.findIndex(entry => entry.id === whenId) ?? -1;
  if (index < 0) {
    return document;
  }
  rule.when[index] = settle(next, { ...rule.when[index], ...patch });
  return next;
}

export function removeWhen(document, ruleId, whenId) {
  const next = clone(document);
  const rule = next.rules.find(entry => entry.id === ruleId);
  if (rule === undefined) {
    return document;
  }
  rule.when = rule.when.filter(entry => entry.id !== whenId);
  return next;
}

/**
 * The words the sentences are made of. The interface passes its translations;
 * the defaults are the English originals. Operators are worded here and not
 * taken from the server, because how a sentence reads is the interface's job;
 * an operator this table does not know falls back to the server's label.
 */
export const WORDS = {
  show: 'Show',
  hide: 'Hide',
  page: 'form page',
  when: 'when',
  all: 'and',
  any: 'or',
  always: 'always',
  jev: 'Jev',
  deletedField: 'a deleted field',
  deletedPage: 'a deleted form page',
  noValue: '…',
  operators: {
    isSet: 'is filled in',
    isNotSet: 'is empty',
    contains: 'contains',
    containsNot: 'does not contain',
    is: 'is',
    isNot: 'is not',
    greaterThan: 'is greater than',
    lessThan: 'is less than',
    containsField: 'contains the value of',
    containsFieldNot: 'does not contain the value of',
    jevChoiceIs: 'is answered with',
    jevChoiceIsNot: 'is not answered with',
    jevScoreAtLeast: 'scores at least',
    jevScoreBelow: 'scores below',
    jevLikelihoodAbove: 'likelihood is at least',
    jevLikelihoodBelow: 'likelihood is below',
  },
};

/** How an operator reads in a sentence. */
export function operatorLabel(document, key, words = WORDS) {
  return words.operators?.[key] ?? operator(document, key)?.label ?? key;
}

/** How a source reads: a field by its label, a Jev question as "decision: question". */
export function sourceLabel(document, source, words = WORDS) {
  if (source.kind === 'jev') {
    const { decision, question } = jevQuestion(document, source);
    return decision === null || question === null
      ? { text: words.noValue, missing: true }
      : { text: `${decision.title}: ${question.label}`, missing: false };
  }
  const field = findField(document, source.id)?.field;
  return field === undefined ? { text: words.deletedField, missing: true } : { text: field.label, missing: false };
}

function labelOfTarget(document, target, words) {
  if (target.kind === 'page') {
    const page = findPage(document, target.id)?.page;
    return page === undefined ? { text: words.deletedPage, missing: true } : { text: page.title, missing: false };
  }
  const field = findField(document, target.id)?.field;
  return field === undefined ? { text: words.deletedField, missing: true } : { text: field.label, missing: false };
}

function labelOfValue(document, when, words) {
  const needs = operator(document, when.operator)?.needs;
  if (needs === 'none') {
    return null;
  }
  if (needs === 'field') {
    const field = when.compareField === null ? undefined : findField(document, when.compareField)?.field;
    return field === undefined ? { text: when.compareField === null ? words.noValue : words.deletedField, missing: true } : { text: field.label, missing: false };
  }
  const choice = valueChoices(document, when)?.find(entry => entry.value === when.value);
  const text = choice?.label ?? String(when.value ?? '');
  return text === '' ? { text: words.noValue, missing: true } : { text, missing: false };
}

/**
 * A rule as the parts of its sentence, for the interface to set in type:
 *   [{ role: 'action', text: 'Show' }, { role: 'target', text: 'Phone number' }, { role: 'word', text: 'when' }, …]
 * Parts with `missing: true` name something that is gone or not chosen yet.
 */
export function sentence(document, rule, words = WORDS) {
  const parts = [{ role: 'action', text: rule.action === 'hide' ? words.hide : words.show }];
  if (rule.target.kind === 'page') {
    parts.push({ role: 'word', text: words.page });
  }
  parts.push({ role: 'target', ...labelOfTarget(document, rule.target, words) });
  if (rule.when.length === 0) {
    parts.push({ role: 'word', text: words.always });
    return parts;
  }

  parts.push({ role: 'word', text: words.when });
  rule.when.forEach((when, index) => {
    if (index > 0) {
      parts.push({ role: 'join', text: rule.match === 'any' ? words.any : words.all });
    }
    if (when.source.kind === 'jev') {
      parts.push({ role: 'word', text: words.jev });
    }
    parts.push({ role: 'source', ...sourceLabel(document, when.source, words) });
    parts.push({ role: 'operator', text: operatorLabel(document, when.operator, words) });
    const value = labelOfValue(document, when, words);
    if (value !== null) {
      parts.push({ role: 'value', ...value });
    }
  });
  return parts;
}

export function sentenceText(document, rule, words = WORDS) {
  return sentence(document, rule, words).map(part => part.text).join(' ');
}

/** The ids of the fields a target stands for: itself, or every field of the page. */
function fieldsOfTarget(document, target) {
  if (target.kind === 'field') {
    return findField(document, target.id) === null ? [] : [target.id];
  }
  return findPage(document, target.id)?.page.fields.map(field => field.id) ?? [];
}

function fieldSources(rule) {
  return rule.when.flatMap(when => [
    ...(when.source.kind === 'field' ? [when.source.id] : []),
    ...(when.compareField === null ? [] : [when.compareField]),
  ]);
}

/**
 * Rules that show or hide each other's sources in a circle. powermail_cond
 * evaluates rules again until nothing changes and gives up at its loop limit,
 * which leaves a form that flickers or settles in the wrong state.
 */
function rulesInCycles(document) {
  // field id → the rules that hide or show it
  const actedOnBy = new Map();
  document.rules.forEach(rule => fieldsOfTarget(document, rule.target).forEach(id => {
    actedOnBy.set(id, [...(actedOnBy.get(id) ?? []), rule]);
  }));
  const dependsOn = rule => [...new Set(fieldSources(rule).flatMap(id => actedOnBy.get(id) ?? []))];

  const inCycle = new Set();
  document.rules.forEach(start => {
    const seen = new Set();
    const walk = rule => dependsOn(rule).some(next => {
      if (next === start) {
        return true;
      }
      if (seen.has(next)) {
        return false;
      }
      seen.add(next);
      return walk(next);
    });
    if (walk(start)) {
      inCycle.add(start.id);
    }
  });
  return inCycle;
}

const problem = (code, severity, kind, id, detail = {}) => ({ code, severity, at: { kind, id }, ...detail });

/**
 * What is wrong with the document, as far as it can be seen without the
 * server (section 3.4). The server checks again when it saves; this is for
 * telling the editor while they work.
 */
export function problems(document) {
  const found = [];
  const fields = allFields(document);

  if (document.form.title.trim() === '') {
    found.push(problem('title.empty', 'error', 'form', 'form'));
  }
  document.pages.forEach(page => {
    if (page.title.trim() === '') {
      found.push(problem('title.empty', 'error', 'page', page.id));
    }
  });
  const markers = new Map();
  fields.forEach(({ field }) => {
    if (field.label.trim() === '') {
      found.push(problem('title.empty', 'error', 'field', field.id));
    }
    markers.set(field.marker, [...(markers.get(field.marker) ?? []), field.id]);
    if (hasOptions(document, field) && field.options.length === 0) {
      found.push(problem('options.empty', 'error', 'field', field.id));
    }
  });
  markers.forEach(ids => {
    if (ids.length > 1) {
      ids.slice(1).forEach(id => found.push(problem('marker.duplicate', 'error', 'field', id)));
    }
  });
  const lastPage = document.pages.at(-1);
  if (lastPage !== undefined && !lastPage.fields.some(field => field.type === 'submit')) {
    found.push(problem('submit.missing', 'warning', 'page', lastPage.id));
  }
  if (!fields.some(({ field }) => field.senderEmail)) {
    found.push(problem('sender.missing', 'warning', 'form', 'form'));
  }

  const pageOf = id => fields.find(entry => entry.field.id === id)?.pageIndex ?? -1;
  const cycles = rulesInCycles(document);
  document.rules.forEach(rule => {
    const targetFields = fieldsOfTarget(document, rule.target);
    const targetExists = rule.target.kind === 'page' ? findPage(document, rule.target.id) !== null : targetFields.length > 0;
    if (!targetExists) {
      found.push(problem('rule.target.missing', 'error', 'rule', rule.id));
    }
    const targetPage = rule.target.kind === 'page' ? (findPage(document, rule.target.id)?.pageIndex ?? -1) : pageOf(rule.target.id);

    rule.when.forEach(when => {
      const needs = operator(document, when.operator)?.needs;
      if (when.source.kind === 'jev') {
        const { question } = jevQuestion(document, when.source);
        if (!document.meta.jev.available) {
          found.push(problem('jev.unavailable', 'error', 'when', when.id));
        } else if (question === null) {
          found.push(problem('rule.source.missing', 'error', 'when', when.id));
        }
      } else if (findField(document, when.source.id) === null) {
        found.push(problem('rule.source.missing', 'error', 'when', when.id));
      } else {
        if (targetFields.includes(when.source.id)) {
          found.push(problem('rule.self', 'error', 'when', when.id));
        } else if (targetExists && pageOf(when.source.id) > targetPage) {
          found.push(problem('rule.later', 'warning', 'when', when.id));
        }
      }

      if (needs === 'field') {
        if (when.compareField === null || findField(document, when.compareField) === null) {
          found.push(problem('rule.value.missing', 'error', 'when', when.id));
        }
      } else if (needs !== 'none' && needs !== undefined && String(when.value ?? '').trim() === '') {
        found.push(problem('rule.value.missing', 'error', 'when', when.id));
      } else if (needs === 'number' && !/^-?\d+([.,]\d+)?$/.test(String(when.value).trim())) {
        found.push(problem('rule.value.missing', 'error', 'when', when.id));
      }
    });

    if (cycles.has(rule.id)) {
      found.push(problem('rule.cycle', 'error', 'rule', rule.id));
    }
  });

  // Two rules on one target that pull in opposite directions: which one wins
  // depends on the order powermail_cond happens to evaluate them in.
  const byTarget = new Map();
  document.rules.forEach(rule => {
    const key = `${rule.target.kind}:${rule.target.id}`;
    byTarget.set(key, [...(byTarget.get(key) ?? []), rule]);
  });
  byTarget.forEach(group => {
    if (group.some(rule => rule.action === 'show') && group.some(rule => rule.action === 'hide')) {
      group.forEach(rule => found.push(problem('rule.conflict', 'warning', 'rule', rule.id)));
    }
  });

  return found;
}

/**
 * The Jev decisions a form asks and how: by how many rules, and whether one
 * of them chooses the receiver. A decision that no longer exists has no title.
 */
export function jevUse(document) {
  const use = new Map();
  const entry = uid => {
    if (!use.has(uid)) {
      const decision = document.meta.jev.decisions.find(candidate => candidate.uid === uid);
      use.set(uid, { uid, title: decision?.title ?? null, rules: 0, routing: false });
    }
    return use.get(uid);
  };
  document.rules.forEach(rule => {
    const asked = rule.when.filter(when => when.source.kind === 'jev').map(when => when.source.decision);
    new Set(asked).forEach(uid => { entry(uid).rules += 1; });
  });
  const routing = document.delivery?.routing?.decision ?? 0;
  if (routing > 0) {
    entry(routing).routing = true;
  }
  return [...use.values()];
}

/** The rules that act on a field or page, for the marker in the outline. */
export function rulesFor(document, target) {
  return document.rules.filter(rule => rule.target.kind === target.kind && rule.target.id === target.id);
}
