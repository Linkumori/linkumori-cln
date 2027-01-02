/*
 * Linkumori — src/background/linkumori_rule_activation.js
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
 * Rule switch state shared by the engine and rule-management pages.
 */
(function (root) {
  'use strict';
  function key(scope, id) {
    return `${scope}::${id}`;
  }
  function isEnabled(scope, rule, disabled = root.liveSettings?.linkumori_disabled_rule_ids) {
    if (rule?.active === false) return false;
    if (!rule?.id || !Array.isArray(disabled)) return true;
    const ids = [rule.id, ...(Array.isArray(rule.aliases) ? rule.aliases : [])];
    return !ids.some(id => disabled.includes(key(scope, id)));
  }
  function snapshot(providers = {}) {
    const entries = [];
    for (const [name, data] of Object.entries(providers)) {
      for (const section of ['rules', 'referral', 'rawRules', 'redirections', 'paramRedirects']) {
        (Array.isArray(data?.[section]) ? data[section] : []).forEach(rule => {
          const item = typeof rule === 'string' ? { matchPattern: rule } : rule;
          entries.push({
            scope: name,
            section,
            id: item.id || '',
            aliases: item.aliases || [],
            matchPattern: item.matchPattern || '',
            active: item.active !== false
          });
        });
      }
    }
    return entries;
  }
  root.LinkumoriRuleActivation = Object.freeze({ key, isEnabled, snapshot });
})(typeof globalThis !== 'undefined' ? globalThis : this);
