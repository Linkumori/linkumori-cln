/*
 * Linkumori — src/pages/custom-rules/whitelist.js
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
 * The whitelist view of the custom rules page: domains and IP addresses
 * the extension leaves alone, either entirely (general) or only for the
 * History API cleaner. Entries can be added, removed, searched, exported
 * and imported.
 */

import {
  askBackground,
  byId,
  readableDomain,
  escapeHtml,
  numberForReader,
  i18n,
  isRecordObject,
  normalizeDomain,
  setHTMLContent
} from './utils.js';

const WHITELIST_TYPES = Object.freeze({
  general: { add: 'allowSite', remove: 'disallowSite' },
  history: { add: 'allowHistoryRewrite', remove: 'disallowHistoryRewrite' }
});
const SPECIAL_HOSTS = ['localhost', 'broadcasthost'];
const LABELS = /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
const STATUS_DURATION = 3500;

let generalDomains = [];
let historyDomains = [];
let searchTerm = '';
let statusTimer = null;

function looksLikeIp(value) {
  if (!value || typeof value !== 'string') return false;
  const candidate = value.startsWith('[') && value.endsWith(']') ? value.slice(1, -1) : value;
  return !!candidate && typeof IpTools !== 'undefined' && IpTools.valid(candidate);
}

function hasValidLabels(host, parts, checkNumericTld) {
  if (parts.length < 2 && !SPECIAL_HOSTS.includes(host.toLowerCase())) return false;
  for (const part of parts) {
    if (part.length === 0 || part.length > 63) return false;
    if (part.startsWith('-') || part.endsWith('-')) return false;
    if (checkNumericTld && parts.indexOf(part) === parts.length - 1 && /^\d+$/.test(part)) return false;
  }
  return true;
}

function looksLikeDomain(domain) {
  if (!domain || typeof domain !== 'string') return false;
  let host = domain.trim().toLowerCase();
  if (!host) return false;
  const wildcard = host.startsWith('*.');
  const withoutWildcard = wildcard ? host.slice(2) : host;
  if (looksLikeIp(withoutWildcard)) return !wildcard;
  if (wildcard) {
    host = withoutWildcard;
    if (!host) return false;
  }
  if (host.length > 253) return false;
  try {
    const ascii = punycode.toASCII(host);
    if (!ascii) return false;
    return hasValidLabels(host, ascii.split('.'), true) && LABELS.test(ascii);
  } catch (error) {
    console.warn('Punycode conversion failed for domain:', host, error);
    return hasValidLabels(host, host.split('.'), false) && LABELS.test(host);
  }
}

function selectedType() {
  const select = byId('allow-custom-mode');
  return select && WHITELIST_TYPES[select.value] ? select.value : 'general';
}

const typeLabel = type => (type === 'history' ? i18n('whitelist_history_api_only') : i18n('whitelist_type_general'));

function allEntries() {
  return [
    ...generalDomains.map(domain => ({ domain, type: 'general' })),
    ...historyDomains.map(domain => ({ domain, type: 'history' }))
  ]
    .filter(entry => typeof entry.domain === 'string')
    .sort((a, b) => a.domain.localeCompare(b.domain) || a.type.localeCompare(b.type));
}

function setStatus(type, message) {
  const status = byId('allow-custom-state');
  if (!status) return;
  clearTimeout(statusTimer);
  statusTimer = null;
  status.classList.remove('success', 'error');
  status.textContent = message || '';
  if (type) status.classList.add(type);
  if (!message) return;
  statusTimer = setTimeout(() => {
    status.classList.remove('success', 'error');
    status.textContent = '';
    statusTimer = null;
  }, STATUS_DURATION);
}

function renderCount() {
  const count = byId('allow-custom-tally');
  if (!count) return;
  const number = numberForReader(allEntries().length);
  count.textContent = i18n('whitelist_exception_count', number);
}

const emptyItem = () => `<li class="allow-blank">${i18n('whitelist_exception_empty')}</li>`;

function renderEntry({ domain, type }, removeLabel) {
  return `
        <li class="lk-allow-entry">
            <div class="allow-entry">
                <span class="allow-domain" title="${escapeHtml(domain)}">${escapeHtml(domain)}</span>
                <span class="allow-type whitelist-type-${escapeHtml(type)}">${escapeHtml(typeLabel(type))}</span>
            </div>
            <button type="button" class="btn button-kind-danger button-kind-sm allow-remove" data-domain="${escapeHtml(domain)}" data-whitelist-type="${escapeHtml(type)}" title="${escapeHtml(removeLabel)}">${escapeHtml(removeLabel)}</button>
        </li>
    `;
}

function renderList() {
  const list = byId('allow-custom-items');
  if (!list) return;
  const entries = allEntries();
  if (entries.length === 0) {
    setHTMLContent(list, emptyItem());
    const count = byId('allow-custom-tally');
    if (count) count.textContent = '';
    return;
  }
  const term = searchTerm.trim().toLowerCase();
  const shown = term
    ? entries.filter(
        entry => entry.domain.toLowerCase().includes(term) || typeLabel(entry.type).toLowerCase().includes(term)
      )
    : entries;
  const removeLabel = i18n('button_remove');
  setHTMLContent(list, shown.length === 0 ? emptyItem() : shown.map(entry => renderEntry(entry, removeLabel)).join(''));
  renderCount();
  bindRemoveButtons();
}

function bindRemoveButtons() {
  const list = byId('allow-custom-items');
  list?.removeEventListener('click', handleRemoveClick);
  list?.addEventListener('click', handleRemoveClick);
}

function handleRemoveClick(event) {
  const button = event.target;
  if (!button.classList.contains('allow-remove')) return;
  const domain = button.getAttribute('data-domain');
  const type = button.getAttribute('data-whitelist-type');
  if (domain && WHITELIST_TYPES[type]) removeDomain(domain, type);
}

export async function loadWhitelist() {
  try {
    const [generalList, historyList] = await Promise.all([
      askBackground('fetchSetting', 'userWhitelist'),
      askBackground('fetchSetting', 'historyApiWhitelist')
    ]);
    generalDomains = Array.isArray(generalList) ? generalList : [];
    historyDomains = Array.isArray(historyList) ? historyList : [];
    renderList();
    setTimeout(bindRemoveButtons, 100);
  } catch (_) {
    generalDomains = [];
    historyDomains = [];
    renderList();
    setStatus('error', i18n('load_failed'));
  }
}

async function addDomain() {
  const input = byId('allow-custom-box');
  if (!input) return;
  const raw = input.value || '';
  if (!raw.trim()) {
    setStatus('error', i18n('whitelist_enter_domain'));
    return;
  }
  if (!looksLikeDomain(raw)) {
    setStatus('error', i18n('whitelist_invalid_format'));
    return;
  }
  const domain = normalizeDomain(raw);
  const type = selectedType();
  try {
    if (!(await askBackground(WHITELIST_TYPES[type].add, domain))) {
      setStatus('error', i18n('whitelist_already_exists'));
      return;
    }
    input.value = '';
    await loadWhitelist();
    setStatus('success', i18n('whitelist_added', readableDomain(domain), typeLabel(type)));
  } catch (_) {
    setStatus('error', i18n('whitelist_add_failed'));
  }
}

async function removeDomain(domain, type = 'general') {
  if (!domain || !WHITELIST_TYPES[type]) return;
  try {
    if (!(await askBackground(WHITELIST_TYPES[type].remove, domain))) {
      setStatus('error', i18n('whitelist_remove_failed'));
      return;
    }
    await loadWhitelist();
    setStatus('success', i18n('whitelist_removed', readableDomain(domain), typeLabel(type)));
  } catch (_) {
    setStatus('error', i18n('whitelist_remove_failed'));
  }
}

async function exportDomains() {
  let url = null;
  try {
    if (allEntries().length === 0) {
      setStatus('error', i18n('whitelist_export_empty'));
      return;
    }
    const payload = JSON.stringify(
      { formatVersion: 2, userWhitelist: generalDomains, historyApiWhitelist: historyDomains },
      null,
      2
    );
    url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
    const filename = `Linkumori-Whitelist-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
    await browser.downloads.download({ url, filename, saveAs: true });
    setStatus('success', i18n('export_done'));
  } catch (_) {
    setStatus('error', i18n('export_failed'));
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

function readWhitelistFile(parsed) {
  if (!isRecordObject(parsed)) return null;
  if (!Array.isArray(parsed.userWhitelist) && !Array.isArray(parsed.historyApiWhitelist)) return null;
  const valid = list =>
    Array.isArray(list)
      ? [
          ...new Set(
            list
              .filter(item => typeof item === 'string')
              .map(item => item.trim())
              .filter(item => item.length > 0 && looksLikeDomain(item))
              .map(normalizeDomain)
          )
        ]
      : [];
  return { general: valid(parsed.userWhitelist), history: valid(parsed.historyApiWhitelist) };
}

async function importDomainsFromFile(file) {
  if (!file) return;
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch (_) {
    setStatus('error', i18n('import_invalid_file'));
    return;
  }
  const byType = readWhitelistFile(parsed);
  if (!byType) {
    setStatus('error', i18n('import_invalid_file'));
    return;
  }
  if (byType.general.length === 0 && byType.history.length === 0) {
    setStatus('error', i18n('import_nothing'));
    return;
  }
  let added = 0;
  for (const [type, domains] of Object.entries(byType)) {
    for (const domain of domains) {
      try {
        if (await askBackground(WHITELIST_TYPES[type].add, domain)) added++;
      } catch (_) {}
    }
  }
  await loadWhitelist();
  setStatus('success', i18n('whitelist_import_done', numberForReader(added)));
}

export function setupWhitelistUI() {
  const addButton = byId('customrules-whitelist-add-btn');
  const importButton = byId('customrules-whitelist-import-btn');
  const exportButton = byId('customrules-whitelist-export-btn');
  const importInput = byId('allow-custom-import-box');
  const input = byId('allow-custom-box');
  const search = byId('allow-custom-find');
  if (!addButton || !input || !byId('allow-custom-mode') || !search) return;
  if (!byId('allow-custom-items') || !importButton || !exportButton || !importInput) return;

  addButton.onclick = addDomain;
  importButton.onclick = () => {
    importInput.value = '';
    importInput.click();
  };
  exportButton.onclick = exportDomains;
  input.onkeypress = event => {
    if (event.key === 'Enter') addDomain();
  };
  input.placeholder = 'example.com, *.example.com, 192.168.1.1';
  const examples = byId('whitelist-examples-text');
  if (examples) setHTMLContent(examples, i18n('whitelist_examples_text'));

  search.addEventListener('input', () => {
    searchTerm = search.value || '';
    renderList();
  });
  importInput.addEventListener('change', async event => {
    await importDomainsFromFile(event.target.files?.[0]);
    importInput.value = '';
  });
  bindRemoveButtons();
}
