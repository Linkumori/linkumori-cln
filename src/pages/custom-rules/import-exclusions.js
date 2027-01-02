/*
 * Linkumori — src/pages/custom-rules/import-exclusions.js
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
 * Providers excluded from a rule source (the bundled rules, or the
 * provider rule ids): an excluded provider is left out when the rules load
 * and is not offered for import. A provider is named by its signature, its
 * URL pattern or its sorted domain patterns.
 */

import { listSourceProviders, showSelectionCount, refreshSourceCounts } from './provider-import.js';
import { showProviderTotal } from './provider-list.js';
import { refreshRulesStatus } from './rules-status.js';
import { state } from './state.js';
import { writeCustomRules } from './store.js';
import {
  EXCLUSIONS_SETTING,
  askBackground,
  byId,
  escapeHtml,
  numberForReader,
  i18n,
  isRecordObject,
  modalAlert,
  modalConfirm,
  setHTMLContent
} from './utils.js';

export function nameOfSignature(signature) {
  if (typeof signature !== 'string') return '';
  const prefix = ['url:', 'regexPattern:', 'domain:', 'domainPattern:'].find(p => signature.startsWith(p));
  return prefix ? signature.slice(prefix.length) : signature;
}

export function nameOfRuleSource(source) {
  if (source === 'bundled') return i18n('provider_import_active_provider_rules');
  if (source === 'clearurls-rule-ids') return i18n('provider_import_provider_rule_ids');
  return source;
}

export async function readExclusions() {
  const exclusions = {};
  try {
    const stored = (await browser.storage.local.get([EXCLUSIONS_SETTING]))?.[EXCLUSIONS_SETTING];
    if (isRecordObject(stored)) {
      for (const [source, signatures] of Object.entries(stored)) {
        if (!Array.isArray(signatures)) continue;
        const cleaned = signatures
          .filter(sig => typeof sig === 'string' && sig.trim().length > 0)
          .map(sig => sig.trim());
        if (cleaned.length > 0) exclusions[source] = [...new Set(cleaned)];
      }
    }
  } catch (_) {}
  state.importExclusionsBySource = exclusions;
}

export async function writeExclusions() {
  // Through the background, so the next rule load sees it.
  await askBackground('writeSetting', EXCLUSIONS_SETTING, state.importExclusionsBySource);
}

const excludedSignatures = source => new Set(state.importExclusionsBySource[source] || []);

function storeExcludedSignatures(source, signatures) {
  if (signatures.size === 0) delete state.importExclusionsBySource[source];
  else state.importExclusionsBySource[source] = Array.from(signatures);
}

export function excludedFromImport(source, provider) {
  const signature = LinkumoriIdentity.providerSignature(provider);
  return !!signature && excludedSignatures(source).has(signature);
}

export async function includeAgain(source, signature) {
  const signatures = excludedSignatures(source);
  if (!signatures.delete(signature)) return;
  storeExcludedSignatures(source, signatures);
  await writeExclusions();
}

export async function includeAllAgain(source) {
  if (!state.importExclusionsBySource[source]) return;
  delete state.importExclusionsBySource[source];
  await writeExclusions();
}

export async function applyRuleChanges() {
  try {
    await askBackground('reloadOwnRules');
  } catch (_) {}
  await refreshRulesStatus();
}

export function drawExclusions() {
  const list = byId('intake-disabled-items');
  const empty = byId('intake-disabled-blank');
  const clearButton = byId('provider-import-disabled-clear-btn');
  if (!list || !empty || !clearButton) return;

  const signatures = Array.from(excludedSignatures(state.currentRuleSource)).sort((a, b) => a.localeCompare(b));
  list.replaceChildren();
  empty.style.display = signatures.length > 0 ? 'none' : '';
  clearButton.disabled = signatures.length === 0;
  for (const signature of signatures) {
    const item = document.createElement('li');
    item.className = 'parked-entry';
    item.dataset.signature = signature;
    setHTMLContent(
      item,
      `
            <span class="parked-signature" title="${escapeHtml(signature)}">${escapeHtml(nameOfSignature(signature))}</span>
            <button type="button" class="btn button-kind-sm button-kind-secondary provider-disabled-restore-btn">${i18n('provider_import_disabled_restore')}</button>
        `
    );
    item.querySelector('.provider-disabled-restore-btn')?.addEventListener('click', async () => {
      await includeAgain(state.currentRuleSource, signature);
      await applyRuleChanges();
      drawExclusions();
      listSourceProviders(state.currentRuleSource);
      refreshSourceCounts();
    });
    list.appendChild(item);
  }
}

async function excludeProvider(source, providerName) {
  const provider = state.availableRuleSources[source]?.providers?.[providerName];
  const signature = provider ? LinkumoriIdentity.providerSignature(provider) : '';
  const signatures = excludedSignatures(source);
  if (!signature || signatures.has(signature)) return { excluded: false, removedFromCustom: 0 };

  signatures.add(signature);
  storeExcludedSignatures(source, signatures);
  await writeExclusions();
  state.selectedProviders.delete(providerName);

  let removedFromCustom = 0;
  for (const name of Object.keys(state.customRules.providers || {})) {
    if (LinkumoriIdentity.providerSignature(state.customRules.providers[name]) !== signature) continue;
    delete state.customRules.providers[name];
    removedFromCustom++;
    state.selectedProviders.delete(name);
    if (state.currentProvider === name) {
      state.currentProvider = null;
      state.isEditing = false;
      state.hasUnsavedChanges = false;
    }
  }
  if (removedFromCustom > 0) await writeCustomRules();
  return { excluded: true, removedFromCustom };
}

export async function excludeSelected() {
  const names = Array.from(state.selectedProviders);
  if (names.length === 0) return;
  if (!(await modalConfirm(i18n('provider_import_disable_selected_confirm', numberForReader(names.length))))) {
    return;
  }

  let excluded = 0;
  let removed = 0;
  for (const name of names) {
    const result = await excludeProvider(state.currentRuleSource, name);
    if (result.excluded) {
      excluded++;
      removed += result.removedFromCustom;
    }
  }

  state.selectedProviders.clear();
  showProviderTotal();
  showSelectionCount();
  drawExclusions();
  listSourceProviders(state.currentRuleSource);
  refreshSourceCounts();
  if (excluded > 0) {
    if (removed > 0) await writeCustomRules();
    else await applyRuleChanges();
  }
  await modalAlert(
    i18n('provider_import_disable_selected_result', numberForReader(excluded), numberForReader(removed))
  );
}
