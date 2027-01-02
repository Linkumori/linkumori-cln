/*
 * Linkumori — src/pages/custom-rules/rule-id-actions.js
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
 * The actions of the rule list under the editor: copy a rule, rename its
 * id (keeping the old one as an alias), and switch it off or back on.
 */

import { applyRuleChanges } from './import-exclusions.js';
import { recolorEditor } from './json-highlight.js';
import { refreshSourceCounts } from './provider-import.js';
import {
  keyByScope,
  keyByProvider,
  scopesOfProvider,
  switchKeysFor,
  drawRuleIds,
  writeSwitchedOff,
  writePins,
  switchRuleOff,
  fixIdsIn
} from './rule-ids.js';
import { VALID_RULE_ID } from './rule-syntax.js';
import { refreshRunOrderSoon } from './run-order.js';
import { state } from './state.js';
import { askBackground, byId, i18n, isRecordObject, modalAlert, setEditorStatus } from './utils.js';

const INTERNAL_RULE_KEYS = ['_linkumoriActivationIds', '_linkumoriSource', '_linkumoriNoRedirect'];

function readEditorJson(jsonEditor) {
  try {
    return { provider: JSON.parse(jsonEditor.value) };
  } catch (_) {
    setEditorStatus('invalid', i18n('status_invalid_json'));
    return null;
  }
}

function ruleAsSnippet(section, rule) {
  if (!isRecordObject(rule)) return { [section]: [rule] };
  const clean = { ...rule };
  INTERNAL_RULE_KEYS.forEach(key => delete clean[key]);
  return { [section]: [clean] };
}

async function copyRule(section, index) {
  const jsonEditor = byId('lk-code-editor');
  const read = jsonEditor && readEditorJson(jsonEditor);
  if (!read) return;
  const rule = Array.isArray(read.provider?.[section]) ? read.provider[section][index] : undefined;
  if (rule === undefined) return;
  try {
    await navigator.clipboard.writeText(JSON.stringify(ruleAsSnippet(section, rule), null, 2));
    setEditorStatus('valid', i18n('copied'));
  } catch (_) {
    setEditorStatus('error', i18n('copy_failed'));
  }
}

function ruleIdsInUse(provider, section, match) {
  const used = new Set();
  const assignedIds = LinkumoriIdentity.idsForProvider(provider);
  for (const list of LinkumoriIdentity.ID_LISTS) {
    (Array.isArray(provider[list]) ? provider[list] : []).forEach((rule, index) => {
      if (list === section && LinkumoriIdentity.textOfRule(rule) === match) return;
      const assigned = assignedIds[list][index];
      if (assigned) used.add(assigned.id);
      if (isRecordObject(rule) && Array.isArray(rule.aliases)) {
        rule.aliases.filter(alias => typeof alias === 'string').forEach(alias => used.add(alias));
      }
    });
  }
  return used;
}

function changeIdIn(provider, section, match, oldId, newId) {
  if (!isRecordObject(provider) || !Array.isArray(provider[section])) return false;
  if (!provider[section].some(rule => LinkumoriIdentity.textOfRule(rule) === match)) return false;
  fixIdsIn(provider, section, match, oldId);
  provider[section] = provider[section].map(rule => {
    if (LinkumoriIdentity.textOfRule(rule) !== match) return rule;
    const next = typeof rule === 'string' ? { matchPattern: rule } : { ...rule };
    const aliases = [...new Set([...(Array.isArray(next.aliases) ? next.aliases : []), oldId])].filter(
      alias => alias && alias !== newId
    );
    const renamed = { id: newId, ...next, id: newId };
    if (aliases.length > 0) renamed.aliases = aliases;
    else delete renamed.aliases;
    return renamed;
  });
  return true;
}

function carrySettingsToId(providerName, provider, oldId, newId) {
  const renamedKeys = new Map();
  for (const scopeId of scopesOfProvider(providerName, provider)) {
    const newKeys = switchKeysFor(scopeId, newId, providerName);
    switchKeysFor(scopeId, oldId, providerName).forEach((key, index) => renamedKeys.set(key, newKeys[index]));
  }
  state.disabledProviderRuleIds = [...new Set(state.disabledProviderRuleIds.map(key => renamedKeys.get(key) || key))];
  state.providerRuleIdPins = state.providerRuleIdPins.filter(
    pin => !(pin.provider === providerName && pin.generatedId === oldId)
  );
}

async function askNewRuleId(oldId) {
  const modal = window.LinkumoriDialogs;
  const answer =
    typeof modal?.askText === 'function'
      ? await modal.askText(i18n('editor_rename_rule_id_prompt', oldId), oldId)
      : { confirmed: false, value: '' };
  if (!answer?.confirmed) return null;
  const newId = String(answer.value || '').trim();
  return newId && newId !== oldId ? newId : null;
}

async function renameRuleId(section, index, oldId) {
  const jsonEditor = byId('lk-code-editor');
  if (!jsonEditor || !state.currentProvider || !oldId) return;
  const read = readEditorJson(jsonEditor);
  if (!read) return;
  const { provider } = read;
  const match = LinkumoriIdentity.textOfRule(Array.isArray(provider?.[section]) ? provider[section][index] : undefined);
  if (!match) return;

  const newId = await askNewRuleId(oldId);
  if (!newId) return;
  if (!VALID_RULE_ID.test(newId)) {
    await modalAlert(i18n('editor_rename_rule_id_invalid', newId));
    return;
  }
  if (ruleIdsInUse(provider, section, match).has(newId)) {
    await modalAlert(i18n('editor_rename_rule_id_taken', newId));
    return;
  }

  changeIdIn(provider, section, match, oldId, newId);
  jsonEditor.value = JSON.stringify(provider, null, 2);
  recolorEditor(jsonEditor);
  refreshRunOrderSoon();

  const savedProvider = state.customRules?.providers?.[state.currentProvider];
  if (changeIdIn(savedProvider, section, match, oldId, newId)) {
    carrySettingsToId(state.currentProvider, savedProvider, oldId, newId);
    await askBackground('writeSetting', 'custom_rules', JSON.stringify(state.customRules));
    await writePins();
    await writeSwitchedOff();
    await applyRuleChanges();
    refreshSourceCounts();
  } else {
    state.hasUnsavedChanges = true;
  }
  setEditorStatus(
    'valid',
    i18n(state.hasUnsavedChanges ? 'status_valid_json_unsaved' : 'editor_rule_id_renamed', newId)
  );
  drawRuleIds();
}

function chooseDisableKey(providerName, scopeId, ruleId) {
  const providerKey = providerName ? keyByProvider(providerName, ruleId) : '';
  const patternKey = scopeId && scopeId !== providerName ? keyByScope(scopeId, ruleId) : '';
  if (!providerKey || !patternKey) return providerKey || patternKey || null;
  const modal = window.LinkumoriDialogs;
  if (typeof modal?.pick !== 'function') return patternKey;
  return modal.pick(
    i18n('editor_disable_rule_scope_prompt', ruleId),
    [
      { value: providerKey, label: i18n('editor_disable_rule_for_provider'), detail: providerKey },
      { value: patternKey, label: i18n('editor_disable_rule_for_pattern'), detail: patternKey }
    ],
    { title: i18n('logger_rule_disable') }
  );
}

function readHiddenJson(item, selector, fallback) {
  try {
    return JSON.parse(item.querySelector(selector)?.value || JSON.stringify(fallback));
  } catch (_) {
    return fallback;
  }
}

export async function onRuleIdClick(event) {
  const target = event.target;
  const copyButton = target.closest('.provider-rule-id-copy-btn');
  if (copyButton) {
    await copyRule(copyButton.dataset.section, Number(copyButton.dataset.index));
    return;
  }
  const renameButton = target.closest('.provider-rule-id-rename-btn');
  if (renameButton) {
    await renameRuleId(
      renameButton.dataset.section,
      Number(renameButton.dataset.index),
      renameButton.dataset.ruleId || ''
    );
    return;
  }
  const disable = target.closest('.provider-rule-id-disable-btn');
  if (!disable && !target.closest('.provider-rule-id-restore-btn')) return;
  const item = target.closest('.rule-switch-entry');
  const ruleId = item?.dataset?.ruleId || item?.dataset?.runtimeId;
  if (!ruleId) return;
  const equivalentIds = readHiddenJson(item, '.rule-switch-disable-keys', []);
  const pinTarget = readHiddenJson(item, '.rule-switch-pin-target', null);
  if (!disable) {
    await switchRuleOff(ruleId, false, equivalentIds, pinTarget);
    return;
  }
  const disableKey = await chooseDisableKey(
    item.dataset.providerName || '',
    item.dataset.scopeId || '',
    item.dataset.canonicalId || ''
  );
  if (disableKey) await switchRuleOff(disableKey, true, equivalentIds, pinTarget);
}
