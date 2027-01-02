/*
 * Linkumori — src/pages/custom-rules/main.js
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
 * Entry point of the custom rules editor (the Custom Rules tab of
 * ui/html/settings.html).
 */

import { initializeApp, initializeTheme } from './app.js';
import { isDisabledRulesPageShown, drawDisabledRules } from './disabled-rules-page.js';
import { readSwitchedOff, readRunningRules } from './rule-ids.js';
import { refreshRulesStatus } from './rules-status.js';
import { state } from './state.js';
import { readCustomRules } from './store.js';
import { THEME_SETTING, adoptTheme } from './utils.js';
import { loadWhitelist } from './whitelist.js';

const RULE_STORAGE_KEYS = [
  'LinkumoriRulesData',
  'custom_rules',
  'linkumori_disabled_rule_ids',
  'linkumori_rule_id_pins',
  'mergeStats',
  'rulesLoadState'
];

initializeTheme();

document.addEventListener('DOMContentLoaded', () => {
  initializeTheme();
  initializeApp();
});

if (typeof browser !== 'undefined' && browser.storage?.onChanged) {
  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    const theme = changes[THEME_SETTING]?.newValue;
    if (theme) {
      adoptTheme(theme);
    }
    if (!RULE_STORAGE_KEYS.some(key => Object.prototype.hasOwnProperty.call(changes, key))) return;
    void refreshRulesStatus();
    if (isDisabledRulesPageShown()) {
      Promise.all([readSwitchedOff(), readRunningRules()])
        .then(() => drawDisabledRules())
        .catch(() => {});
    }
  });
}

// After an import or a reset the stored rules and whitelists are new, so an
// open provider is closed and everything is read again.
document.addEventListener('linkumori:settings-applied', event => {
  if (!event.detail?.replaced) return;
  Object.assign(state, {
    currentProvider: null,
    isEditing: false,
    hasUnsavedChanges: false,
    providerSnapshotCache: null
  });
  void readCustomRules();
  void loadWhitelist();
});
