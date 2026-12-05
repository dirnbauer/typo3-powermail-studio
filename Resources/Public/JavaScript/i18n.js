/**
 * The interface's words in the backend user's language.
 *
 * Every element keeps its English words as defaults (`LABELS`, `WORDS`), so it
 * works without TYPO3 (the design harness, `node --test`). In the backend the
 * app loads TYPO3's label provider for this extension's language domain,
 *
 *   import labels from '~labels/powermail_studio.interface';
 *
 * (Resources/Private/Language/interface.xlf and de.interface.xlf, read by the
 * core like every other label file), and `localize()` takes each word from
 * there: `overview.newForm`, `editor.tabs.build`, …
 *
 * A word with values in it is an ICU message ("{count, plural, one {1 rule}
 * other {# rules}}"), declared with `icu(message, ...names)`: called with the
 * values in that order, it renders the translation through the label provider
 * (TYPO3 formats ICU messages with intl-messageformat), or the English default
 * through `format()` below when there is no provider.
 */

let provider = null;

/** The label provider of `~labels/powermail_studio.interface`; null leaves the English defaults. */
export function useLabels(labels) {
  provider = labels ?? null;
}

/** A word with named values: `icu('Edit “{title}”', 'title')` is called as `label(title)`. */
export function icu(message, ...names) {
  const render = (...values) => format(message, Object.fromEntries(names.map((name, index) => [name, values[index]])));
  render.message = message;
  render.names = names;
  return render;
}

/** The words of `defaults`, each from the label provider where it has one (`prefix.key`). */
export function localize(defaults, prefix, labels = provider) {
  if (labels === null || labels === undefined) {
    return defaults;
  }
  const known = key => Object.hasOwn(labels.labels ?? {}, key);
  const result = {};
  Object.entries(defaults).forEach(([key, value]) => {
    const id = `${prefix}.${key}`;
    if (typeof value === 'string') {
      result[key] = known(id) ? labels.get(id) : value;
    } else if (typeof value === 'function' && Array.isArray(value.names)) {
      result[key] = known(id)
        ? (...values) => String(labels.get(id, Object.fromEntries(value.names.map((name, index) => [name, values[index]]))))
        : value;
    } else if (value !== null && typeof value === 'object') {
      result[key] = localize(value, id, labels);
    } else {
      result[key] = value;
    }
  });
  return result;
}

/**
 * The part of ICU message syntax the defaults use: `{name}`, `{name, plural, one {…} other {…}}`
 * with `#` for the number, `=0`-style exact cases, and `{name, select, a {…} other {…}}`.
 */
export function format(message, values = {}, locale = 'en') {
  const numbers = new Intl.NumberFormat(locale);
  const rules = new Intl.PluralRules(locale);
  let at = 0;

  const readText = (count = null) => {
    let out = '';
    while (at < message.length) {
      const char = message[at];
      if (char === '}') {
        return out;
      }
      if (char === '{') {
        out += readArgument();
      } else if (char === '#' && count !== null) {
        out += numbers.format(count);
        at += 1;
      } else {
        out += char;
        at += 1;
      }
    }
    return out;
  };

  const readArgument = () => {
    at += 1; // {
    const close = message.slice(at).search(/[,}]/);
    const name = message.slice(at, at + close).trim();
    at += close;
    if (message[at] === '}') {
      at += 1;
      return String(values[name] ?? '');
    }
    at += 1; // ,
    const typeEnd = message.indexOf(',', at);
    const type = message.slice(at, typeEnd).trim();
    at = typeEnd + 1;
    const cases = {};
    while (at < message.length && message[at] !== '}') {
      while (/\s/.test(message[at])) {
        at += 1;
      }
      if (message[at] === '}') {
        break;
      }
      const open = message.indexOf('{', at);
      const selector = message.slice(at, open).trim();
      at = open + 1;
      const value = values[name];
      cases[selector] = { start: at, text: readText(type === 'plural' ? Number(value) : null) };
      at += 1; // }
    }
    at += 1; // closing } of the argument
    const value = values[name];
    if (type === 'plural') {
      const number = Number(value);
      return (cases[`=${number}`] ?? cases[rules.select(number)] ?? cases.other)?.text ?? '';
    }
    return (cases[String(value)] ?? cases.other)?.text ?? '';
  };

  return readText();
}
