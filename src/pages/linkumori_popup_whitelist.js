/*
 * Linkumori — src/pages/linkumori_popup_whitelist.js
 * Copyright (c) 2025–2027 Subham Mahesh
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
 * Linkumori popup whitelist manager.
 * Uses the popup's shared Punycode and IP helpers and stores domain names in
 * their ASCII form, while showing Unicode domains for readability.
 */
(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
  const SCOPES = {
    general: {
      add: 'allowSite',
      remove: 'disallowSite',
      label: 'whitelist_type_general'
    },
    history: {
      add: 'allowHistoryRewrite',
      remove: 'disallowHistoryRewrite',
      label: 'whitelist_history_api_only'
    }
  };
  let filterText = '';
  let clearStatusLater = null;

  const say = globalThis.LinkumoriPageUtils.translate;

  const scopeName = scope => say(SCOPES[scope].label);
  const shown = domain => (typeof readableDomain === 'function' ? readableDomain(domain) : domain);

  // The stored (ASCII, lower-case) form of what was typed, or null if it is not
  // a valid domain, *.domain wildcard or IP address.
  function storedForm(value) {
    const typed = String(value || '')
      .trim()
      .toLowerCase();
    if (!typed) return null;
    const wildcard = typed.startsWith('*.');
    if (typed.includes('*') && !wildcard) return null;
    const host = wildcard ? typed.slice(2) : typed;
    if (!host) return null;
    if (typeof tidyIpAddress === 'function') {
      const ip = tidyIpAddress(host);
      if (ip !== null) return wildcard ? null : ip;
    }
    let ascii;
    try {
      if (typeof punycode === 'undefined' || typeof punycode.toASCII !== 'function') return null;
      ascii = punycode.toASCII(host).toLowerCase();
    } catch (_) {
      return null;
    }
    if (!ascii || ascii.length > 253) return null;
    if (ascii.split('.').some(label => label.length > 63 || !LABEL.test(label))) return null;
    return wildcard ? `*.${ascii}` : ascii;
  }

  function status(kind, message) {
    const line = byId('popup-whitelist-status');
    if (!line) return;
    if (clearStatusLater) clearTimeout(clearStatusLater);
    line.className = kind ? `allow-state ${kind}` : 'allow-state';
    line.textContent = message || '';
    if (!message) return;
    clearStatusLater = setTimeout(() => {
      line.className = 'allow-state';
      line.textContent = '';
      clearStatusLater = null;
    }, 3500);
  }

  function translate() {
    showEntries();
    showPreview();
    if (typeof setPopupDirection === 'function') setPopupDirection();
  }

  function entries() {
    const of = (list, scope) => (Array.isArray(list) ? list : []).map(domain => ({ domain, scope }));
    return [...of(userWhitelist, 'general'), ...of(historyApiWhitelist, 'history')]
      .filter(entry => typeof entry.domain === 'string')
      .sort((a, b) => a.domain.localeCompare(b.domain) || a.scope.localeCompare(b.scope));
  }

  function row({ domain, scope }) {
    const name = shown(domain);
    const item = document.createElement('li');
    item.className = 'lk-allow-mini-entry';
    const details = document.createElement('div');
    details.className = 'allow-mini-entry';
    const domainText = document.createElement('span');
    domainText.className = 'allow-mini-domain';
    domainText.textContent = name;
    domainText.title = domain;
    details.appendChild(domainText);
    if (name !== domain) {
      const ascii = document.createElement('code');
      ascii.className = 'allow-mini-ascii';
      ascii.textContent = domain;
      details.appendChild(ascii);
    }
    const scopeText = document.createElement('span');
    scopeText.className = 'allow-mini-scope';
    scopeText.textContent = scopeName(scope);
    details.appendChild(scopeText);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'allow-mini-remove';
    remove.dataset.domain = domain;
    remove.dataset.scope = scope;
    remove.textContent = say('button_remove');
    remove.setAttribute('aria-label', `${say('button_remove')} ${name}`);
    item.append(details, remove);
    return item;
  }

  function showEntries() {
    const list = byId('popup-whitelist-entries');
    if (!list) return;
    const all = entries();
    const words = filterText.trim().toLowerCase();
    const matching = words
      ? all.filter(({ domain, scope }) =>
          [domain, shown(domain), scopeName(scope)].some(text => text.toLowerCase().includes(words))
        )
      : all;
    const count = byId('popup-whitelist-count');
    if (count) {
      const locale = typeof popupLanguage === 'function' ? popupLanguage() : 'en';
      const number = new Intl.NumberFormat(locale || 'en').format(all.length);
      count.textContent = say('whitelist_exception_count', number);
    }
    const rows = document.createDocumentFragment();
    if (!matching.length) {
      const empty = document.createElement('li');
      empty.className = 'blank-text';
      empty.textContent = say('whitelist_exception_empty');
      rows.appendChild(empty);
    } else {
      matching.forEach(entry => rows.appendChild(row(entry)));
    }
    list.replaceChildren(rows);
  }

  // Shows the Punycode form of an international domain as it is typed.
  function showPreview() {
    const preview = byId('popup-whitelist-punycode');
    const field = byId('popup-whitelist-input');
    if (!preview || !field) return;
    const ascii = storedForm(field.value);
    preview.textContent = ascii && shown(ascii) !== ascii ? say('popup_whitelist_punycode_preview', [ascii]) : '';
  }

  async function reload() {
    const background = globalThis.LinkumoriBackground;
    const [general, history] = await Promise.all([
      background.call('fetchSetting', 'userWhitelist'),
      background.call('fetchSetting', 'historyApiWhitelist')
    ]).catch(() => {
      throw new Error('Could not load whitelist');
    });
    userWhitelist = Array.isArray(general) ? general : [];
    historyApiWhitelist = Array.isArray(history) ? history : [];
    showEntries();
  }

  const doneMessage = (key, scope, domain) => say(key, [shown(domain), scopeName(scope)]);
  const alreadyThere = () => say('whitelist_already_exists');

  async function add(event) {
    event.preventDefault();
    const field = byId('popup-whitelist-input');
    const button = byId('popup-whitelist-add');
    const typed = field?.value || '';
    if (!typed.trim()) {
      status('error', say('whitelist_enter_domain'));
      field?.focus();
      return;
    }
    const domain = storedForm(typed);
    if (!domain) {
      status('error', say('whitelist_invalid_format'));
      field?.focus();
      return;
    }
    const scope = byId('popup-whitelist-scope')?.value === 'history' ? 'history' : 'general';
    const current = scope === 'history' ? historyApiWhitelist : userWhitelist;
    if (current.some(entry => entry.toLowerCase() === domain)) {
      status('error', alreadyThere());
      return;
    }
    if (button) button.disabled = true;
    try {
      if (!(await globalThis.LinkumoriBackground.call(SCOPES[scope].add, domain))) {
        status('error', alreadyThere());
        return;
      }
      field.value = '';
      showPreview();
      await reload();
      status('success', doneMessage('whitelist_added', scope, domain));
    } catch (_) {
      status('error', say('whitelist_add_failed'));
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function remove(button) {
    const { domain } = button.dataset;
    const scope = button.dataset.scope === 'history' ? 'history' : 'general';
    if (!domain) return;
    button.disabled = true;
    try {
      if (!(await globalThis.LinkumoriBackground.call(SCOPES[scope].remove, domain))) throw new Error('Remove failed');
      await reload();
      status('success', doneMessage('whitelist_removed', scope, domain));
    } catch (_) {
      status('error', say('whitelist_remove_failed'));
      button.disabled = false;
    }
  }

  const panel = byId('whitelist-panel');
  const main = byId('main-content-panel');
  const loadFailed = () => status('error', say('load_failed'));

  async function open() {
    if (!panel || !main) return;
    main.style.display = 'none';
    const license = byId('license-content');
    if (license) license.style.display = 'none';
    const troubleshooter = byId('troubleshooter-panel');
    if (troubleshooter) troubleshooter.hidden = true;
    panel.hidden = false;
    translate();
    try {
      await reload();
      status('', '');
    } catch (_) {
      loadFailed();
    }
  }

  function close() {
    const mainTab = document.querySelector('.menu-entry[data-target="main-content-panel"]');
    if (mainTab) mainTab.click();
    else if (panel) {
      panel.hidden = true;
      main.style.display = 'flex';
      main.hidden = false;
    }
    byId('allow-page')?.focus({ preventScroll: true });
  }

  byId('allow-page')?.addEventListener('click', open);
  byId('popup-whitelist-back')?.addEventListener('click', close);
  panel?.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || panel.hidden) return;
    event.preventDefault();
    close();
  });
  byId('popup-whitelist-form')?.addEventListener('submit', add);
  byId('popup-whitelist-input')?.addEventListener('input', showPreview);
  byId('popup-whitelist-search')?.addEventListener('input', event => {
    filterText = event.target.value || '';
    showEntries();
  });
  byId('popup-whitelist-entries')?.addEventListener('click', event => {
    const button = event.target.closest('.allow-mini-remove');
    if (button) remove(button);
  });
  globalThis.browser?.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local' && (changes.userWhitelist || changes.historyApiWhitelist)) reload().catch(loadFailed);
  });

  translate();
  reload().catch(() => {});
})();
