/*
 * Linkumori — src/pages/custom-rules/rule-ids.js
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
 * Rule ids and rule switches. Every rule has an id (its own "id", or one
 * generated from its list and text, the way the engine generates it). A
 * rule is switched off by storing a disable key, "<scope>::<ruleId>" or
 * "<provider>::<ruleId>", in linkumori_disabled_rule_ids. A rule without an
 * "id" gets a stable one before it is first switched off: written onto the
 * rule when it is a custom rule, or kept as a pin otherwise
 * (src/shared/linkumori_rule_pins.js).
 */

import { applyRuleChanges } from './import-exclusions.js';
import { recolorEditor } from './json-highlight.js';
import { drawLintPanel } from './lint.js';
import { refreshSourceCounts } from './provider-import.js';
import { asPatternList } from './rule-syntax.js';
import { updateDisabledCount } from './rules-status.js';
import { refreshRunOrderSoon } from './run-order.js';
import { state } from './state.js';
import { askBackground, byId, escapeHtml, i18n, isRecordObject, setHTMLContent, setEditorStatus } from './utils.js';

const DISABLED_IDS_KEY = 'linkumori_disabled_rule_ids';
const ID_LISTS = ['rules', 'rawRules', 'referral', 'redirections', 'paramRedirects', 'exceptions'];
const KIND_FOR_SECTION = { rawRules: 'raw', redirections: 'redirection', exceptions: 'exception' };

function parseDisabledIds(value) {
  if (!value) return [];
  if (typeof value === 'string') {
    try {
      return parseDisabledIds(JSON.parse(value));
    } catch (_) {
      return value
        .split(/\r?\n/)
        .map(ruleId => ruleId.trim())
        .filter(Boolean);
    }
  }
  return Array.isArray(value) ? [...new Set(value.map(ruleId => String(ruleId || '').trim()).filter(Boolean))] : [];
}

export async function readSwitchedOff() {
  try {
    state.disabledProviderRuleIds = parseDisabledIds(await askBackground('fetchSetting', DISABLED_IDS_KEY));
  } catch (_) {
    state.disabledProviderRuleIds = [];
  }
  try {
    state.providerRuleIdPins = LinkumoriIdPins.tidyPins(await askBackground('fetchSetting', LinkumoriIdPins.PINS_KEY));
  } catch (_) {
    state.providerRuleIdPins = [];
  }
}

export const writeSwitchedOff = () =>
  askBackground('writeSetting', DISABLED_IDS_KEY, JSON.stringify(state.disabledProviderRuleIds));

export const writePins = () => askBackground('writeSetting', LinkumoriIdPins.PINS_KEY, state.providerRuleIdPins);

export async function readRunningRules() {
  try {
    const snapshot = await askBackground('getProviderSnapshot');
    state.providerSnapshotCache = snapshot && typeof snapshot === 'object' ? snapshot : null;
  } catch (_) {
    state.providerSnapshotCache = null;
  }
}

export const keyByProvider = (providerName, ruleId) => `${providerName}::${ruleId}`;
export const keyByScope = (scopeId, ruleId) => `${scopeId}::${ruleId}`;

export function scopesOfProvider(providerName, provider) {
  const regexPattern = typeof provider?.regexPattern === 'string' ? provider.regexPattern.trim() : '';
  if (regexPattern) return [`regexPattern:${regexPattern}`];
  const domains = [...new Set(asPatternList(provider?.domainPatterns))];
  return domains.length > 0 ? domains.map(pattern => `domainPattern:${pattern}`) : [providerName];
}

export function switchKeysFor(scopeId, ruleId, providerName = '') {
  return [scopeId ? keyByScope(scopeId, ruleId) : '', providerName ? keyByProvider(providerName, ruleId) : ''].filter(
    Boolean
  );
}

function collectRuleIdEntries(providerName, provider) {
  if (!providerName || !provider || typeof provider !== 'object') return [];
  const scopeIds = scopesOfProvider(providerName, provider);
  const assignedIds = LinkumoriIdentity.idsForProvider(provider);
  const pinnedIds = LinkumoriIdPins.matchPins(
    provider,
    state.providerRuleIdPins.filter(pin => pin.provider === providerName)
  ).overrides;
  const disabledIds = new Set(state.disabledProviderRuleIds);
  const entries = [];
  for (const section of ID_LISTS) {
    if (!Array.isArray(provider[section])) continue;
    const listed = new Set();
    provider[section].forEach((rule, index) => {
      const text = LinkumoriIdentity.textOfRule(rule);
      const generated = assignedIds[section][index];
      const pinnedId = generated?.generated ? pinnedIds.get(`${section}\u0000${text}`) : null;
      const assigned = pinnedId ? { id: pinnedId, generated: true } : generated;
      if (!assigned || listed.has(assigned.id)) return;
      if ((section === 'exceptions' || section === 'redirections') && text.trim().startsWith('|')) return;
      listed.add(assigned.id);
      for (const scopeId of scopeIds) {
        const disableKeys = switchKeysFor(scopeId, assigned.id, providerName);
        entries.push({
          section,
          index,
          id: assigned.id,
          generated: assigned.generated,
          runtimeId: keyByScope(scopeId, assigned.id),
          scopeId,
          providerName,
          disableKeys,
          kind: KIND_FOR_SECTION[section] || 'field',
          match: text,
          disabled: disableKeys.some(key => disabledIds.has(key))
        });
      }
    });
  }
  return entries;
}

function renderRuleIdRow(entry) {
  const pinTarget = {
    providerName: entry.providerName,
    section: entry.section,
    ruleId: entry.id,
    match: entry.match,
    generated: entry.generated
  };
  const details = `${entry.providerName ? `${entry.providerName} · ` : ''}${entry.section} · ${entry.kind}${entry.scopeId ? ` · ${entry.scopeId}` : ''}${entry.match ? ` · ${entry.match}` : ''}`;
  const section = escapeHtml(entry.section);
  return `
            <li class="parked-entry rule-switch-entry" data-rule-id="${escapeHtml(entry.runtimeId)}" data-runtime-id="${escapeHtml(entry.runtimeId)}" data-provider-name="${escapeHtml(entry.providerName)}" data-scope-id="${escapeHtml(entry.scopeId)}" data-canonical-id="${escapeHtml(entry.id)}">
                <input type="hidden" class="rule-switch-disable-keys" value="${escapeHtml(JSON.stringify(entry.disableKeys))}">
                <input type="hidden" class="rule-switch-pin-target" value="${escapeHtml(JSON.stringify(pinTarget))}">
                <span class="parked-signature" title="${escapeHtml(entry.runtimeId)}">
                    <strong>${escapeHtml(entry.id)}</strong>
                    <span class="parked-source">${escapeHtml(details)}</span>
                </span>
                <span class="rule-switch-tools">
                    <button type="button" class="btn button-kind-sm button-kind-secondary provider-rule-id-copy-btn" data-section="${section}" data-index="${entry.index}">
                        ${i18n('editor_copy_rule')}
                    </button>
                    <button type="button" class="btn button-kind-sm button-kind-secondary provider-rule-id-rename-btn" data-section="${section}" data-index="${entry.index}" data-rule-id="${escapeHtml(entry.id)}">
                        ${i18n('editor_rename_rule_id')}
                    </button>
                    <button type="button" class="btn button-kind-sm ${entry.disabled ? 'button-kind-secondary provider-rule-id-restore-btn' : 'button-kind-caution provider-rule-id-disable-btn'}">
                        ${entry.disabled ? i18n('provider_import_disabled_restore') : i18n('provider_import_disable')}
                    </button>
                </span>
            </li>
        `;
}

const helpBlock = key => `
            <div class="code-key-bar-hint">${i18n(key)}</div>
        `;

export function drawRuleIds() {
  const jsonEditor = byId('lk-code-editor');
  if (!state.currentProvider || !jsonEditor) return;
  drawLintPanel(jsonEditor.value);
  const container = byId('rule-switch-controls');
  try {
    const provider = JSON.parse(jsonEditor.value);
    if (!container) return;
    const entries = collectRuleIdEntries(state.currentProvider, provider);
    setHTMLContent(
      container,
      entries.length === 0
        ? helpBlock('provider_import_no_rule_ids')
        : `
        <ul class="parked-items">${entries.map(renderRuleIdRow).join('')}</ul>
    `
    );
  } catch (_) {
    if (!container) return;
    setHTMLContent(
      container,
      `
                <div class="code-key-bar-hint">${i18n('provider_import_rule_ids_require_valid_json')}</div>
            `
    );
  }
}

function customProviderWith(providerName, section, match) {
  const providers = isRecordObject(state.customRules?.providers) ? state.customRules.providers : {};
  const candidates = new Set([providerName, String(providerName || '').replace(/_\d+$/, '')]);
  return (
    [...candidates].find(
      name =>
        isRecordObject(providers[name]) &&
        Array.isArray(providers[name][section]) &&
        providers[name][section].some(rule => LinkumoriIdentity.textOfRule(rule) === match)
    ) || null
  );
}

export function fixIdsIn(provider, section, match, ruleId) {
  if (!isRecordObject(provider)) return false;
  const assignedIds = LinkumoriIdentity.idsForProvider(provider);
  const base = LinkumoriIdentity.plainIdFor(section, match);
  let changed = false;
  for (const list of LinkumoriIdentity.ID_LISTS) {
    if (!Array.isArray(provider[list])) continue;
    provider[list] = provider[list].map((rule, index) => {
      const assigned = assignedIds[list][index];
      if (!assigned?.generated) return rule;
      const text = LinkumoriIdentity.textOfRule(rule);
      const isTarget = list === section && text === match;
      if (!isTarget && LinkumoriIdentity.plainIdFor(list, text) !== base) return rule;
      const id = isTarget && ruleId ? ruleId : assigned.id;
      changed = true;
      return typeof rule === 'string' ? { id, matchPattern: rule } : { id, ...rule };
    });
  }
  return changed;
}

function fixIdsInEditor(providerName, section, match, ruleId) {
  const jsonEditor = byId('lk-code-editor');
  if (!jsonEditor || !providerName || providerName !== state.currentProvider) return false;
  let provider;
  try {
    provider = JSON.parse(jsonEditor.value);
  } catch (_) {
    return false;
  }
  if (!fixIdsIn(provider, section, match, ruleId)) return false;
  jsonEditor.value = JSON.stringify(provider, null, 2);
  recolorEditor(jsonEditor);
  refreshRunOrderSoon();
  return true;
}

async function currentRuleListId() {
  try {
    const source = (await askBackground('fetchSetting', 'mergeStats'))?.source;
    return typeof source === 'string' && source ? source : 'built-in';
  } catch (_) {
    return 'built-in';
  }
}

// Returns true when the rule id was written into a custom provider, which
// changes the custom rules and so needs the rules merged again. With save
// false the pins and custom rules change in memory only, for the caller to
// save together with the rest.
async function keepIdStable(target, disableKey, save = true) {
  if (!target?.generated || !target.ruleId || !target.match || !target.providerName) return false;
  const existing = LinkumoriIdPins.pinOf(state.providerRuleIdPins, target.providerName, target.ruleId);
  if (existing) {
    if (!existing.disableKeys.includes(disableKey)) {
      existing.disableKeys.push(disableKey);
      if (save) await writePins();
    }
    return false;
  }

  const { providerName, section, match, ruleId } = target;
  const customName = customProviderWith(providerName, section, match);
  if (customName) {
    fixIdsIn(state.customRules.providers[customName], section, match, ruleId);
    fixIdsInEditor(customName, section, match, ruleId);
    if (save) await askBackground('writeSetting', 'custom_rules', JSON.stringify(state.customRules));
    return true;
  }
  if (fixIdsInEditor(providerName, section, match, ruleId)) {
    state.hasUnsavedChanges = true;
    setEditorStatus('valid', i18n('status_valid_json_unsaved'));
    return false;
  }
  state.providerRuleIdPins = LinkumoriIdPins.mergePin(
    state.providerRuleIdPins,
    LinkumoriIdPins.pinFor({
      provider: providerName,
      section,
      generatedId: ruleId,
      text: match,
      sourceListId: await currentRuleListId(),
      disableKeys: [disableKey]
    })
  );
  if (save) await writePins();
  return false;
}

export const preparePinForDisable = (target, disableKey) => keepIdStable(target, disableKey, false);

// Drops switches from the pins that are no longer in the disabled list.
// Returns true when a pin changed.
export function trimPinsToDisabledIds() {
  const disabled = new Set(state.disabledProviderRuleIds);
  let changed = false;
  for (const pin of state.providerRuleIdPins) {
    const kept = pin.disableKeys.filter(key => disabled.has(key));
    if (kept.length === pin.disableKeys.length) continue;
    pin.disableKeys = kept;
    changed = true;
  }
  return changed;
}

export async function trimPins() {
  if (trimPinsToDisabledIds()) await writePins();
}

// The background rebuilds its rules by itself when the disabled list or the
// pins are saved. A full reload is needed only when the custom rules changed:
// it reads every rule file again and downloads the remote ones.
export async function applyRuleIdSwitch(customRulesChanged = false) {
  if (customRulesChanged) await applyRuleChanges();
  else updateDisabledCount();
}

export async function switchRuleOff(ruleId, shouldDisable, equivalentIds = [], pinTarget = null) {
  const key = String(ruleId || '').trim();
  if (!key) return;
  const disabled = new Set(state.disabledProviderRuleIds);
  let customRulesChanged = false;
  if (shouldDisable) {
    customRulesChanged = await keepIdStable(pinTarget, key);
    disabled.add(key);
  } else {
    disabled.delete(key);
    equivalentIds.forEach(id => disabled.delete(id));
  }
  state.disabledProviderRuleIds = Array.from(disabled);
  await writeSwitchedOff();
  if (!shouldDisable) await trimPins();
  await applyRuleIdSwitch(customRulesChanged);
  refreshSourceCounts();
  drawRuleIds();
  return customRulesChanged;
}
