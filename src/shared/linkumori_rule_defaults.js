/*
 * Linkumori — src/shared/linkumori_rule_defaults.js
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
 * Values set once for many rules of a file.
 *
 * A source file can have one top-level "resourceTypes" list: the request
 * types of every rule that sets none itself. The CLI and the import write
 * it into the rules, so a loaded file never has it. Everything else that is
 * meant for many rules is set on their provider.
 *
 * The settings "defaultRequestTypes" ("all", or a list) and
 * "requestTypesOverride" (Feature Settings) are the user's own choice of
 * request types: for rules that name none, or with the override for all rules.
 *
 * Older files could have a "defaults" block instead, and "ruleSets" that
 * several providers used. Saved custom rules may still hold them:
 * updateOldFile writes both into the rules, so they keep doing what they did.
 *
 * Read by the extension and linkumori.js as globalThis.LinkumoriRuleValues.
 */
(function (root) {
  'use strict';

  const { LISTS_WITH_RULES, REQUEST_TYPES, expandShortFilters, placeByOrder } = root.LinkumoriRuleFormat;
  const LISTS_TO_FILL = Object.freeze(LISTS_WITH_RULES.filter(name => name !== 'exceptions'));
  const OLD_KEYS = Object.freeze([
    'active',
    'description',
    'resourceTypes',
    'preprocessors',
    'exceptions',
    'cleanHistory'
  ]);
  const { isObject } = root.LinkumoriRuleFormat;
  const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const listOr = value => (Array.isArray(value) ? value : []);

  function fillRule(rule, values) {
    const filled = typeof rule === 'string' ? { matchPattern: rule } : rule;
    if (!isObject(filled) || typeof filled.matchPattern !== 'string') return rule;
    const missing = Object.keys(values).filter(key => !hasOwn(filled, key));
    if (!missing.length) return rule;
    return { ...filled, ...Object.fromEntries(missing.map(key => [key, structuredClone(values[key])])) };
  }

  // A blocking provider blocks before any rule is looked at, so it needs the
  // types and exceptions itself.
  function fillBlockingProvider(provider, { resourceTypes, exceptions }) {
    const next = { ...provider };
    if (resourceTypes && !listOr(provider.resourceTypes).length) {
      const ofRules = LISTS_TO_FILL.flatMap(list => listOr(provider[list])).flatMap(rule => listOr(rule.resourceTypes));
      next.resourceTypes = [...new Set([...resourceTypes, ...ofRules])];
    }
    if (exceptions) next.exceptions = [...new Set([...listOr(provider.exceptions), ...exceptions])];
    return next;
  }

  function fillProviders(providers, values) {
    if (!isObject(providers)) return providers;
    return Object.fromEntries(
      Object.entries(providers).map(([name, provider]) => {
        if (!isObject(provider)) return [name, provider];
        const { cleanHistory, ...rest } = values;
        const forRules = typeof provider.cleanHistory === 'boolean' || cleanHistory === undefined ? rest : values;
        const next = { ...provider };
        for (const list of LISTS_TO_FILL)
          if (Array.isArray(next[list])) next[list] = next[list].map(rule => fillRule(rule, forRules));
        return [name, next.block === true ? fillBlockingProvider(next, values) : next];
      })
    );
  }

  // Writes out what only a source file has.
  function writeOutSource(data) {
    const written = expandShortFilters(data);
    if (!isObject(written) || !hasOwn(written, 'resourceTypes')) return written;
    const { resourceTypes, ...rest } = written;
    if (rest.providers !== undefined) rest.providers = fillProviders(rest.providers, { resourceTypes });
    if (Array.isArray(rest.patches))
      rest.patches = rest.patches.map(patch =>
        isObject(patch) && patch.section !== 'exceptions'
          ? { ...patch, replace: fillRule(patch.replace, { resourceTypes }) }
          : patch
      );
    return rest;
  }

  // The values of an old "defaults" block that changed anything.
  function oldValues(defaults) {
    const values = {};
    for (const key of OLD_KEYS) {
      let value = isObject(defaults) ? defaults[key] : undefined;
      if (key === 'resourceTypes')
        value = listOr(value)
          .map(type => String(type).trim())
          .filter(type => type && !/^(?:ping|beacon)$/i.test(type));
      const isUnset = value === undefined || value === true || value === '' || (Array.isArray(value) && !value.length);
      if (!isUnset) values[key] = value;
    }
    return values;
  }

  // Older files could name lists of rules in a top-level "ruleSets" and put them
  // in a provider with { "include": "name" }. Each one is written into the
  // provider, in its place. A file with one that can't be found stays as it is,
  // so its rules aren't lost and the checks report it.
  function writeOutRuleSets(data) {
    const { ruleSets, ...rest } = data;
    if (!isObject(rest.providers)) return rest;
    const isInclude = entry => isObject(entry) && hasOwn(entry, 'include');
    let complete = true;
    const writeOut = entry => {
      if (!isInclude(entry)) return [entry];
      const entries = isObject(ruleSets) && hasOwn(ruleSets, entry.include) ? ruleSets[entry.include] : null;
      if (Array.isArray(entries) && !entries.some(isInclude)) return structuredClone(entries);
      complete = false;
      return [entry];
    };
    rest.providers = Object.fromEntries(
      Object.entries(rest.providers).map(([name, provider]) => {
        if (!isObject(provider)) return [name, provider];
        const next = { ...provider };
        for (const list of LISTS_WITH_RULES) if (Array.isArray(next[list])) next[list] = next[list].flatMap(writeOut);
        return [name, next];
      })
    );
    return complete ? rest : data;
  }

  function updateOldFile(data) {
    const written = isObject(data) && hasOwn(data, 'ruleSets') ? writeOutRuleSets(data) : data;
    if (isObject(written) && hasOwn(written, 'ruleSets')) return written;
    const placed = placeByOrder(written);
    if (!isObject(placed) || !hasOwn(placed, 'defaults')) return placed;
    const { defaults, ...rest } = placed;
    const values = oldValues(defaults);
    return Object.keys(values).length ? { ...rest, providers: fillProviders(rest.providers, values) } : rest;
  }

  // The types the built-in rules' source file sets for all its rules.
  const STANDARD_TYPES = Object.freeze(['main_frame', 'sub_frame', 'xmlhttprequest']);
  // What the forms offer. "ping" and "beacon" are left out: links in them are
  // blocked or left alone, not cleaned.
  const TYPES_ON_OFFER = Object.freeze([
    ...STANDARD_TYPES,
    ...REQUEST_TYPES.filter(type => ![...STANDARD_TYPES, 'document', 'subdocument', 'ping', 'beacon'].includes(type))
  ]);

  // Every type ticked, or none, is every request.
  function tidyDefaultTypes(value) {
    const types = TYPES_ON_OFFER.filter(type => listOr(value).includes(type));
    return types.length && types.length < TYPES_ON_OFFER.length ? types : 'all';
  }

  // True for a filter that names request types in its text, such as
  // "$removeparam=x,script".
  const namesTypes = text =>
    root.LinkumoriRemoveParam.removeparamOptionsIn(text).some(option =>
      REQUEST_TYPES.includes(option.replace(/^~/, '').toLowerCase())
    );

  // Puts the user's choice into finished providers. Without `override`, a
  // provider or rule that names request types keeps them.
  function useDefaultTypes(providers, choice, override = false) {
    const everyRequest = choice === 'all';
    if ((everyRequest && !override) || !isObject(providers)) return providers;
    const chooseFor = rule => {
      const text = typeof rule === 'string' ? rule : rule?.matchPattern;
      if (typeof text !== 'string') return rule;
      const named = listOr(rule.resourceTypes).length > 0;
      if (named && !override) return rule;
      const { resourceTypes, ...rest } = typeof rule === 'string' ? { matchPattern: rule } : rule;
      // An "@@" exception has to reach every filter it is there to stop.
      const wide = everyRequest || text.trim().startsWith('@@') || namesTypes(text);
      if (!wide) return { ...rest, resourceTypes: [...choice] };
      return named ? rest : rule;
    };
    return Object.fromEntries(
      Object.entries(providers).map(([name, provider]) => {
        if (!isObject(provider)) return [name, provider];
        if (!override && listOr(provider.resourceTypes).length) return [name, provider];
        const { resourceTypes, ...next } = provider;
        for (const list of LISTS_TO_FILL) if (Array.isArray(next[list])) next[list] = next[list].map(chooseFor);
        const blocks = next.block === true && !everyRequest;
        return [name, blocks ? fillBlockingProvider(next, { resourceTypes: choice }) : next];
      })
    );
  }

  root.LinkumoriRuleValues = Object.freeze({
    STANDARD_TYPES,
    TYPES_ON_OFFER,
    tidyDefaultTypes,
    useDefaultTypes,
    writeOutSource,
    updateOldFile
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
