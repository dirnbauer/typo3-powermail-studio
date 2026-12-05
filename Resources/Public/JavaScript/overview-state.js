/**
 * What the overview shows, as pure functions: the filters and their counts,
 * search, sorting, and the state in the address (`?filter=unused&q=…&sort=mails&dir=desc`),
 * so a reload and the DocHeader's shortcut keep it. No DOM, no TYPO3: tested with `node --test`.
 */

/** The filters, in the order of the button group. */
export const FILTERS = ['all', 'used', 'unused', 'hidden'];

/** The columns that sort, and the direction a first click gives them. */
export const SORTS = { name: 'asc', mails: 'desc', changed: 'desc' };

export const DEFAULT_STATE = Object.freeze({ q: '', filter: 'all', sort: 'name', dir: 'asc' });

const matches = {
  all: () => true,
  used: form => form.usage.length > 0,
  unused: form => form.usage.length === 0,
  hidden: form => form.hidden,
};

/** The state from a query string or URLSearchParams; anything unknown falls back to the default. */
export function readState(search) {
  const params = search instanceof URLSearchParams ? search : new URLSearchParams(search ?? '');
  const filter = params.get('filter') ?? '';
  const sort = params.get('sort') ?? '';
  const dir = params.get('dir') ?? '';
  const known = Object.hasOwn(SORTS, sort) ? sort : DEFAULT_STATE.sort;
  return {
    q: (params.get('q') ?? '').slice(0, 200),
    filter: FILTERS.includes(filter) ? filter : DEFAULT_STATE.filter,
    sort: known,
    dir: dir === 'asc' || dir === 'desc' ? dir : (known === sort ? SORTS[known] : DEFAULT_STATE.dir),
  };
}

/**
 * The address with the state in it. Defaults are left out, other parameters
 * (the module's `site`, TYPO3's `token`) are kept as they are.
 */
export function writeState(href, state) {
  const url = new URL(href);
  const q = state.q.trim();
  const set = (key, value, fallback) => (value === fallback || value === '' ? url.searchParams.delete(key) : url.searchParams.set(key, value));
  set('q', q, '');
  set('filter', state.filter, DEFAULT_STATE.filter);
  set('sort', state.sort, DEFAULT_STATE.sort);
  // A direction is only worth keeping when it is not the one the column starts with.
  set('dir', state.dir, SORTS[state.sort] ?? DEFAULT_STATE.dir);
  return url.toString();
}

/** How many forms each filter shows. */
export function counts(forms) {
  return Object.fromEntries(FILTERS.map(filter => [filter, forms.filter(matches[filter]).length]));
}

/** The filters worth a button: "All" always, the others when they show something. */
export function offeredFilters(forms) {
  const count = counts(forms);
  return FILTERS.filter(filter => filter === 'all' || count[filter] > 0).map(filter => ({ filter, count: count[filter] }));
}

/** The next state after a click on a column header: the same column turns round, another starts in its own direction. */
export function sortBy(state, column) {
  if (state.sort === column) {
    return { ...state, dir: state.dir === 'asc' ? 'desc' : 'asc' };
  }
  return { ...state, sort: column, dir: SORTS[column] ?? 'asc' };
}

/** The forms to show: filtered, searched (name, case and accents ignored) and sorted. */
export function visibleForms(forms, state, locale = 'en') {
  const fold = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase(locale);
  const needle = fold(state.q.trim());
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  const byName = (a, b) => collator.compare(a.title, b.title);
  const compare = {
    name: byName,
    mails: (a, b) => (a.mails.count - b.mails.count) || (a.mails.last - b.mails.last),
    changed: (a, b) => a.changed - b.changed,
  }[state.sort] ?? byName;
  const direction = state.dir === 'desc' ? -1 : 1;
  // Ties are named A to Z, whichever way the column runs.
  return forms
    .filter(matches[state.filter] ?? matches.all)
    .filter(form => needle === '' || fold(form.title).includes(needle))
    .sort((a, b) => (direction * compare(a, b)) || byName(a, b));
}

/**
 * The folder most forms of the site are kept in. A form elsewhere says where
 * it is; a form in this folder needs no word about it.
 */
export function usualFolder(forms) {
  const tally = new Map();
  forms.forEach(form => {
    const pid = form.location?.pid ?? form.pid;
    tally.set(pid, (tally.get(pid) ?? 0) + 1);
  });
  let best = null;
  let most = 0;
  tally.forEach((count, pid) => {
    if (count > most) {
      best = pid;
      most = count;
    }
  });
  return best;
}

/** The site's mail defaults as one flat object, from the `settings` of the list or a document's `meta.defaults`. */
export function mailDefaults(source) {
  if (source === null || source === undefined) {
    return { senderName: '', senderEmail: '', receiverEmail: '', receiverSubject: '' };
  }
  if ('sender' in source || 'receiver' in source) {
    return {
      senderName: source.sender?.name ?? '',
      senderEmail: source.sender?.email ?? '',
      receiverEmail: source.receiver?.email ?? '',
      receiverSubject: source.receiver?.subject ?? '',
    };
  }
  return {
    senderName: source.senderName ?? '',
    senderEmail: source.senderEmail ?? '',
    receiverEmail: source.receiverEmail ?? '',
    receiverSubject: source.receiverSubject ?? '',
  };
}

/** What is missing for mail to go out: `sender`, `receiver`, both or none. */
export function missingDefaults(defaults) {
  return [defaults.senderEmail === '' ? 'sender' : '', defaults.receiverEmail === '' ? 'receiver' : ''].filter(Boolean);
}
