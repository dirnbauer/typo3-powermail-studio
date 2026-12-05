import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as doc from '../../Resources/Public/JavaScript/document.js';
import * as rules from '../../Resources/Public/JavaScript/rules.js';

const fixture = () => JSON.parse(readFileSync(new URL('../Fixtures/form-document.support.json', import.meta.url), 'utf8'));
const codes = document => rules.problems(document).map(problem => `${problem.code}@${problem.at.id}`);
const keys = operators => operators.map(operator => operator.key);

test('the fixture reads as three sentences', () => {
  const document = fixture();
  assert.deepEqual(document.rules.map(rule => rules.sentenceText(document, rule)), [
    'Show Invoice number when Topic is Billing',
    'Show Phone number when Call me back is filled in',
    'Show Urgent callback slot when Jev Support triage: Urgency is answered with High or Jev Support triage: Frustration scores at least 0.8',
  ]);
});

test('a page target, hide and "any" read as such', () => {
  let document = fixture();
  document = rules.updateRule(document, 'rule-77', { action: 'hide', target: { kind: 'page', id: 'page-3002' } });
  assert.equal(rules.sentenceText(document, document.rules[0]), 'Hide form page Details when Topic is Billing');
});

test('a rule without conditions says so, and parts that are gone are marked', () => {
  let document = fixture();
  document = rules.removeWhen(document, 'rule-78', 'when-202');
  assert.equal(rules.sentenceText(document, document.rules[1]), 'Show Phone number always');

  document = doc.removeField(fixture(), 'field-9003');
  const parts = rules.sentence(document, document.rules[0]);
  assert.deepEqual(parts.find(part => part.role === 'source'), { role: 'source', text: 'a deleted field', missing: true });
});

test('the operators offered fit the source', () => {
  const document = fixture();
  // Dropdown: its options are the values.
  assert.deepEqual(keys(rules.operatorsFor(document, { kind: 'field', id: 'field-9003' })), ['is', 'isNot', 'isSet', 'isNotSet']);
  // One checkbox: still a single value.
  assert.deepEqual(keys(rules.operatorsFor(document, { kind: 'field', id: 'field-9005' })), ['is', 'isNot', 'isSet', 'isNotSet']);
  // Text: everything that compares a value or another field.
  assert.deepEqual(keys(rules.operatorsFor(document, { kind: 'field', id: 'field-9001' })).slice(0, 4), ['isSet', 'isNotSet', 'is', 'isNot']);
  assert.ok(keys(rules.operatorsFor(document, { kind: 'field', id: 'field-9001' })).includes('containsField'));
  // Jev: by the type of the question.
  assert.deepEqual(keys(rules.operatorsFor(document, { kind: 'jev', decision: 293, question: 'urgency' })), ['jevChoiceIs', 'jevChoiceIsNot']);
  assert.deepEqual(keys(rules.operatorsFor(document, { kind: 'jev', decision: 293, question: 'frustration' })), ['jevScoreAtLeast', 'jevScoreBelow']);
  assert.deepEqual(keys(rules.operatorsFor(document, { kind: 'jev', decision: 293, question: 'is_complaint' })), ['jevLikelihoodAbove', 'jevLikelihoodBelow']);
  assert.deepEqual(rules.operatorsFor(document, { kind: 'field', id: 'gone' }), []);
});

test('several checkboxes or a multiple select compare with "contains"', () => {
  let document = fixture();
  document = doc.updateField(document, 'field-9005', { options: [{ label: 'Morning', value: 'am', selected: false }, { label: 'Afternoon', value: 'pm', selected: false }] });
  assert.deepEqual(keys(rules.operatorsFor(document, { kind: 'field', id: 'field-9005' })), ['contains', 'containsNot', 'isSet', 'isNotSet']);
  document = doc.updateField(document, 'field-9003', { multiple: true });
  assert.deepEqual(keys(rules.operatorsFor(document, { kind: 'field', id: 'field-9003' }))[0], 'contains');
});

test('an operator the installation does not have is not offered', () => {
  const document = fixture();
  document.meta.operators = document.meta.operators.filter(entry => entry.group !== 'field');
  assert.ok(!keys(rules.operatorsFor(document, { kind: 'field', id: 'field-9001' })).includes('containsField'));
});

test('values come from the source field or the Jev question, or are typed', () => {
  const document = fixture();
  assert.deepEqual(rules.valueChoices(document, document.rules[0].when[0]).map(choice => choice.label), ['Billing', 'Technical problem', 'Something else']);
  assert.deepEqual(rules.valueChoices(document, document.rules[2].when[0]).map(choice => choice.value), ['low', 'normal', 'high']);
  // "is filled in" takes no value, a score takes a typed number.
  assert.equal(rules.valueChoices(document, document.rules[1].when[0]), null);
  assert.equal(rules.valueChoices(document, document.rules[2].when[1]), null);
});

test('changing the source settles operator and value', () => {
  let document = fixture();
  // Topic is Billing → Name: "is" still fits, the option value stays as typed text.
  document = rules.updateWhen(document, 'rule-77', 'when-201', { source: { kind: 'field', id: 'field-9001' } });
  assert.equal(document.rules[0].when[0].operator, 'is');

  // → a Jev choice question: operator and value move to what that question offers.
  document = rules.updateWhen(document, 'rule-77', 'when-201', { source: { kind: 'jev', decision: 293, question: 'urgency' } });
  assert.deepEqual([document.rules[0].when[0].operator, document.rules[0].when[0].value], ['jevChoiceIs', 'low']);

  // → a score question: a number is needed, the option id is not one.
  document = rules.updateWhen(document, 'rule-77', 'when-201', { source: { kind: 'jev', decision: 293, question: 'frustration' } });
  assert.deepEqual([document.rules[0].when[0].operator, document.rules[0].when[0].value], ['jevScoreAtLeast', '']);

  // → back to the dropdown: first option.
  document = rules.updateWhen(document, 'rule-77', 'when-201', { source: { kind: 'field', id: 'field-9003' } });
  assert.deepEqual([document.rules[0].when[0].operator, document.rules[0].when[0].value], ['is', 'billing']);

  // "is filled in" drops the value; comparing with a field drops it too and never compares a field with itself.
  document = rules.updateWhen(document, 'rule-77', 'when-201', { operator: 'isSet' });
  assert.equal(document.rules[0].when[0].value, '');
  document = rules.updateWhen(document, 'rule-77', 'when-201', { source: { kind: 'field', id: 'field-9001' }, operator: 'containsField', compareField: 'field-9001' });
  assert.equal(document.rules[0].when[0].compareField, null);
});

test('a new rule starts from the nearest choice above its target', () => {
  const start = fixture();
  // Phone number sits below "Call me back" (checkbox) and "Topic" (dropdown): the nearest wins.
  let { document, id } = rules.addRule(start, { kind: 'field', id: 'field-9006' });
  let rule = document.rules.find(entry => entry.id === id);
  assert.deepEqual(rule.when[0].source, { kind: 'field', id: 'field-9005' });
  assert.equal(rules.sentenceText(document, rule), 'Show Phone number when Call me back is Yes, please call me');

  // A page target looks above the page's first field.
  ({ document, id } = rules.addRule(start, { kind: 'page', id: 'page-3002' }, 'hide'));
  rule = document.rules.find(entry => entry.id === id);
  assert.equal(rules.sentenceText(document, rule), 'Hide form page Details when Call me back is Yes, please call me');

  // Nothing above the first field: the first other field that carries a value.
  ({ document, id } = rules.addRule(start, { kind: 'field', id: 'field-9001' }));
  assert.deepEqual(document.rules.find(entry => entry.id === id).when[0].source, { kind: 'field', id: 'field-9002' });
});

test('targets and sources are offered by what the field types allow', () => {
  const document = fixture();
  const { pages, fields } = rules.targetChoices(document);
  assert.deepEqual(pages.map(choice => choice.label), ['Your request', 'Details']);
  assert.ok(fields.some(choice => choice.label === 'Send request'));

  const sources = rules.sourceChoices(document);
  // A submit button carries no value.
  assert.ok(!sources.fields.some(choice => choice.label === 'Send request'));
  assert.deepEqual(sources.jev.map(choice => `${choice.group}: ${choice.label}`), ['Support triage: Urgency', 'Support triage: Frustration', 'Support triage: Is a complaint']);

  document.meta.jev.available = false;
  assert.deepEqual(rules.sourceChoices(document).jev, []);
});

test('the fixture has no problems', () => {
  assert.deepEqual(codes(fixture()), []);
});

test('names, markers, options, submit and sender are checked', () => {
  let document = fixture();
  document = doc.updateForm(document, { title: ' ' });
  document = doc.updatePage(document, 'page-3002', { title: '' });
  document = doc.updateField(document, 'field-9001', { label: '' });
  document = doc.updateField(document, 'field-9004', { marker: 'email' });
  document = doc.updateField(document, 'field-9003', { options: [] });
  document = doc.updateField(document, 'field-9002', { senderEmail: false });
  document = doc.removeField(document, 'field-9009');
  assert.deepEqual(codes(document).sort(), [
    'marker.duplicate@field-9004',
    'options.empty@field-9003',
    // "Topic is Billing" lost its options: "billing" is still a value, so the rule itself stands.
    'sender.missing@form',
    'submit.missing@page-3002',
    'title.empty@field-9001',
    'title.empty@form',
    'title.empty@page-3002',
  ]);
});

test('rules that lost their target, source or value are errors', () => {
  let document = doc.removeField(fixture(), 'field-9003');
  assert.deepEqual(codes(document), ['rule.source.missing@when-201']);

  document = doc.removeField(fixture(), 'field-9004');
  assert.deepEqual(codes(document), ['rule.target.missing@rule-77']);

  document = rules.updateWhen(fixture(), 'rule-79', 'when-204', { value: 'high' });
  // settle() empties a value that is no number, and an empty number is missing.
  assert.deepEqual(codes(document), ['rule.value.missing@when-204']);

  document = rules.updateWhen(fixture(), 'rule-77', 'when-201', { source: { kind: 'field', id: 'field-9001' }, operator: 'containsField' });
  assert.deepEqual(codes(document), ['rule.value.missing@when-201']);
});

test('a rule that reads what it shows, or a field on a later page, is reported', () => {
  let document = rules.updateWhen(fixture(), 'rule-77', 'when-201', { source: { kind: 'field', id: 'field-9004' } });
  assert.ok(codes(document).includes('rule.self@when-201'));

  // A page that is hidden by one of its own fields.
  document = rules.updateRule(fixture(), 'rule-77', { target: { kind: 'page', id: 'page-3001' } });
  assert.ok(codes(document).includes('rule.self@when-201'));

  // Page 1 field shown by an answer of page 2: the visitor has not given it yet.
  document = rules.updateWhen(fixture(), 'rule-77', 'when-201', { source: { kind: 'field', id: 'field-9007' } });
  assert.deepEqual(rules.problems(document).map(problem => [problem.code, problem.severity]), [['rule.later', 'warning']]);
});

test('opposite rules on one target are a conflict', () => {
  const { document } = rules.addRule(fixture(), { kind: 'field', id: 'field-9006' }, 'hide');
  const conflicts = rules.problems(document).filter(problem => problem.code === 'rule.conflict');
  assert.deepEqual(conflicts.map(problem => problem.severity), ['warning', 'warning']);
  assert.ok(conflicts.some(problem => problem.at.id === 'rule-78'));
});

test('rules that depend on each other in a circle are an error', () => {
  // Invoice number is shown by Topic (rule-77). Make Topic depend on Invoice number.
  let { document, id } = rules.addRule(fixture(), { kind: 'field', id: 'field-9003' });
  const whenId = document.rules.find(rule => rule.id === id).when[0].id;
  document = rules.updateWhen(document, id, whenId, { source: { kind: 'field', id: 'field-9004' } });
  const cycle = rules.problems(document).filter(problem => problem.code === 'rule.cycle').map(problem => problem.at.id).sort();
  assert.deepEqual(cycle, ['rule-77', id].sort());

  // A chain is no circle.
  ({ document, id } = rules.addRule(fixture(), { kind: 'field', id: 'field-9008' }));
  assert.equal(rules.problems(document).filter(problem => problem.code === 'rule.cycle').length, 0);
});

test('Jev rules without webcon_jev are an error, and a removed question is a missing source', () => {
  let document = fixture();
  document.meta.jev.available = false;
  assert.deepEqual(codes(document), ['jev.unavailable@when-203', 'jev.unavailable@when-204']);

  document = fixture();
  document.meta.jev.decisions[0].questions = document.meta.jev.decisions[0].questions.filter(question => question.id !== 'urgency');
  assert.deepEqual(codes(document), ['rule.source.missing@when-203']);
});

test('the outline can ask which rules act on a field', () => {
  const document = fixture();
  assert.deepEqual(rules.rulesFor(document, { kind: 'field', id: 'field-9006' }).map(rule => rule.id), ['rule-78']);
  assert.deepEqual(rules.rulesFor(document, { kind: 'page', id: 'page-3002' }), []);
});

test('the decisions a form asks are counted once per rule, and routing is named', () => {
  const start = fixture();
  assert.deepEqual(rules.jevUse(start), [{ uid: 293, title: 'Support triage', rules: 1, routing: false }]);

  const routed = fixture();
  routed.delivery.routing = { decision: 293, question: 'urgency' };
  assert.deepEqual(rules.jevUse(routed), [{ uid: 293, title: 'Support triage', rules: 1, routing: true }]);

  // A decision that was deleted in Jev's module is still named, so its rule can be found.
  const gone = fixture();
  gone.delivery.routing = { decision: 77, question: 'team' };
  assert.deepEqual(rules.jevUse(gone).at(-1), { uid: 77, title: null, rules: 0, routing: true });

  assert.deepEqual(rules.jevUse({ ...fixture(), rules: [] }), []);
});
