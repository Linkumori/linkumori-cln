/*
 * Linkumori — src/background/linkumori_rule_pipeline.js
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
 * The sequence a provider's rules run in, and what happens to duplicates:
 * raw rules, then rules, then referral rules, each list from top to bottom;
 * an entry with the same text as an earlier one replaces it, in its place.
 */
(function (root) {
  'use strict';
  const asRule = entry =>
    typeof entry === 'string' ? { matchPattern: entry } : entry && typeof entry === 'object' ? entry : {};
  function isFilter(text) {
    return /\$removeparam(?:=|,|$)/i.test(String(text || ''));
  }
  function isRawException(text) {
    return String(text || '').startsWith('@@') && !!root.LinkumoriRemoveParam?.splitRawRule(String(text || ''));
  }
  const listOf = (provider, section) => (Array.isArray(provider[section]) ? provider[section] : []);
  function idsOf(provider) {
    try {
      return root.LinkumoriIdentity.idsForProvider(provider);
    } catch (_) {
      return {};
    }
  }
  function entries(provider = {}, includeReferral = true) {
    const ids = idsOf(provider);
    const definitions = section =>
      listOf(provider, section).map((entry, index) => {
        const rule = asRule(entry);
        return {
          section,
          rule,
          text: String(rule.matchPattern || ''),
          index,
          id: rule.id || ids[section]?.[index]?.id || '',
          stage: section === 'rawRules' ? 0 : 1,
          referral: section === 'referral' || (section === 'rules' && rule.referral === true)
        };
      });
    const rules = definitions('rules');
    const sequence = [
      ...definitions('rawRules').filter(item => !isRawException(item.text)),
      ...rules.filter(item => !item.referral),
      ...rules.filter(item => item.referral),
      ...definitions('referral')
    ].filter(item => item.text && !isFilter(item.text) && item.rule.active !== false);

    // A Map keeps a replaced entry's place. The switches of every definition
    // work on the one that runs.
    const running = new Map();
    for (const item of sequence) {
      if (item.referral && !includeReferral) continue;
      const key = `${item.stage}\u0000${item.text}`;
      const own = [item.id, ...(Array.isArray(item.rule.aliases) ? item.rule.aliases : [])].filter(Boolean);
      const activationIds = [...new Set([...(running.get(key)?.activationIds || []), ...own])];
      running.set(key, { ...item, activationIds, replacedIds: activationIds.filter(id => id !== item.id) });
    }
    return [...running.values()].map((item, position) => ({ ...item, position }));
  }
  function removeParamEntries(provider = {}) {
    const entries = [];
    for (const section of ['rules', 'referral'])
      for (const [index, raw] of (Array.isArray(provider[section]) ? provider[section] : []).entries()) {
        const rule = asRule(raw),
          text = String(rule.matchPattern || '');
        if (isFilter(text))
          entries.push({
            section,
            rule,
            text,
            referral: section === 'referral' || rule.referral === true,
            index
          });
      }
    return entries;
  }
  root.LinkumoriRulePipeline = Object.freeze({
    entries,
    removeParamEntries,
    isFilter,
    isRawException
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
