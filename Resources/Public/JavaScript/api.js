/**
 * The server, as the interface sees it (docs/plans/2026-12-04-form-studio-spec.md, section 3.1).
 *
 * `createApi(urls)` takes the AJAX URLs the module hands out, keyed by route
 * name, and returns one function per endpoint. A response that is not 2xx
 * becomes an ApiError that carries what the server sent with it: the current
 * document on a conflict, the usage when a form is still in use, the user who
 * holds a lock.
 */

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message ?? `Request failed (${status})`);
    this.name = 'ApiError';
    this.status = status;
    this.code = body?.error?.code ?? 'unknown';
    this.field = body?.error?.field ?? null;
    /** 409 on save: what the form looks like now. */
    this.document = body?.document ?? null;
    /** 409 on delete: the pages that still show the form. */
    this.usage = body?.usage ?? null;
    /** 423: who is editing the record. */
    this.lockedBy = body?.lockedBy ?? null;
    /** 400 on save: what is wrong with the document. */
    this.problems = body?.problems ?? null;
    /** 400 on settings: what is wrong with which setting, `{ 'sender.email': '…' }`. */
    this.fields = body?.fields ?? null;
  }

  /** Someone else changed the form since it was loaded. */
  get isConflict() {
    return this.status === 409 && this.document !== null;
  }

  /** The form is shown on pages and the request did not confirm that. */
  get isInUse() {
    return this.status === 409 && this.usage !== null;
  }

  get isLocked() {
    return this.status === 423;
  }
}

export const ROUTES = ['list', 'get', 'save', 'create', 'duplicate', 'rename', 'visibility', 'delete', 'validate', 'settings_save', 'renew', 'release'];

export function createApi(urls, fetchImplementation = globalThis.fetch.bind(globalThis)) {
  const url = (route, query = {}) => {
    const base = urls[`powermail_studio_${route}`];
    if (base === undefined) {
      throw new Error(`No URL for route powermail_studio_${route}`);
    }
    const target = new URL(base, globalThis.location?.href ?? 'http://localhost/');
    Object.entries(query).forEach(([key, value]) => target.searchParams.set(key, String(value)));
    return target.toString();
  };

  const answer = async response => {
    let body = null;
    try {
      body = await response.json();
    } catch {
      // An HTML error page or an empty body: the status has to do.
    }
    if (!response.ok) {
      throw new ApiError(response.status, body);
    }
    return body;
  };

  const get = (route, query) => fetchImplementation(url(route, query), {
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
  }).then(answer);

  const post = (route, body, query) => fetchImplementation(url(route, query), {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  }).then(answer);

  return {
    list: site => get('list', { site }),
    get: form => get('get', { form }),
    /** Saves only if the form still is what `baseHash` was made from. */
    save: (document, baseHash) => post('save', document, { baseHash }),
    create: (site, title, template) => post('create', { site, title, template }),
    duplicate: (form, title) => post('duplicate', { form, title }),
    rename: (form, title) => post('rename', { form, title }),
    setVisibility: (form, hidden) => post('visibility', { form, hidden }),
    remove: (form, confirmUsage = false) => post('delete', { form, confirmUsage }),
    validate: document => post('validate', document),
    saveSettings: (site, settings) => post('settings_save', { site, settings }),
    /** The editor is still open: keep the form's lock. */
    renew: form => post('renew', { form }),
    /**
     * The editor is left: release the lock. Sent with sendBeacon (or a keep-alive fetch), because the
     * page is going away; nobody waits for the answer, and a missed release expires as before.
     */
    release: form => {
      const target = url('release');
      const body = JSON.stringify({ form });
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
        && navigator.sendBeacon(target, new Blob([body], { type: 'application/json' }))) {
        return true;
      }
      fetchImplementation(target, { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body }).catch(() => {});
      return false;
    },
  };
}
