/*
 * Linkumori — src/pages/custom-rules/store.js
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
 * Loading and saving the custom rules, refreshing the page from them, and
 * "Enforce rules" (restarting the add-on).
 */

import { showNoProvider } from './provider-actions.js';
import { showProviderTotal, drawSidebar } from './provider-list.js';
import { readSwitchedOff } from './rule-ids.js';
import { refreshRulesStatus } from './rules-status.js';
import { state } from './state.js';
import { askBackground, byId, editorIcon, i18n, setHTMLContent, setEditorStatus } from './utils.js';

function readStoredRules(stored) {
  if (!stored) return { providers: {} };
  const data = typeof stored === 'string' ? JSON.parse(stored) : stored;
  return data.providers ? LinkumoriRuleValues.updateOldFile(data) : { providers: {} };
}

export async function readCustomRules() {
  try {
    await readSwitchedOff();
    state.customRules = readStoredRules(await askBackground('fetchSetting', 'custom_rules'));
    updateUI();
  } catch (_) {
    state.customRules = { providers: {} };
    updateUI();
  }
}

// Resolves to whether the rules were stored. With `keepUnsaved`, the open
// provider's own edits stay marked as not saved.
export async function writeCustomRules({ keepUnsaved = false } = {}) {
  try {
    await askBackground('writeSetting', 'custom_rules', JSON.stringify(state.customRules));
  } catch (_) {
    setEditorStatus('error', i18n('save_failed'));
    return false;
  }
  if (!keepUnsaved) {
    state.hasUnsavedChanges = false;
    setEditorStatus('saved', i18n('status_saved'));
  }
  try {
    await askBackground('reloadOwnRules');
    await refreshRulesStatus();
  } catch (_) {}
  return true;
}

export function updateUI() {
  drawSidebar();
  showProviderTotal();
  refreshRulesStatus();
  if (!state.currentProvider) showNoProvider();
}

function flashButton(button, icon, messageKey, className, duration) {
  const original = button.innerHTML;
  setHTMLContent(
    button,
    `
            ${editorIcon(icon, 14)}
            <span>${i18n(messageKey)}</span>
        `
  );
  button.classList.remove('button-kind-facts');
  button.classList.add(className);
  setTimeout(() => {
    setHTMLContent(button, original);
    button.classList.remove(className);
    button.classList.add('button-kind-facts');
  }, duration);
}

export async function enforceRules() {
  try {
    await askBackground('reloadOwnRules');
    await refreshRulesStatus();
    flashButton(byId('enforce-rules-btn'), 'check-success', 'editor_enforce_success', 'button-kind-success', 2000);
  } catch (_) {
    flashButton(byId('enforce-rules-btn'), 'warning-triangle', 'editor_enforce_error', 'button-kind-danger', 3000);
  }
}
