/*
 * Linkumori — src/pages/linkumori_page_utils.js
 * Copyright (c) 2026–2027 Subham Mahesh
 * License-Identifier: Logical-Short-License
 *
 * Licensed under the Logical Short License (the "License");
 * you may not use this file except in compliance with the License.
 * The License is in the file LICENSE at the root of this project.
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
 * implied. See the License for the specific language governing
 * permissions and limitations under the License.
 *
 * Shared helpers for extension-page controllers.
 */
(root => {
  'use strict';

  const RIGHT_TO_LEFT = new Set(['ar', 'fa', 'he', 'ur']);

  // The result of `work`, or of `otherwise` when it throws.
  const attempt = (work, otherwise) => {
    try {
      return work();
    } catch (_) {
      return otherwise();
    }
  };

  const uiLanguage = () =>
    attempt(
      () => {
        const language = root.browser?.i18n?.getUILanguage?.() || root.navigator?.language || 'en';
        return String(language).replace('_', '-');
      },
      () => 'en'
    );

  // The text of a message, with `values` (one or a list) put into its $1, $2 … places.
  function translate(key, values = []) {
    const message = attempt(
      () => root.browser?.i18n?.getMessage(key, [values].flat().map(String)),
      () => ''
    );
    return message || key;
  }

  let ownDigits;
  const localizeDigits = value =>
    attempt(
      () => {
        if (!ownDigits) {
          const { format } = new Intl.NumberFormat(uiLanguage(), { useGrouping: false });
          ownDigits = [...'0123456789'].map(digit => format(Number(digit)));
        }
        return String(value).replace(/[0-9]/g, digit => ownDigits[digit]);
      },
      () => String(value)
    );

  function formatNumber(value, options = { maximumFractionDigits: 0 }) {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return localizeDigits(value);
    return attempt(
      () => new Intl.NumberFormat(uiLanguage(), options).format(amount),
      () => localizeDigits(amount)
    );
  }

  function localDateTime(value, options = { dateStyle: 'medium', timeStyle: 'medium' }) {
    const moment = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(moment.getTime())) return translate('invalid_date_label');
    return attempt(
      () => new Intl.DateTimeFormat(uiLanguage(), options).format(moment),
      () => moment.toLocaleString()
    );
  }

  function applyLanguageLayout(page = root.document) {
    const html = page?.documentElement;
    if (!html) return;
    const language = uiLanguage();
    const [primary] = language.toLowerCase().split('-');
    html.lang = language;
    html.dir = RIGHT_TO_LEFT.has(primary) ? 'rtl' : 'ltr';
  }

  const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ENTITIES[character]);

  // Plain text as markup, with its web addresses as links. The addresses are
  // found before escaping, so the ">" of "<https://example.com/>" ends one;
  // punctuation that ends a sentence stays outside the link.
  function linkedText(value) {
    return String(value ?? '')
      .split(/(https?:\/\/[^\s'"<>()]+)/i)
      .map((part, index) => {
        if (index % 2 === 0) return escapeHtml(part);
        const address = part.replace(/[.,;:!?]+$/, '');
        const safe = escapeHtml(address);
        return `<a href="${safe}" target="_blank" rel="noopener noreferrer">${safe}</a>${part.slice(address.length)}`;
      })
      .join('');
  }

  // Replaces what is in `target`; scripts in the markup never run.
  function setHTML(target, markup) {
    if (!target) return;
    const parsed = new DOMParser().parseFromString(`<!doctype html><body>${markup || ''}</body>`, 'text/html');
    target.replaceChildren(...parsed.body.childNodes);
  }

  // Puts the 'privacy' policy or the 'license' in `target`. A link opens in a tab.
  async function showLegalDocument(target, kind) {
    const { versions, defaultVersion } = root.LinkumoriPrivacyPolicyMap;
    const path = kind === 'license' ? '../../COPYRIGHT.txt' : versions.find(item => item.key === defaultVersion).path;
    const response = await fetch(path);
    if (!response.ok) throw new Error(translate('load_failed'));
    const source = await response.text();
    setHTML(target, path.endsWith('.txt') ? `<pre>${escapeHtml(source)}</pre>` : root.LinkumoriMarkdown.render(source));
    for (const link of target.querySelectorAll('a[href]:not([href^="#"])')) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
  }

  // What each attribute of a page's elements does with the message it names.
  const PLACES = {
    'data-i18n': (node, text) => (node.textContent = text),
    'data-i18n-html': setHTML,
    // One line of the message for each child element.
    'data-i18n-lines': (node, text) => {
      const lines = text.split('\n');
      [...node.children].forEach((child, index) => (child.textContent = lines[index] ?? ''));
    },
    'data-i18n-placeholder': (node, text) => (node.placeholder = text),
    'data-i18n-title': (node, text) => (node.title = text),
    'data-i18n-aria': (node, text) => node.setAttribute('aria-label', text)
  };

  function translatePage(page = root.document) {
    for (const [attribute, place] of Object.entries(PLACES))
      for (const node of page.querySelectorAll(`[${attribute}]`)) place(node, translate(node.getAttribute(attribute)));
  }

  // An IP address in its shortest form, IPv6 in brackets; null for anything else.
  function tidyIpAddress(value) {
    if (!value || typeof value !== 'string' || typeof IpTools === 'undefined') return null;
    const bare = value.replace(/^\[|\]$/g, '');
    if (!IpTools?.valid?.(bare)) return null;
    return attempt(
      () => {
        const address = IpTools.parse(bare);
        return address.kind === 'ipv6' ? `[${address}]` : address.toString();
      },
      () => null
    );
  }

  // ['*.', 'example.com'] for "*.example.com", ['', …] for a plain domain.
  const splitWildcard = domain => (domain.startsWith('*.') ? ['*.', domain.slice(2)] : ['', domain]);

  function asciiDomain(value) {
    if (typeof value !== 'string') return value;
    const domain = value.trim().toLowerCase();
    const [star, name] = splitWildcard(domain);
    const address = tidyIpAddress(name);
    if (address) return star ? domain : address;
    return attempt(
      () => star + (root.punycode?.toASCII?.(name) || new URL(`https://${name}`).hostname.toLowerCase()),
      () => domain
    );
  }

  function readableDomain(value) {
    if (typeof value !== 'string') return value;
    const domain = value.trim();
    const [star, name] = splitWildcard(domain);
    return attempt(
      () => star + (root.punycode?.toUnicode?.(name) || name),
      () => domain
    );
  }

  function normalizeDomain(value) {
    if (typeof value !== 'string') return value;
    const domain = value.trim().toLowerCase();
    return tidyIpAddress(domain) || asciiDomain(domain);
  }

  // One checkbox per request type. The boxes are kept while the list stays the
  // same, so the focus is too.
  function drawRequestTypes(grid, types, chosen) {
    if ([...grid.querySelectorAll('input')].map(box => box.value).join() !== types.join())
      grid.replaceChildren(
        ...types.map(type => {
          const label = document.createElement('label');
          const box = document.createElement('input');
          label.className = 'entry-checkbox';
          box.type = 'checkbox';
          box.value = type;
          label.append(box, type);
          return label;
        })
      );
    for (const box of grid.querySelectorAll('input')) box.checked = chosen.includes(box.value);
  }

  root.LinkumoriPageUtils = Object.freeze({
    drawRequestTypes,
    uiLanguage,
    translate,
    translatePage,
    localizeDigits,
    formatNumber,
    localDateTime,
    applyLanguageLayout,
    escapeHtml,
    linkedText,
    setHTML,
    showLegalDocument,
    tidyIpAddress,
    asciiDomain,
    readableDomain,
    normalizeDomain
  });

  // Before the page's own scripts look at its text.
  if (root.document?.body) translatePage();
})(globalThis);
