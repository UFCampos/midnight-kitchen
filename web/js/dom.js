// Small DOM helpers shared by the page's modules.

/** querySelector that fails loudly: a missing element is a bug in index.html. */
export function $(selector) {
  const node = document.querySelector(selector);
  if (!node) throw new Error(`missing element ${selector}`);
  return node;
}

/**
 * Creates an element. Attributes starting with "on" become event listeners; children may be
 * nodes or strings (always inserted as text, never as HTML).
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

export function formatNumber(value, digits = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return String(value);
  return Number.isInteger(value) ? String(value) : value.toFixed(digits);
}

/** A short message in the corner of the screen. */
export function toast(message, { error = false, ms = 4500 } = {}) {
  const node = el('div', { class: `toast${error ? ' error' : ''}` }, message);
  $('#toasts').append(node);
  setTimeout(() => node.remove(), ms);
}

/** Offers a JSON file to download (built in memory, nothing leaves the browser). */
export function downloadJson(fileName, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  const link = el('a', { href: url, download: fileName });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
