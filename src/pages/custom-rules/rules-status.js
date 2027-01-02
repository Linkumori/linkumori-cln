/*
 * Linkumori — src/pages/custom-rules/rules-status.js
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
 * The rules status summary: provider counts and how the rules were loaded.
 */

import { readSwitchedOff } from './rule-ids.js';
import { state } from './state.js';
import { askBackground, byId, numberForReader, i18n } from './utils.js';

const LOAD_STATE_KEYS = Object.freeze({
  remote_verified: 'hash_status_remote_verified',
  remote_built_in_merged: 'hash_status_remote_built_in_merged',
  remote_built_in_merged_custom: 'hash_status_remote_built_in_merged_custom',
  remote_failed: 'hash_status_remote_failed',
  hash_url_missing: 'hash_status_hash_url_missing',
  remote_rules_loaded: 'remote_rules_loaded',
  remote_custom_rules_merged: 'hash_status_remote_custom_merged',
  bundled_rules_loaded: 'status_builtin_only',
  bundled_rules_fallback: 'hash_status_bundled_rules_fallback',
  custom_only_loaded: 'hash_status_custom_only_loaded',
  custom_only_no_rules: 'hash_status_custom_only_no_rules',
  bundled_fallback_loaded: 'hash_status_bundled_fallback_loaded',
  fallback_rules_used: 'status_using_fallback',
  fallback_rules_used_after_remote_failure: 'status_using_fallback',
  fallback_rules_loaded: 'status_using_fallback',
  cached_rules_used: 'status_using_cached',
  cache_remote_rules_after_remote_failure: 'hash_status_cache_remote_rules',
  cache_remote_rules_after_bundled_failure: 'hash_status_cache_remote_rules',
  cache_remote_built_in_merged: 'hash_status_cache_remote_built_in_merged',
  cache_remote_custom_rules_after_remote_failure: 'hash_status_cache_remote_custom_rules',
  cache_remote_custom_rules_after_bundled_failure: 'hash_status_cache_remote_custom_rules',
  cache_remote_built_in_merged_custom: 'hash_status_cache_remote_built_in_merged_custom',
  custom_rules_merged: 'status_custom_merged',
  custom_rules_failed: 'status_custom_failed'
});

const COUNT_IDS = ['custom-count', 'builtin-count', 'total-count', 'disabled-count'];

let statusRequest = 0;
let disabledProviders = 0;

function loadStateText(rulesLoadState) {
  if (!rulesLoadState) return i18n('status_unknown');
  const key = Object.prototype.hasOwnProperty.call(LOAD_STATE_KEYS, rulesLoadState)
    ? LOAD_STATE_KEYS[rulesLoadState]
    : null;
  return key ? i18n(key) : rulesLoadState;
}

function setText(id, text) {
  const element = byId(id);
  if (element) element.textContent = text;
}

function showStats(stats) {
  const loading = stats.rulesLoadState === 'bundled_rules_pending';
  const show = (id, count) => setText(id, loading ? i18n('status_loading') : numberForReader(count));
  show('custom-count', stats.customProviders ?? 0);
  show('builtin-count', stats.builtInProviders ?? 0);
  show('total-count', stats.totalProviders ?? stats.runtimeProviders ?? 0);
  disabledProviders = Number(stats.disabledProviders || 0);
  show('disabled-count', disabledProviders + state.disabledProviderRuleIds.length);
  setText('merge-status', loading ? i18n('status_loading') : loadStateText(stats.rulesLoadState));
}

export async function refreshRulesStatus() {
  const request = ++statusRequest;
  try {
    await Promise.allSettled([readSwitchedOff()]);
    const response = await askBackground('ownRulesSummary');
    if (request !== statusRequest) return;
    if (!response) throw new Error('The background did not return rule statistics');
    showStats(response);
  } catch (_) {
    if (request !== statusRequest) return;
    COUNT_IDS.forEach(id => setText(id, '?'));
    setText('merge-status', i18n('status_unavailable'));
  }
}

// Switching a rule id on or off changes only the disabled count; the other
// figures come from the merged rules, which stay the same.
export function updateDisabledCount() {
  setText('disabled-count', numberForReader(disabledProviders + state.disabledProviderRuleIds.length));
}
