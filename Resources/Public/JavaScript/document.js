/**
 * Operations on a FormDocument (docs/plans/2026-12-04-form-studio-spec.md, section 3.2).
 *
 * Pure functions: each returns a new document and leaves the one it was given
 * untouched, so the editor can keep earlier documents as its undo history.
 * Nothing in here knows about the DOM or about TYPO3.
 */

let counter = 0;

/** A client id for a record that has not been saved yet. */
export function newId(kind) {
  counter += 1;
  return `new-${kind}-${Date.now().toString(36)}-${counter}`;
}

export function clone(document) {
  return structuredClone(document);
}

/** Every field with where it sits. */
export function allFields(document) {
  return document.pages.flatMap((page, pageIndex) =>
    page.fields.map((field, fieldIndex) => ({ field, page, pageIndex, fieldIndex })),
  );
}

export function findField(document, id) {
  return allFields(document).find(entry => entry.field.id === id) ?? null;
}

export function findPage(document, id) {
  const pageIndex = document.pages.findIndex(page => page.id === id);
  return pageIndex < 0 ? null : { page: document.pages[pageIndex], pageIndex };
}

export function fieldType(document, type) {
  return document.meta.fieldTypes.find(entry => entry.type === type) ?? null;
}

const TRANSLITERATION = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', æ: 'ae', ø: 'o', å: 'a', œ: 'oe' };

/**
 * The variable name Powermail knows a field by: lower-case letters, digits
 * and underscores, starting with a letter, unique in the form. The server has
 * the last word (Powermail checks markers when it saves); this is so the
 * editor can show the name before saving.
 */
export function markerFromLabel(label, taken = []) {
  let marker = String(label)
    .toLowerCase()
    .replace(/[äöüßæøåœ]/g, character => TRANSLITERATION[character])
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (marker === '' || !/^[a-z]/.test(marker)) {
    marker = `field${marker === '' ? '' : `_${marker}`}`;
  }

  const used = new Set(taken);
  if (!used.has(marker)) {
    return marker;
  }
  for (let number = 2; ; number += 1) {
    const candidate = `${marker}_${String(number).padStart(2, '0')}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
}

function markersExcept(document, fieldId) {
  return allFields(document)
    .filter(entry => entry.field.id !== fieldId)
    .map(entry => entry.field.marker);
}

function blankField(document, type, label) {
  return {
    id: newId('field'),
    uid: 0,
    type,
    label,
    marker: markerFromLabel(label, markersExcept(document, null)),
    markerLocked: false,
    required: false,
    requiredText: '',
    validation: '',
    validationValue: '',
    placeholder: '',
    prefill: '',
    description: '',
    options: [],
    multiple: false,
    css: '',
    text: '',
    senderEmail: false,
    senderName: false,
    autocomplete: '',
    extra: {},
  };
}

function clamp(index, length) {
  return Math.max(0, Math.min(index ?? length, length));
}

export function addPage(document, title, index) {
  const next = clone(document);
  const page = { id: newId('page'), uid: 0, title, css: '', fields: [] };
  next.pages.splice(clamp(index, next.pages.length), 0, page);
  return { document: next, id: page.id };
}

/**
 * Add a field of a type. Choice fields start with two options, because a
 * select without options cannot be saved and an editor should not have to
 * find that out from an error.
 */
export function addField(document, pageId, type, label, index, optionLabels = []) {
  const next = clone(document);
  const target = findPage(next, pageId);
  if (target === null || fieldType(next, type) === null) {
    return { document, id: null };
  }
  const field = blankField(next, type, label);
  if (fieldType(next, type).properties.includes('options')) {
    field.options = optionLabels.map(optionLabel => ({
      label: optionLabel,
      value: markerFromLabel(optionLabel),
      selected: false,
    }));
  }
  target.page.fields.splice(clamp(index, target.page.fields.length), 0, field);
  return { document: next, id: field.id };
}

/** Change properties of a field. The marker follows the label until it is locked. */
export function updateField(document, fieldId, patch) {
  const next = clone(document);
  const entry = findField(next, fieldId);
  if (entry === null) {
    return document;
  }
  Object.assign(entry.field, patch);
  if ('marker' in patch) {
    entry.field.markerLocked = true;
  } else if ('label' in patch && !entry.field.markerLocked && entry.field.uid === 0) {
    // Only a field that was never saved follows its label: mails, exports and
    // templates refer to a saved field by its marker.
    entry.field.marker = markerFromLabel(entry.field.label, markersExcept(next, fieldId));
  }
  return next;
}

export function updatePage(document, pageId, patch) {
  const next = clone(document);
  const target = findPage(next, pageId);
  if (target === null) {
    return document;
  }
  Object.assign(target.page, patch);
  return next;
}

export function updateForm(document, patch) {
  const next = clone(document);
  Object.assign(next.form, patch);
  return next;
}

/** Move a field to a position on a page; `index` counts in the page as it is after the field left it. */
export function moveField(document, fieldId, toPageId, index) {
  const next = clone(document);
  const entry = findField(next, fieldId);
  const target = findPage(next, toPageId);
  if (entry === null || target === null) {
    return document;
  }
  entry.page.fields.splice(entry.fieldIndex, 1);
  target.page.fields.splice(clamp(index, target.page.fields.length), 0, entry.field);
  return next;
}

export function movePage(document, pageId, index) {
  const next = clone(document);
  const target = findPage(next, pageId);
  if (target === null) {
    return document;
  }
  next.pages.splice(target.pageIndex, 1);
  next.pages.splice(clamp(index, next.pages.length), 0, target.page);
  return next;
}

/** One step up or down for the keyboard: across the edge of a page it lands on the neighbouring page. */
export function stepField(document, fieldId, direction) {
  const entry = findField(document, fieldId);
  if (entry === null) {
    return document;
  }
  const { page, pageIndex, fieldIndex } = entry;
  const to = fieldIndex + direction;
  if (to >= 0 && to < page.fields.length) {
    return moveField(document, fieldId, page.id, to);
  }
  const neighbour = document.pages[pageIndex + direction];
  if (neighbour === undefined) {
    return document;
  }
  return moveField(document, fieldId, neighbour.id, direction > 0 ? 0 : neighbour.fields.length);
}

/**
 * Remove a field. Rules that mention it are kept: the editor shows them as
 * broken so the author decides what they should become, instead of losing a
 * rule without noticing.
 */
export function removeField(document, fieldId) {
  const next = clone(document);
  const entry = findField(next, fieldId);
  if (entry === null) {
    return document;
  }
  entry.page.fields.splice(entry.fieldIndex, 1);
  return next;
}

export function removePage(document, pageId) {
  const next = clone(document);
  const target = findPage(next, pageId);
  if (target === null || next.pages.length === 1) {
    return document;
  }
  next.pages.splice(target.pageIndex, 1);
  return next;
}

/** Which rules read or act on a field or page (client ids). */
export function rulesTouching(document, id) {
  return document.rules.filter(rule =>
    rule.target.id === id
    || rule.when.some(when => (when.source.kind === 'field' && when.source.id === id) || when.compareField === id),
  );
}

/**
 * The pages that show a form. The server lists one entry per plugin, so a
 * page with the form in four languages arrives four times; an editor thinks
 * of it as one page.
 */
export function pagesOf(usage) {
  const pages = new Map();
  (usage ?? []).forEach(entry => {
    const page = pages.get(entry.page) ?? { page: entry.page, title: entry.pageTitle, plugins: 0, languages: new Set(), hidden: true };
    page.plugins += 1;
    page.languages.add(entry.language ?? 0);
    // The default language names the page; a translated title only when there is no other.
    if ((entry.language ?? 0) === 0) {
      page.title = entry.pageTitle;
    }
    page.hidden = page.hidden && entry.hidden === true;
    pages.set(entry.page, page);
  });
  return [...pages.values()].map(page => ({ ...page, languages: page.languages.size }));
}

/**
 * The same for a line of text: pages that share a title become one entry with
 * a count. A lab with one "Element Library" folder per site would otherwise
 * read "Element Library, Element Library, Element Library".
 */
export function placesOf(usage) {
  const places = new Map();
  pagesOf(usage).forEach(page => {
    const place = places.get(page.title) ?? { title: page.title, page: page.page, pages: 0, languages: 0 };
    place.pages += 1;
    place.languages = Math.max(place.languages, page.languages);
    places.set(page.title, place);
  });
  return [...places.values()];
}

/**
 * The pages of the site that show a form, one entry each, for the lists of links: the title in the
 * default language, the path of its ancestors (four pages called "Element Library" are told apart by
 * it), the languages the form is shown in there, whether the user may open the page, and the page's
 * address in the frontend (the default language's, else the first).
 */
export function sitePagesOf(usage) {
  const pages = new Map();
  (usage ?? []).forEach(entry => {
    const page = pages.get(entry.page) ?? { page: entry.page, title: entry.pageTitle, path: entry.path ?? [], access: false, url: '', languages: [], languageIds: [], steps: false, hidden: true };
    if ((entry.language ?? 0) === 0) {
      page.title = entry.pageTitle;
      page.url = entry.url ?? page.url;
    } else if (page.url === '') {
      page.url = entry.url ?? '';
    }
    page.access = page.access || entry.access === true;
    page.steps = page.steps || entry.steps === true;
    page.hidden = page.hidden && entry.hidden === true;
    if (!page.languageIds.includes(entry.language ?? 0)) {
      page.languageIds.push(entry.language ?? 0);
      page.languages.push({ id: entry.language ?? 0, title: entry.languageTitle ?? '' });
    }
    pages.set(entry.page, page);
  });
  return [...pages.values()].map(({ languageIds, languages, ...page }) => ({
    ...page,
    languages: languages.sort((a, b) => a.id - b.id).map(language => language.title).filter(title => title !== ''),
  }));
}

/** Whether two documents differ in what would be saved (`meta` and `hash` are not saved). */
export function isChanged(a, b) {
  const saved = document => JSON.stringify([document.form.title, document.form.hidden, document.form.note, document.form.css, document.pages, document.rules, document.delivery]);
  return saved(a) !== saved(b);
}
