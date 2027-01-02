/*
 * Linkumori — src/shared/linkumori_rule_patches.js
 * Copyright (c) 2026–2027 Subham Mahesh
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
 * A remote rule file can carry a top-level "patches" array. Each patch
 * replaces one existing rule, found by the same "provider::id" key the
 * rule on/off toggles use, with a new definition:
 *
 *   { "target": "amazon::field-qid", "section": "rules",
 *     "replace": { "matchPattern": "qid", "resourceTypes": ["main_frame"] } }
 *
 * See docs/filter-syntax.md §Rule patches.
 *
 * Loaded as a classic script (background) and imported by
 * linkumori.js; all read globalThis.LinkumoriReplacements.
 * Needs globalThis.LinkumoriIdentity.
 */
(function (root) {
  'use strict';

  const PATCH_FIELDS = Object.freeze(['target', 'section', 'replace', 'description']);
  const MARK = Object.freeze({
    activation: '_linkumoriActivationIds',
    source: '_linkumoriSource',
    noRedirect: '_linkumoriNoRedirect'
  });
  const redirectLists = () => root.LinkumoriRuleFormat.REDIRECT_LISTS;
  const sectionsWithIds = () => root.LinkumoriIdentity.ID_LISTS;

  const isRecord = root.LinkumoriRuleFormat.isObject;
  const arrayOr = (value, fallback = []) => (Array.isArray(value) ? value : fallback);
  const nonEmptyText = value => typeof value === 'string' && value !== '';
  const distinct = values => Array.from(new Set(values.filter(nonEmptyText)));
  const deepCopy = value => JSON.parse(JSON.stringify(value));

  // "<scope>::<rule id>" → { scope, ruleId }, or null when it is not one.
  function parsePatchTarget(target) {
    if (typeof target !== 'string') return null;
    const cut = target.lastIndexOf('::');
    if (cut < 1) return null;
    const scope = target.slice(0, cut).trim();
    const ruleId = target.slice(cut + 2).trim();
    return scope && ruleId && !ruleId.includes(':') ? { scope, ruleId } : null;
  }

  function replacementText(replace) {
    if (typeof replace === 'string') return replace.trim();
    return isRecord(replace) && typeof replace.matchPattern === 'string' ? replace.matchPattern.trim() : '';
  }

  function problemsWithReplace(replace, where) {
    if (!replacementText(replace)) {
      return [`${where}.replace must be a rule: non-empty text, or an object with a non-empty "matchPattern"`];
    }
    if (!isRecord(replace)) return [];
    const found = [];
    if (replace.id !== undefined && !(nonEmptyText(replace.id) && !replace.id.includes(':'))) {
      found.push(`${where}.replace.id must be non-empty text without ":"`);
    }
    const aliases = replace.aliases;
    if (aliases !== undefined && !(Array.isArray(aliases) && aliases.every(nonEmptyText))) {
      found.push(`${where}.replace.aliases must be an array of non-empty text`);
    }
    return found;
  }

  function patchIssues(patches) {
    if (patches === undefined) return [];
    if (!Array.isArray(patches)) return ['"patches" must be an array'];
    const sections = sectionsWithIds();
    const quotedSections = sections.map(name => '"' + name + '"').join(', ');
    return patches.flatMap((patch, index) => {
      const where = 'patches[' + index + ']';
      if (!isRecord(patch)) return [`${where} must be an object`];
      const found = Object.keys(patch)
        .filter(key => !PATCH_FIELDS.includes(key))
        .map(key => `${where} has unknown key "${key}"`);
      if (parsePatchTarget(patch.target) === null) {
        found.push(`${where}.target must be "<provider>::<rule id>", like a rule toggle key`);
      }
      if (!sections.includes(patch.section)) found.push(`${where}.section must be one of ${quotedSections}`);
      if ('replace' in patch) found.push(...problemsWithReplace(patch.replace, where));
      else found.push(`${where} needs "replace": the rule that takes the target's place`);
      if ('description' in patch && typeof patch.description !== 'string') {
        found.push(`${where}.description must be a string`);
      }
      return found;
    });
  }

  function patchesAsRuleFile(patches) {
    const lists = {};
    for (const patch of arrayOr(patches)) {
      if (!isRecord(patch) || !sectionsWithIds().includes(patch.section) || !replacementText(patch.replace)) continue;
      (lists[patch.section] ||= []).push(patch.replace);
    }
    return { providers: Object.keys(lists).length ? { patches: lists } : {} };
  }

  // Every id a loaded rule answers to: generated or own id, aliases, and
  // the rule ids inside its activation keys.
  function idsOfRule(rule, slot) {
    const found = slot && slot.id ? [slot.id] : [];
    if (!isRecord(rule)) return found;
    if (nonEmptyText(rule.id)) found.push(rule.id);
    found.push(...arrayOr(rule.aliases).filter(nonEmptyText));
    for (const key of arrayOr(rule[MARK.activation])) {
      const text = String(key || '');
      const cut = text.lastIndexOf('::');
      if (cut !== -1) found.push(text.slice(cut + 2));
    }
    return found;
  }

  function buildReplacement(patch, oldRule, oldId, scopeIds, patchSet) {
    const rule = typeof patch.replace === 'string' ? { matchPattern: patch.replace.trim() } : deepCopy(patch.replace);
    const previous = isRecord(oldRule) ? oldRule : {};
    if (!nonEmptyText(rule.id)) rule.id = oldId;

    const aliases = distinct([...arrayOr(rule.aliases), oldId, ...arrayOr(previous.aliases)]).filter(
      alias => alias !== rule.id
    );
    if (aliases.length) rule.aliases = aliases;
    else delete rule.aliases;

    const activation = scopeIds.map(scope => scope + '::' + rule.id);
    rule[MARK.activation] = distinct(arrayOr(previous[MARK.activation]).concat(activation));
    if (patchSet.source) rule[MARK.source] = patchSet.source;
    if (patch.section === 'rawRules' && !patchSet.capabilities.includes('redirect')) rule[MARK.noRedirect] = true;
    return rule;
  }

  function patchProvider(providerName, providerData, patch, target, patchSet, options) {
    const data = options.attachActivationIds(providerName, providerData);
    const list = arrayOr(data[patch.section]);
    const slots = root.LinkumoriIdentity.idsForProvider(data)[patch.section] || [];
    const hits = list.flatMap((rule, index) => (idsOfRule(rule, slots[index]).includes(target.ruleId) ? [index] : []));
    if (!hits.length) return null;

    const [keep, ...extras] = hits;
    const oldRule = list[keep];
    const oldId = (isRecord(oldRule) && nonEmptyText(oldRule.id) && oldRule.id) || slots[keep]?.id || target.ruleId;
    const replacement = buildReplacement(patch, oldRule, oldId, options.getScopeIds(providerName, data), patchSet);
    // Later matches are dropped; their activation keys move to the replacement.
    for (const index of extras) {
      const extra = list[index];
      if (isRecord(extra) && Array.isArray(extra[MARK.activation])) {
        replacement[MARK.activation] = distinct(replacement[MARK.activation].concat(extra[MARK.activation]));
      }
    }
    const dropped = new Set(extras);
    data[patch.section] = list.flatMap((rule, index) =>
      index === keep ? [replacement] : dropped.has(index) ? [] : [rule]
    );
    return data;
  }

  function applyPatch(patch, set, providers, options) {
    const report = {
      source: set.source,
      target: patch && patch.target,
      section: patch && patch.section,
      providers: []
    };
    const target = parsePatchTarget(patch && patch.target);
    if (!target) return Object.assign(report, { status: 'skipped', message: 'invalid target' });
    if (redirectLists().includes(patch.section) && !set.capabilities.includes('redirect')) {
      return Object.assign(report, {
        status: 'skipped',
        message: 'needs the "redirect" capability, which this file has not been given'
      });
    }
    for (const providerName of Object.keys(providers)) {
      const providerData = providers[providerName];
      if (!isRecord(providerData)) continue;
      const inScope =
        providerName === target.scope || options.getScopeIds(providerName, providerData).includes(target.scope);
      if (!inScope) continue;
      const patched = patchProvider(providerName, providerData, patch, target, set, options);
      if (patched) {
        providers[providerName] = patched;
        report.providers.push(providerName);
      }
    }
    return report.providers.length
      ? Object.assign(report, { status: 'applied', message: 'replaced in ' + report.providers.join(', ') })
      : Object.assign(report, { status: 'unmatched', message: 'no loaded rule has this provider and id' });
  }

  function replaceRules(rulesData, patchSets, options) {
    const results = [];
    if (!(isRecord(rulesData) && isRecord(rulesData.providers) && Array.isArray(patchSets))) {
      return { rules: rulesData, results };
    }
    const providers = Object.assign({}, rulesData.providers);
    for (const patchSet of patchSets) {
      const patches = arrayOr(patchSet && patchSet.patches);
      const capabilities = arrayOr(patchSet.capabilities);
      const set = { source: patchSet.source || null, capabilities };
      for (const patch of patches) results.push(applyPatch(patch, set, providers, options));
    }
    return { rules: Object.assign({}, rulesData, { providers }), results };
  }

  root.LinkumoriReplacements = Object.freeze({
    PATCH_FIELDS,
    replaceRules,
    patchIssues,
    patchesAsRuleFile,
    parsePatchTarget
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
