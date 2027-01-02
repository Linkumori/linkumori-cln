/*
 * Linkumori — src/shared/linkumori_cln.js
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
 * The CLN 1.0 vocabulary in one place: the names a rule file may use and
 * the limits on them, as docs/filter-syntax.md defines them, and the check
 * that a file is in the written form the extension reads (it converts
 * nothing: no shorthand, no second spelling). It also writes out a source
 * file's "shortFilters", for the tools and the import. The engine,
 * lint-rules (linkumori.js), the custom rules editor and the standalone
 * rules editor all read their field lists from here, so a new key is added
 * once. Published as globalThis.LinkumoriRuleFormat; load it before the other
 * shared rule modules.
 *
 * Lists whose order means something (the order rule ids are assigned in,
 * the run order, the editor's buttons) stay with the code that uses them.
 */
(function (root) {
  'use strict';
  const list = (...items) => Object.freeze(items);

  const TOP_LEVEL_KEYS = list('cln', 'metadata', 'providers', 'resourceTypes', 'shortFilters', 'patches');

  const LISTS_WITH_RULES = list('rules', 'referral', 'rawRules', 'exceptions', 'redirections', 'paramRedirects');
  const REDIRECT_LISTS = list('redirections', 'paramRedirects');
  const ORDERABLE_LISTS = list('rules', 'rawRules', 'referral');
  const REFERRAL_KEY_LISTS = list('rules', 'referral');

  const PROVIDER_BOOLEANS = list('block', 'redirectTab', 'cleanHistory', 'active');
  const LIST_FIELDS = list(...LISTS_WITH_RULES, 'domainPatterns', 'hostHints', 'methods', 'resourceTypes');
  const FIELDS_OF_PROVIDER = list(
    'domainPatterns',
    'regexPattern',
    'hostHints',
    ...LISTS_WITH_RULES,
    ...PROVIDER_BOOLEANS,
    'methods',
    'resourceTypes'
  );

  const RULE_KEYS = list(
    'id',
    'aliases',
    'matchPattern',
    'replacePattern',
    'preprocessors',
    'defaultScheme',
    'decodeTarget',
    'resourceTypes',
    'exceptions',
    'referral',
    'active',
    'flags',
    'cleanHistory',
    'description',
    'targetId'
  );
  const REDIRECT_RULE_OBJECT_KEYS = list('defaultScheme', 'decodeTarget');
  const DEFAULT_SCHEMES = list('https', 'http');

  const STEP_TYPES = list(
    'urlEncode',
    'urlDecode',
    'formDecode',
    'doubleUrlEncode',
    'doubleUrlDecode',
    'base64Encode',
    'base64Decode',
    'base64UrlDecode'
  );
  const MOST_STEPS = 16;

  const HTTP_METHODS = list('GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE', 'CONNECT');
  const REQUEST_TYPES = list(
    'document',
    'subdocument',
    'main_frame',
    'sub_frame',
    'script',
    'stylesheet',
    'image',
    'imageset',
    'media',
    'font',
    'object',
    'object_subrequest',
    'xmlhttprequest',
    'websocket',
    'ping',
    'beacon',
    'csp_report',
    'speculative',
    'web_manifest',
    'xml_dtd',
    'xslt',
    'other'
  );
  const NAME_RULE_LISTS = list('rules', 'referral', 'paramRedirects');
  const ACTION_LISTS = list('rules', 'referral', 'rawRules', 'redirections', 'paramRedirects');

  // A plain record: not null and not a list. Shared by every file that reads rules.
  const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const isInternalKey = key => key.startsWith('_linkumori');

  function ruleFormProblems(rule, where) {
    const problems = [];
    if (hasOwn(rule, 'include'))
      problems.push(`${where}: "include" is no longer used; write the rules into the provider`);
    if (hasOwn(rule, 'resourceTypes') && (!Array.isArray(rule.resourceTypes) || rule.resourceTypes.includes('all')))
      problems.push(`${where}.resourceTypes must be a list of types; leave it out for every type`);
    if (Array.isArray(rule.preprocessors))
      rule.preprocessors.forEach((step, index) => {
        if (isObject(step) && hasOwn(step, 'inputs') && !Array.isArray(step.inputs))
          problems.push(`${where}.preprocessors[${index}].inputs must be a list; leave it out for every value`);
      });
    return problems;
  }

  function findWrittenFormProblems(data, { file = true, remote = false } = {}) {
    if (!isObject(data)) return [];
    const problems = [];
    if (file && !hasOwn(data, 'cln')) problems.push('A rule file needs "cln": "1.0"');
    if (!file && hasOwn(data, 'shortFilters'))
      problems.push('Custom rules cannot have "shortFilters"; write each $removeparam filter in full');
    if (!file && hasOwn(data, 'resourceTypes'))
      problems.push('Custom rules cannot have a "resourceTypes" for the whole file; set it on each provider');
    if (remote) {
      for (const key of ['resourceTypes', 'shortFilters'])
        if (hasOwn(data, key))
          problems.push(
            `A remote file cannot have "${key}"; publish the written-out file (node linkumori.js yaml-to-json)`
          );
    }
    const providers = isObject(data.providers) ? data.providers : {};
    for (const [name, provider] of Object.entries(providers)) {
      if (!isObject(provider)) continue;
      for (const key of Object.keys(provider))
        if (!FIELDS_OF_PROVIDER.includes(key) && !isInternalKey(key))
          problems.push(`${name}: unknown provider field "${key}"`);
      for (const key of LIST_FIELDS)
        if (hasOwn(provider, key) && !Array.isArray(provider[key]))
          problems.push(`${name}.${key} must be a list, even for one entry`);
      for (const list of LISTS_WITH_RULES) {
        if (!Array.isArray(provider[list])) continue;
        provider[list].forEach((rule, index) => {
          if (isObject(rule)) problems.push(...ruleFormProblems(rule, `${name}.${list}[${index}]`));
        });
      }
    }
    if (Array.isArray(data.patches))
      data.patches.forEach((patch, index) => {
        if (isObject(patch) && isObject(patch.replace))
          problems.push(...ruleFormProblems(patch.replace, `patches[${index}].replace`));
      });
    return problems;
  }

  // Rules run in the order their list has them. Older files set it with an
  // "order" number instead: each list is put in that order once, and the
  // number is dropped.
  const hasOrder = entry => isObject(entry) && hasOwn(entry, 'order');
  const orderableListsOf = data => [
    ...Object.values(isObject(data?.providers) ? data.providers : {}).flatMap(provider =>
      isObject(provider) ? ORDERABLE_LISTS.map(key => provider[key]) : []
    ),
    (Array.isArray(data?.patches) ? data.patches : []).map(patch => patch?.replace)
  ];
  const usesOrder = data => orderableListsOf(data).some(entries => Array.isArray(entries) && entries.some(hasOrder));

  function placeByOrder(data) {
    if (!usesOrder(data)) return data;
    const withoutOrder = entry => {
      if (!hasOrder(entry)) return entry;
      const { order: _order, ...rest } = entry;
      return rest;
    };
    const rankOf = entry => (hasOrder(entry) && Number.isFinite(entry.order) ? entry.order : Infinity);
    const compare = (a, b) => (rankOf(a) === rankOf(b) ? 0 : rankOf(a) - rankOf(b));
    const place = entries => (Array.isArray(entries) ? [...entries].sort(compare).map(withoutOrder) : entries);
    const eachValue = (object, change) =>
      Object.fromEntries(Object.entries(object).map(([key, value]) => [key, change(value)]));
    const placed = { ...data };
    if (isObject(data.providers))
      placed.providers = eachValue(data.providers, provider => {
        if (!isObject(provider)) return provider;
        const next = { ...provider };
        for (const key of ORDERABLE_LISTS) if (Array.isArray(next[key])) next[key] = place(next[key]);
        return next;
      });
    if (Array.isArray(data.patches))
      placed.patches = data.patches.map(patch =>
        isObject(patch) ? { ...patch, replace: withoutOrder(patch.replace) } : patch
      );
    return placed;
  }

  // In a source file with "shortFilters", an entry of these lists is a
  // $removeparam filter written without "$removeparam=".
  const SHORT_FILTER_LISTS = list('rules', 'referral');
  const SHORT_FILTER_MODES = list(true, 'match-case');

  function shortFilterProblems(data) {
    if (!isObject(data) || !hasOwn(data, 'shortFilters') || SHORT_FILTER_MODES.includes(data.shortFilters)) return [];
    return ['"shortFilters" must be true or "match-case"'];
  }

  function sourceKeyProblems(data) {
    const problems = shortFilterProblems(data);
    if (!isObject(data) || !hasOwn(data, 'resourceTypes')) return problems;
    const types = data.resourceTypes;
    if (!Array.isArray(types) || !types.length)
      return [...problems, '"resourceTypes" must be a list of request types; leave it out for every type'];
    for (const type of types)
      if (!REQUEST_TYPES.includes(type)) problems.push(`"resourceTypes" has "${type}", which is not a request type`);
    return problems;
  }

  function writeOutFilter(text, mode) {
    const short = text.trim();
    if (!short || short.startsWith('@@') || /\$(?:removeparam|rawrule)\b/i.test(short)) return text;
    const ignoresCase = /(?<!\\),\s*~match-case(?=,|$)/i;
    const filter = `$removeparam=${short.replace(ignoresCase, '')}`;
    // A /regex/ has its own "i" flag, so match-case would do nothing.
    const sameAlready = /^~?\//.test(short) || ignoresCase.test(short) || /(?<!\\),\s*match-case(?=,|$)/i.test(short);
    return mode === 'match-case' && !sameAlready ? `${filter},match-case` : filter;
  }

  function expandShortFilters(data) {
    if (!isObject(data) || !hasOwn(data, 'shortFilters')) return data;
    const { shortFilters: mode, ...written } = data;
    if (!SHORT_FILTER_MODES.includes(mode) || !isObject(data.providers)) return written;
    const writeOut = entry => {
      if (typeof entry === 'string') return writeOutFilter(entry, mode);
      if (!isObject(entry) || typeof entry.matchPattern !== 'string') return entry;
      return { ...entry, matchPattern: writeOutFilter(entry.matchPattern, mode) };
    };
    written.providers = Object.fromEntries(
      Object.entries(data.providers).map(([name, provider]) => {
        if (!isObject(provider)) return [name, provider];
        const next = { ...provider };
        for (const key of SHORT_FILTER_LISTS) if (Array.isArray(next[key])) next[key] = next[key].map(writeOut);
        return [name, next];
      })
    );
    return written;
  }

  const entryText = entry =>
    typeof entry === 'string'
      ? entry
      : isObject(entry) && typeof entry.matchPattern === 'string'
        ? entry.matchPattern
        : '';
  const regexProblem = (source, flags) => {
    try {
      new RegExp(source, flags);
      return null;
    } catch (error) {
      return error.message;
    }
  };
  const literalProblem = (text, defaultFlags) => {
    const literal = String(text).match(/^\/((?:\\.|[^/])*)\/([a-z]*)$/i);
    return literal ? regexProblem(literal[1], (literal[2] || defaultFlags).replace(/[gy]/g, '')) : null;
  };

  function findProviderProblems(provider, name = 'Provider') {
    if (!isObject(provider)) return [];
    const problems = [];
    const add = (severity, code, message, ...args) => problems.push({ severity, code, args, message });
    const error = (code, message, ...args) => add('error', code, message, ...args);
    const warning = (code, message, ...args) => add('warning', code, message, ...args);
    const items = key => (Array.isArray(provider[key]) ? provider[key] : []);

    for (const key of PROVIDER_BOOLEANS)
      if (hasOwn(provider, key) && typeof provider[key] !== 'boolean')
        error('providerBoolean', `${name}.${key} must be true or false`, name, key);

    for (const key of ['domainPatterns', 'hostHints', 'methods', 'resourceTypes'])
      items(key).forEach((value, index) => {
        if (typeof value !== 'string' || !value.trim())
          error('providerListEntry', `${name}.${key}[${index}] must be non-empty text`, name, `${key}[${index}]`);
      });
    if (items('resourceTypes').includes('all'))
      error('providerTypesAll', `${name}.resourceTypes must be a list of types; leave it out for every type`, name);
    items('methods').forEach((method, index) => {
      if (typeof method === 'string' && method.trim() && !HTTP_METHODS.includes(method.trim().toUpperCase()))
        warning(
          'unknownMethod',
          `${name}.methods[${index}] "${method}" is not an HTTP method (${HTTP_METHODS.join(', ')}), so no request matches it`,
          name,
          `methods[${index}]`,
          method
        );
    });
    const typeWarning = (types, where) =>
      types.forEach((type, index) => {
        if (
          typeof type === 'string' &&
          type !== 'all' &&
          type.trim() &&
          !REQUEST_TYPES.includes(type.trim().toLowerCase())
        )
          warning(
            'unknownType',
            `${where}.resourceTypes[${index}] "${type}" is not a request type, so no request matches it`,
            `${where}.resourceTypes[${index}]`,
            type
          );
      });
    typeWarning(items('resourceTypes'), name);

    items('domainPatterns').forEach((pattern, index) => {
      const problem = typeof pattern === 'string' ? literalProblem(pattern.trim(), 'i') : null;
      if (problem)
        error(
          'patternRegex',
          `${name}.domainPatterns[${index}] is not a valid /regex/ (${problem})`,
          `${name}.domainPatterns[${index}]`,
          problem
        );
    });
    const hasRegexPattern = typeof provider.regexPattern === 'string' && provider.regexPattern.trim() !== '';
    if (items('hostHints').length && !hasRegexPattern)
      warning('hostHintsUnused', `${name}.hostHints only works with regexPattern; here it is ignored`, name);
    else
      items('hostHints').forEach((hint, index) => {
        if (typeof hint === 'string' && hint.trim() && !hint.trim().startsWith('||'))
          warning(
            'hostHintNoHost',
            `${name}.hostHints[${index}] "${hint}" names no host ("||host^"), so the provider is tried on every URL`,
            `${name}.hostHints[${index}]`,
            hint
          );
      });

    for (const key of LISTS_WITH_RULES)
      items(key).forEach((entry, index) => {
        const where = `${name}.${key}[${index}]`;
        const text = entryText(entry).trim();
        if (!text) {
          error('emptyRule', `${where} needs non-empty text or an object with matchPattern`, where);
          return;
        }
        if (isObject(entry) && Array.isArray(entry.resourceTypes)) typeWarning(entry.resourceTypes, where);
        const flags = isObject(entry) && typeof entry.flags === 'string' ? entry.flags.replace(/[gy]/g, '') : 'i';
        if (/\$removeparam/i.test(text)) {
          try {
            if (!root.LinkumoriRemoveParam?.readRemoveparam(text) && root.LinkumoriRemoveParam)
              error('removeParamMalformed', `${where} is not a valid $removeparam filter`, where);
          } catch (problem) {
            error(
              'removeParamValue',
              `${where} has an invalid $removeparam value (${problem.message})`,
              where,
              problem.message
            );
          }
          return;
        }
        if (NAME_RULE_LISTS.includes(key) && !text.startsWith('@@')) {
          const problem = text.startsWith('/') ? literalProblem(text, flags) : regexProblem(`^(?:${text})$`, flags);
          if (problem)
            error(
              'nameRegex',
              `${where} is not a valid parameter name expression (${problem}), so it removes nothing`,
              where,
              problem
            );
        }
        if (key === 'exceptions' && !text.startsWith('|') && text !== '*') {
          const problem = text.startsWith('/') ? literalProblem(text, 'i') : regexProblem(text, 'i');
          if (problem)
            error(
              'exceptionRegex',
              `${where} is not a valid URL regular expression (${problem}), so it never matches`,
              where,
              problem
            );
        }
      });

    const actions = ACTION_LISTS.filter(key => items(key).length > 0);
    if (provider.block === true) {
      if (actions.length)
        warning(
          'blockSkipsRules',
          `${name} blocks every request it matches, so its ${actions.join(', ')} never run`,
          name,
          actions.join(', ')
        );
    } else if (!actions.length && provider.active !== false) {
      warning('noAction', `${name} has no rules, redirects or "block", so it changes nothing`, name);
    }
    if (provider.redirectTab === true && !items('redirections').length && !items('paramRedirects').length)
      warning('redirectTabUnused', `${name}.redirectTab does nothing without redirections or paramRedirects`, name);
    return problems;
  }

  root.LinkumoriRuleFormat = Object.freeze({
    VERSION: '1.0',
    isObject,
    TOP_LEVEL_KEYS,
    LISTS_WITH_RULES,
    REDIRECT_LISTS,
    ORDERABLE_LISTS,
    REFERRAL_KEY_LISTS,
    PROVIDER_BOOLEANS,
    LIST_FIELDS,
    FIELDS_OF_PROVIDER,
    RULE_KEYS,
    REDIRECT_RULE_OBJECT_KEYS,
    DEFAULT_SCHEMES,
    STEP_TYPES,
    MOST_STEPS,
    HTTP_METHODS,
    REQUEST_TYPES,
    usesOrder,
    placeByOrder,
    SHORT_FILTER_LISTS,
    shortFilterProblems,
    sourceKeyProblems,
    writeOutFilter,
    expandShortFilters,
    findWrittenFormProblems,
    findProviderProblems
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
