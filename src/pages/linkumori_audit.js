/*
 * Linkumori — src/pages/linkumori_audit.js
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
 * - Loads bundled rules JSON for audit inspection
 * - Loads the final merged runtime rules
 * - Loads custom rules and latest cached remote rules
 * - Uses browser.i18n for audit page text and status messages
 * - Manages the audit source switcher and the FAQ
 * - Shown as the Rules Audit tab of the settings page
 *   (ui/html/settings.html#audit); the rules load when the tab is opened
 */
const SOURCES = {
  bundled: {
    label: 'audit_source_bundled',
    about: 'audit_source_bundled_description',
    metaName: 'audit_meta_source_bundled',
    unknownError: 'load_failed'
  },
  final: {
    label: 'audit_source_final',
    about: 'audit_source_final_description',
    metaName: 'audit_meta_source_final',
    unknownError: 'load_failed'
  },
  custom: {
    label: 'customrules',
    about: 'audit_source_custom_description',
    metaName: 'audit_meta_source_custom',
    unknownError: 'load_failed'
  },
  remote: {
    label: 'audit_source_remote',
    about: 'audit_source_remote_description',
    metaName: 'audit_meta_source_remote',
    unknownError: 'load_failed'
  }
};
const SOURCE_ORDER = ['bundled', 'final', 'custom', 'remote'];

// What each source holds: null until loaded, then the rules or { error }.
const loaded = { bundled: null, final: null, custom: null, remote: null };
let showing = 'bundled';

const msg = (key, ...values) => globalThis.LinkumoriPageUtils.translate(key, values);

function auditStatus(text, kind = 'info') {
  const line = document.getElementById('audit-status-message');
  if (!line) return;
  line.textContent = text;
  line.style.display = 'block';
  line.classList.remove('status-success', 'status-error', 'status-info');
  line.classList.add(`status-${kind}`);
}

const providerTotal = data =>
  data && typeof data === 'object' && data.providers && typeof data.providers === 'object'
    ? Object.keys(data.providers).length
    : 0;

function showSource() {
  const [title, about, meta, json] = ['title', 'description', 'meta', 'json'].map(part =>
    document.getElementById(`audit-source-${part}`)
  );
  if (!title || !about || !meta || !json) return;
  const source = SOURCES[showing] || SOURCES.bundled;
  const data = loaded[showing];
  title.textContent = msg(source.label);
  about.textContent = msg(source.about);
  if (data === null) {
    json.textContent = '{}';
    json.classList.remove('is-error');
    meta.textContent = msg('status_loading');
  } else {
    const text = JSON.stringify(data, null, 2);
    const failed = !!data.error;
    json.textContent = text;
    json.classList.toggle('is-error', failed);
    meta.textContent = failed
      ? msg('label_error')
      : msg('audit_meta_template', msg(source.metaName), String(providerTotal(data)), String(text.length));
  }
  document.querySelectorAll('.audit-view-btn').forEach(button => {
    const current = button.dataset.source === showing;
    button.classList.toggle('active', current);
    button.setAttribute('aria-pressed', current ? 'true' : 'false');
  });
}

async function bundledRules() {
  const response = await fetch(browser.runtime.getURL('data/linkumori-rules-min.json.lz4'), { cache: 'no-store' });
  if (!response.ok) throw new Error(msg('load_failed_because', String(response.status)));
  const pack = globalThis.LinkumoriPack;
  if (!pack || typeof pack.unpackText !== 'function') throw new Error(msg('load_failed_because', 'LZ4'));
  return JSON.parse(pack.unpackText(new Uint8Array(await response.arrayBuffer())));
}

async function storedValue(key, missingKey) {
  const value = await globalThis.LinkumoriBackground.call('fetchSetting', key).catch(() => undefined);
  if (value === undefined) throw new Error(msg(missingKey));
  return value;
}

async function remoteRules() {
  const cache = await storedValue('remoteRulescache', 'load_failed');
  if (!cache || typeof cache !== 'object') return { unavailable: true, message: msg('audit_remote_unavailable') };
  if (!cache.data || typeof cache.data !== 'object')
    return { unavailable: true, message: msg('audit_remote_unavailable') };
  return cache.data;
}

const LOADERS = {
  bundled: bundledRules,
  final: () => storedValue('LinkumoriRulesData', 'load_failed'),
  custom: () => storedValue('custom_rules', 'load_failed'),
  remote: remoteRules
};

async function loadAudit() {
  auditStatus(msg('status_loading'), 'info');
  const outcomes = await Promise.allSettled(SOURCE_ORDER.map(name => LOADERS[name]()));
  outcomes.forEach((outcome, index) => {
    const name = SOURCE_ORDER[index];
    loaded[name] =
      outcome.status === 'fulfilled'
        ? outcome.value
        : { error: outcome.reason?.message || msg(SOURCES[name].unknownError) };
    showSource();
  });
  if (outcomes.some(outcome => outcome.status !== 'fulfilled')) {
    auditStatus(msg('audit_status_partial_error'), 'error');
    return;
  }
  if (outcomes[3].value?.unavailable === true) auditStatus(msg('audit_remote_unavailable'), 'info');
  else auditStatus(msg('audit_status_loaded'), 'success');
}

const reloadAudit = () => loadAudit().catch(error => auditStatus(error.message || msg('load_failed'), 'error'));

let started = false;
function loadOnFirstView() {
  if (started) return;
  started = true;
  reloadAudit();
}

function setUpAudit() {
  const tab = document.getElementById('audit');
  if (!tab) return;
  showSource();
  document.addEventListener('linkumori:settings-tab', event => {
    if (event.detail?.id === 'audit') loadOnFirstView();
  });
  if (!tab.hidden) loadOnFirstView();
  document.addEventListener('linkumori:settings-applied', () => {
    if (started) reloadAudit();
  });
  document.getElementById('audit-refresh-button')?.addEventListener('click', reloadAudit);
  const faq = document.getElementById('audit-faq');
  document.getElementById('audit-faq-button')?.addEventListener('click', () => {
    if (faq && !faq.open) faq.showModal();
  });
  document.getElementById('audit-faq-close')?.addEventListener('click', () => faq?.close());
  faq?.addEventListener('click', event => {
    if (event.target === faq) faq.close();
  });
  document.querySelectorAll('.audit-view-btn').forEach(button =>
    button.addEventListener('click', () => {
      showing = button.dataset.source;
      showSource();
    })
  );
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setUpAudit);
else setUpAudit();
