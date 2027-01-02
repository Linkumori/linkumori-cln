/*
 * Linkumori — src/background/linkumori_rule_sources.js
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
 * Rule loading, capability checks and source merging from the CLN/runtime docs.
 */
(function (root) {
  'use strict';

  const clone = value => (value == null ? value : JSON.parse(JSON.stringify(value)));
  const fileURL = path => root.browser.runtime.getURL(path);
  const { LISTS_WITH_RULES } = root.LinkumoriRuleFormat;
  function writtenCounts(files) {
    let providers = 0;
    let rules = 0;
    for (const file of files || [])
      for (const provider of Object.values(file?.providers || {})) {
        if (!isObject(provider) || provider.active === false) continue;
        providers++;
        for (const section of LISTS_WITH_RULES)
          if (section !== 'exceptions' && Array.isArray(provider[section])) rules += provider[section].length;
      }
    return { providers, rules };
  }
  const TOP_LEVEL_KEYS = new Set(root.LinkumoriRuleFormat.TOP_LEVEL_KEYS);
  let lastMergeCounts = { disabledProviders: 0, overriddenProviders: 0 };

  const { isObject } = root.LinkumoriRuleFormat;
  function canonical(value) {
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    if (!isObject(value)) return JSON.stringify(value);
    return `{${Object.keys(value)
      .sort()
      .map(key => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(',')}}`;
  }
  function unique(values) {
    return [...new Set((values || []).filter(value => typeof value === 'string' && value))];
  }
  function parseFile(raw, options = {}) {
    const kind = options.sourceKind || 'custom';
    // Only saved custom rules can still hold what older versions wrote.
    const { placeByOrder } = root.LinkumoriRuleFormat;
    const { updateOldFile } = root.LinkumoriRuleValues;
    const update = kind === 'custom' ? updateOldFile : placeByOrder;
    const data = update(typeof raw === 'string' ? JSON.parse(raw) : clone(raw));
    if (!isObject(data)) throw new Error('Rule file must be an object');
    for (const key of Object.keys(data))
      if (!TOP_LEVEL_KEYS.has(key)) throw new Error(`Rule file has unknown top-level key "${key}"`);
    const hasProviders = isObject(data.providers);
    const patchesOnly =
      options.allowPatchesOnly === true &&
      !Object.prototype.hasOwnProperty.call(data, 'providers') &&
      Array.isArray(data.patches);
    if (!hasProviders && !patchesOnly) throw new Error('Rule file must contain a providers object');
    if (Object.prototype.hasOwnProperty.call(data, 'providers') && !hasProviders)
      throw new Error('"providers" must be an object');
    const versionProblem = root.LinkumoriIdentity.clnVersionIssue(data);
    if (versionProblem) throw new Error(versionProblem);
    const formProblems = root.LinkumoriRuleFormat.findWrittenFormProblems(data, {
      file: kind !== 'custom',
      remote: kind === 'remote'
    });
    for (const key of ['resourceTypes', 'shortFilters'])
      if (Object.prototype.hasOwnProperty.call(data, key) && !formProblems.length)
        formProblems.push(`"${key}" is only for source files; load the written-out file`);
    if (formProblems.length) throw new Error(formProblems.join('; '));
    const patchProblems = root.LinkumoriReplacements.patchIssues(data.patches);
    if (patchProblems.length) throw new Error(patchProblems.join('; '));
    return { ...data, providers: data.providers || {} };
  }
  function isValidRemoteURL(value) {
    try {
      const url = new URL(String(value || ''));
      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
    } catch (_) {
      return false;
    }
  }
  function pairList() {
    const pairs = Array.isArray(root.liveSettings?.remoteRuleSets) ? root.liveSettings.remoteRuleSets : [];
    const normalized = pairs
      .map(pair => ({ ruleURL: String(pair?.ruleURL || '').trim(), hashURL: String(pair?.hashURL || '').trim() }))
      .filter(pair => pair.ruleURL || pair.hashURL);
    if (normalized.length) return normalized;
    const settings = root.liveSettings || {};
    return settings.primaryRuleURL && settings.primaryHashURL
      ? [{ ruleURL: String(settings.primaryRuleURL).trim(), hashURL: String(settings.primaryHashURL).trim() }]
      : [];
  }
  const remoteRulesOn = () => root.liveSettings?.remoteRulesEnabled === true;
  const noRemoteRules = () => ({ rules: { providers: {} }, patchSets: [], loaded: [], health: { sources: [] } });
  // A server that never answers must not hold up the rules.
  const FETCH_LIMIT_SECONDS = 15;
  async function fetchNoStore(url) {
    if (!remoteRulesOn()) throw new Error('Remote rules are off');
    if (!isValidRemoteURL(url)) throw new Error('Rule address must be an HTTP or HTTPS URL without credentials');
    const signal = AbortSignal.timeout(FETCH_LIMIT_SECONDS * 1000);
    try {
      const response = await fetch(url, { cache: 'no-store', credentials: 'omit', redirect: 'error', signal });
      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      return await response.text();
    } catch (error) {
      if (signal.aborted) throw new Error(`No answer within ${FETCH_LIMIT_SECONDS} seconds`);
      throw error;
    }
  }
  async function fetchVerifiedPair(pair) {
    const [hashText, raw] = await Promise.all([fetchNoStore(pair.hashURL), fetchNoStore(pair.ruleURL)]);
    const expected = hashText.trim();
    if (!/^[a-f0-9]{32,128}$/i.test(expected)) throw new Error('Hash file must contain a hexadecimal SHA-256 digest');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)));
    const actual = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    if (actual.toLowerCase() !== expected.toLowerCase()) throw new Error('Rule file hash does not match');
    const file = parseFile(raw, { sourceKind: 'remote', sourceId: pair.ruleURL, allowPatchesOnly: true });
    return { raw, file };
  }
  async function bundledFile() {
    const response = await fetch(fileURL('data/linkumori-rules-min.json.lz4'));
    if (!response.ok) throw new Error('Bundled rules are unavailable');
    const bytes = new Uint8Array(await response.arrayBuffer());
    return parseFile(root.LinkumoriPack.unpackText(bytes), { sourceKind: 'builtIn', sourceId: 'built-in' });
  }

  function providerPatterns(provider) {
    if (typeof provider?.regexPattern === 'string' && provider.regexPattern.trim()) {
      return [
        {
          regexPattern: provider.regexPattern,
          ...(provider.hostHints ? { hostHints: clone(provider.hostHints) } : {})
        }
      ];
    }
    const patterns = Array.isArray(provider?.domainPatterns) ? provider.domainPatterns : [];
    return unique(patterns.map(value => String(value || '').trim()).filter(Boolean)).map(domainPattern => ({
      domainPatterns: [domainPattern]
    }));
  }
  function keyWithoutId(provider) {
    if (provider.regexPattern) return `url:${provider.regexPattern}`;
    return `domain:${(provider.domainPatterns || []).map(String).sort().join('\u0000')}`;
  }
  function providerGroupKey(provider) {
    const pattern = keyWithoutId(provider);
    const settings = {
      methods: Array.isArray(provider.methods) ? provider.methods.map(value => String(value).toUpperCase()).sort() : [],
      resourceTypes: Array.isArray(provider.resourceTypes) ? provider.resourceTypes.map(String).sort() : [],
      block: provider.block === true,
      redirectTab: provider.redirectTab === true,
      ...(provider.block === true ? { cleanHistory: provider.cleanHistory !== false } : {})
    };
    return `${pattern}\u0001${canonical(settings)}`;
  }
  function ruleEntriesWithIds(provider, section) {
    const entries = Array.isArray(provider?.[section]) ? provider[section] : [];
    const assigned = root.LinkumoriIdentity.idsForProvider(provider || {})[section] || [];
    return entries.map((entry, index) => {
      const rule =
        typeof entry === 'string'
          ? { matchPattern: entry, ...(assigned[index]?.id ? { id: assigned[index].id } : {}) }
          : isObject(entry)
            ? { ...clone(entry), ...(entry.id || !assigned[index]?.id ? {} : { id: assigned[index].id }) }
            : entry;
      if (isObject(rule) && typeof rule.cleanHistory !== 'boolean' && typeof provider.cleanHistory === 'boolean')
        rule.cleanHistory = provider.cleanHistory;
      return rule;
    });
  }
  function mergeRuleList(targetProvider, incomingProvider, section) {
    const target = ruleEntriesWithIds(targetProvider, section);
    const incoming = ruleEntriesWithIds(incomingProvider, section);
    const index = new Map();
    target.forEach((entry, position) =>
      index.set(
        canonical(
          Object.fromEntries(
            Object.entries(entry).filter(
              ([key]) => !['id', 'aliases', 'description', '_linkumoriActivationIds'].includes(key)
            )
          )
        ),
        position
      )
    );
    for (const entry of incoming) {
      const signature = canonical(
        Object.fromEntries(
          Object.entries(entry).filter(
            ([key]) => !['id', 'aliases', 'description', '_linkumoriActivationIds'].includes(key)
          )
        )
      );
      const position = index.get(signature);
      if (position === undefined) {
        index.set(signature, target.length);
        target.push(entry);
        continue;
      }
      const existing = target[position];
      const aliases = unique([
        ...(Array.isArray(existing.aliases) ? existing.aliases : []),
        ...(existing.id ? [existing.id] : []),
        ...(Array.isArray(entry.aliases) ? entry.aliases : []),
        ...(entry.id ? [entry.id] : [])
      ]).filter(id => id !== existing.id);
      if (aliases.length) existing.aliases = aliases;
      existing._linkumoriActivationIds = unique([
        ...(existing._linkumoriActivationIds || []),
        ...(entry._linkumoriActivationIds || [])
      ]);
    }
    targetProvider[section] = target;
  }
  function uniqueProviderName(providers, preferred) {
    if (!Object.prototype.hasOwnProperty.call(providers, preferred)) return preferred;
    let index = 1;
    while (Object.prototype.hasOwnProperty.call(providers, `${preferred}_${index}`)) index++;
    return `${preferred}_${index}`;
  }
  function addProviderGroups(output, source, options = {}) {
    const grouped = options.group !== false;
    for (const [sourceName, rawProvider] of Object.entries(source?.providers || {})) {
      if (!isObject(rawProvider) || rawProvider.active === false) continue;
      for (const pattern of providerPatterns(rawProvider)) {
        const provider = { ...clone(rawProvider), ...pattern };
        delete provider.domainPatterns;
        if (pattern.domainPatterns) provider.domainPatterns = pattern.domainPatterns;
        if (pattern.regexPattern) provider.regexPattern = pattern.regexPattern;
        if (pattern.hostHints) provider.hostHints = pattern.hostHints;
        else if (pattern.regexPattern) delete provider.hostHints;
        delete provider.active;
        const key = providerGroupKey(provider);
        const existingName = grouped ? Object.keys(output).find(name => output[name]._linkumoriGroupKey === key) : null;
        if (existingName) {
          if (provider.regexPattern) {
            const current = output[existingName].hostHints;
            if (!current || !provider.hostHints) delete output[existingName].hostHints;
            else
              output[existingName].hostHints = unique([
                ...(Array.isArray(current) ? current : [current]),
                ...(Array.isArray(provider.hostHints) ? provider.hostHints : [provider.hostHints])
              ]);
          }
          for (const section of LISTS_WITH_RULES)
            if (Array.isArray(provider[section])) mergeRuleList(output[existingName], provider, section);
          continue;
        }
        const preferred = sourceName;
        const name = uniqueProviderName(output, preferred);
        const copy = { ...provider };
        const scopes = [
          sourceName,
          ...providerPatterns(provider).map(item =>
            item.domainPatterns ? `domainPattern:${item.domainPatterns[0]}` : `regexPattern:${item.regexPattern}`
          )
        ];
        for (const section of LISTS_WITH_RULES)
          if (Array.isArray(copy[section])) {
            const assigned = root.LinkumoriIdentity.idsForProvider(provider)[section] || [];
            copy[section] = ruleEntriesWithIds(provider, section).map((entry, index) => {
              if (!isObject(entry)) return entry;
              const id = entry.id || assigned[index]?.id;
              entry._linkumoriActivationIds = unique([
                ...(entry._linkumoriActivationIds || []),
                ...scopes.filter(Boolean).map(scope => `${scope}::${id}`)
              ]);
              return entry;
            });
          }
        if (grouped && !copy.block) delete copy.cleanHistory;
        if (grouped)
          Object.defineProperty(copy, '_linkumoriGroupKey', { value: key, enumerable: false, configurable: true });
        output[name] = copy;
      }
    }
    return output;
  }
  function mergeRuleFiles(files) {
    const providers = {};
    for (const file of files || []) addProviderGroups(providers, file, { group: true });
    const metadata = [...(files || [])].reverse().find(file => file?.metadata)?.metadata || null;
    return { providers, ...(metadata ? { metadata: clone(metadata) } : {}) };
  }
  // Providers the user disabled: signatures listed per rule source by the
  // custom rules page, or a plain list of signatures or names.
  function disabledProviderTest() {
    const value = root.liveSettings?.customrules_import_exclusions;
    const listed = new Set((isObject(value) ? Object.values(value) : [value || []]).flat().map(String));
    return ([name, provider]) => listed.has(name) || listed.has(root.LinkumoriIdentity.providerSignature(provider));
  }
  function namesFromCustomRules(customRules = root.liveSettings?.custom_rules) {
    return new Set(Object.keys(customRules?.providers || {}));
  }
  function withoutCustomProviders(file, names = namesFromCustomRules()) {
    return {
      ...file,
      providers: Object.fromEntries(Object.entries(file?.providers || {}).filter(([name]) => !names.has(name)))
    };
  }
  function withCustomRules(baseRules, customRules = root.liveSettings?.custom_rules, sourcesFiltered = false) {
    const custom = parseFile(customRules || { providers: {} }, { sourceKind: 'custom', sourceId: 'custom' });
    const names = namesFromCustomRules(custom);
    const base = {};
    addProviderGroups(base, sourcesFiltered ? baseRules : withoutCustomProviders(baseRules, names), { group: false });
    const isDisabled = disabledProviderTest();
    for (const name of Object.keys(base)) delete base[name]._linkumoriGroupKey;
    const customProviders = {};
    addProviderGroups(customProviders, custom, { group: false });
    const providers = {};
    let disabledProviders = 0;
    const overriddenProviders = Object.entries(baseRules?.providers || {}).filter(
      ([name, provider]) => names.has(name) && provider.active !== false
    ).length;
    for (const [name, provider] of Object.entries(base)) {
      if (isDisabled([name, provider])) disabledProviders++;
      else providers[uniqueProviderName(providers, name)] = provider;
    }
    lastMergeCounts = { disabledProviders, overriddenProviders };
    for (const [name, provider] of Object.entries(customProviders)) {
      providers[uniqueProviderName(providers, name)] = provider;
    }
    return { providers, metadata: baseRules?.metadata || custom?.metadata || null };
  }
  function deriveCapabilities(file) {
    const found = new Set(root.LinkumoriIdentity.capabilitiesUsedBy(file));
    const patchFile = root.LinkumoriReplacements.patchesAsRuleFile(file?.patches);
    for (const capability of root.LinkumoriIdentity.capabilitiesUsedBy(patchFile)) found.add(capability);
    return root.LinkumoriIdentity.CAPABILITY_ORDER.filter(capability => found.has(capability));
  }
  function acceptedCapabilities(ruleURL) {
    const accepted = root.liveSettings?.remoteRuleCapabilities?.files?.[ruleURL]?.accepted;
    return [
      'strip',
      'rewrite',
      'except',
      ...(accepted?.includes('redirect') ? ['redirect'] : []),
      ...(accepted?.includes('block') ? ['block'] : [])
    ];
  }
  function legacyCacheRules(cache) {
    return cache && isObject(cache.rules) && isObject(cache.rules.providers) ? cache.rules : null;
  }
  async function loadRemoteSources() {
    if (!remoteRulesOn()) return noRemoteRules();
    const pairs = pairList();
    const previousCache = isObject(root.liveSettings?.remoteRulescache) ? root.liveSettings.remoteRulescache : {};
    const cacheSources = isObject(previousCache.sources) ? { ...previousCache.sources } : {};
    const health = {
      lastFetchAttemptAt: Date.now(),
      lastFetchSuccessAt: null,
      lastFailureReason: null,
      sources: [],
      collisions: [],
      rulePatches: []
    };
    const results = await Promise.all(
      pairs.map(async pair => {
        if (!isValidRemoteURL(pair.ruleURL) || !isValidRemoteURL(pair.hashURL)) {
          return { pair, error: 'Invalid address' };
        }
        try {
          const result = await fetchVerifiedPair(pair);
          const derived = deriveCapabilities(result.file);
          const accepted = acceptedCapabilities(pair.ruleURL);
          cacheSources[pair.ruleURL] = { savedAt: Date.now(), raw: result.raw, file: result.file, derived };
          return { pair, file: result.file, derived, accepted, fresh: true };
        } catch (error) {
          const cachedSource = cacheSources[pair.ruleURL];
          let cached = cachedSource?.file;
          if (typeof cachedSource?.raw === 'string') {
            try {
              cached = parseFile(cachedSource.raw, {
                sourceKind: 'remote',
                sourceId: pair.ruleURL,
                allowPatchesOnly: true
              });
            } catch (_) {
              cached = null;
            }
          }
          if (cached) {
            const derived = cacheSources[pair.ruleURL].derived || deriveCapabilities(cached);
            return {
              pair,
              file: cached,
              derived,
              accepted: acceptedCapabilities(pair.ruleURL),
              fresh: false,
              cache: true,
              error: error.message
            };
          }
          return { pair, error: error.message || String(error) };
        }
      })
    );
    const loaded = [];
    const patchSets = [];
    for (const result of results) {
      const { pair } = result;
      if (!result.file) {
        health.sources.push({
          ruleURL: pair.ruleURL,
          hashURL: pair.hashURL,
          ok: false,
          error: result.error || 'No verified rule file or cache is available'
        });
        continue;
      }
      const accepted = result.accepted || acceptedCapabilities(pair.ruleURL);
      const restricted = root.LinkumoriIdentity.limitToCapabilities(result.file, accepted);
      loaded.push({
        ruleURL: pair.ruleURL,
        file: restricted,
        rawFile: result.file,
        derived: result.derived,
        accepted,
        cache: result.cache === true
      });
      if (Array.isArray(result.file.patches) && result.file.patches.length) {
        patchSets.push({
          source: pair.ruleURL,
          patches: result.file.patches,
          capabilities: accepted
        });
      }
      health.sources.push({
        ruleURL: pair.ruleURL,
        hashURL: pair.hashURL,
        ok: true,
        fromCache: result.cache === true,
        error: result.error || null,
        capabilities: result.derived,
        accepted
      });
      if (result.fresh) health.lastFetchSuccessAt = Date.now();
    }
    if (!health.lastFetchSuccessAt && health.sources.some(source => source.ok))
      health.lastFetchSuccessAt = previousCache.lastFetchSuccessAt || null;
    // A source that fell back to its saved copy failed too.
    health.lastFailureReason =
      unique(health.sources.map(source => source.error).filter(Boolean)).join('; ') ||
      (pairs.length && !health.sources.some(source => source.ok) ? 'No remote source loaded' : null);
    const remoteRules = mergeRuleFiles(loaded.map(item => withoutCustomProviders(item.file)));
    const legacyRules = !loaded.length ? legacyCacheRules(previousCache) : null;
    if (legacyRules) {
      const accepted = ['strip', 'rewrite', 'except'];
      if (pairs.length > 0 && pairs.every(pair => acceptedCapabilities(pair.ruleURL).includes('redirect')))
        accepted.push('redirect');
      if (pairs.length > 0 && pairs.every(pair => acceptedCapabilities(pair.ruleURL).includes('block')))
        accepted.push('block');
      const limited = withoutCustomProviders(root.LinkumoriIdentity.limitToCapabilities(legacyRules, accepted));
      for (const [name, provider] of Object.entries(limited.providers || {}))
        if (!remoteRules.providers[name]) remoteRules.providers[name] = provider;
    }
    if (loaded.some(item => !item.cache)) {
      root.liveSettings.remoteRulescache = {
        savedAt: Date.now(),
        lastFetchSuccessAt: health.lastFetchSuccessAt,
        sources: cacheSources,
        rules: remoteRules
      };
    }
    root.liveSettings.remoteRulesHealth = health;
    const patchResults = loaded.map(item => item);
    return { rules: remoteRules, patchSets, loaded, health, legacyCache: !!legacyRules, patchResults };
  }
  function collisionReport(file, label) {
    const result = [];
    for (const [name, provider] of Object.entries(file?.providers || {})) {
      const keyed = text => root.LinkumoriRulePipeline.isFilter(text);
      for (const issue of root.LinkumoriIdentity.idAndTextClashes(provider, keyed, { ids: false }))
        result.push({ source: label, provider: name, ...issue });
      for (const issue of root.LinkumoriIdentity.referralOverlapWarnings(provider, keyed))
        result.push({ source: label, provider: name, ...issue });
    }
    return result;
  }
  function applyPatches(rules, patchSets, health) {
    const result = root.LinkumoriReplacements.replaceRules(rules, patchSets, {
      getScopeIds: (name, provider) => [
        name,
        ...providerPatterns(provider).map(pattern =>
          pattern.domainPatterns ? `domainPattern:${pattern.domainPatterns[0]}` : `regexPattern:${pattern.regexPattern}`
        )
      ],
      attachActivationIds: (name, provider) => attachActivationIds(name, provider)
    });
    if (health) health.rulePatches = result.results;
    return result.rules;
  }
  function skippedPatches(patchSets, reason) {
    return (patchSets || []).flatMap(set =>
      (set.patches || []).map(patch => ({
        source: set.source || null,
        target: patch.target,
        section: patch.section,
        providers: [],
        status: 'skipped',
        message: reason
      }))
    );
  }
  function attachActivationIds(name, provider) {
    const copy = clone(provider);
    const pins = (root.liveSettings?.linkumori_rule_id_pins || []).filter(pin => pin?.provider === name);
    const pinnedIds = root.LinkumoriIdPins?.matchPins?.(copy, pins)?.overrides || new Map();
    const scopes = [
      name,
      ...providerPatterns(copy).map(pattern =>
        pattern.domainPatterns ? `domainPattern:${pattern.domainPatterns[0]}` : `regexPattern:${pattern.regexPattern}`
      )
    ];
    for (const section of LISTS_WITH_RULES) {
      const assigned = root.LinkumoriIdentity.idsForProvider(copy)[section] || [];
      copy[section] = (Array.isArray(copy[section]) ? copy[section] : []).map((entry, index) => {
        const rule = typeof entry === 'string' ? { matchPattern: entry } : isObject(entry) ? { ...entry } : entry;
        if (!isObject(rule)) return rule;
        const text = String(rule.matchPattern || '');
        const pinned = pinnedIds.get(`${section}\u0000${text}`);
        if (!rule.id && (pinned || assigned[index]?.id)) rule.id = pinned || assigned[index].id;
        const ids = unique([
          ...(Array.isArray(rule._linkumoriActivationIds) ? rule._linkumoriActivationIds : []),
          ...scopes.filter(Boolean).map(scope => `${scope}::${rule.id}`)
        ]);
        rule._linkumoriActivationIds = ids;
        return rule;
      });
    }
    return copy;
  }
  function setRulesLoadState(value) {
    root.liveSettings.rulesLoadState = value;
  }
  function fallbackRules() {
    return {
      providers: {
        'fallback-google': {
          domainPatterns: ['||google.*^'],
          rules: ['utm_source', 'utm_medium', 'utm_campaign', 'gclid']
        },
        'fallback-meta': { domainPatterns: ['||facebook.com^', '||instagram.com^'], rules: ['fbclid', 'igshid'] },
        'fallback-twitter': { domainPatterns: ['||twitter.com^', '||x.com^'], rules: ['s', 't'] }
      }
    };
  }
  // Loads run one at a time. A call during a load waits for one more, which
  // sees the settings as they are by then; further calls share that one.
  let loadingRules = null;
  let nextLoad = null;
  function readShippedRules() {
    if (!loadingRules) {
      loadingRules = buildRules().finally(() => {
        loadingRules = null;
      });
      return loadingRules;
    }
    nextLoad ||= loadingRules
      .catch(() => {})
      .then(() => {
        nextLoad = null;
        return readShippedRules();
      });
    return nextLoad;
  }
  async function buildRules() {
    root.liveSettings.ruleLoadError = '';
    const previousHash = root.liveSettings.rulesHash;
    let builtIn = { providers: {} },
      remote = noRemoteRules();
    let builtInLoaded = false;
    if (root.liveSettings.builtInRulesEnabled) {
      try {
        builtIn = await bundledFile();
        builtInLoaded = true;
      } catch (error) {
        root.liveSettings.ruleLoadError = error.message || String(error);
      }
    }
    if (remoteRulesOn()) {
      remote = await loadRemoteSources();
      if (!remoteRulesOn()) remote = noRemoteRules();
    }

    const hasRemoteProviders = Object.keys(remote.rules?.providers || {}).length > 0;
    const hasRemoteSources = remote.loaded.length > 0 || remote.legacyCache === true;
    const everyRemoteIsPatchOnly =
      remote.loaded.length > 0 &&
      remote.loaded.every(item => Object.keys(item.file.providers || {}).length === 0 && item.file.patches?.length);
    let selected = { providers: {} };
    let appliedPatchSets = [];
    let sourceFiles = [];
    const remoteFiles = remote.loaded.map(item => item.file);
    const remoteWrittenFiles = remoteFiles.length
      ? remoteFiles
      : [legacyCacheRules(root.liveSettings.remoteRulescache) || remote.rules];
    // Disabled providers go before merging, which can split or join providers.
    const isDisabled = disabledProviderTest();
    const wantedBuiltIn = withoutCustomProviders(builtIn);
    const selectedBuiltIn = {
      ...wantedBuiltIn,
      providers: Object.fromEntries(Object.entries(wantedBuiltIn.providers).filter(entry => !isDisabled(entry)))
    };
    if (root.liveSettings.remoteRulesEnabled && hasRemoteSources) {
      if (everyRemoteIsPatchOnly) {
        selected = builtInLoaded ? selectedBuiltIn : { providers: {} };
        sourceFiles = builtInLoaded ? [builtIn] : [];
        appliedPatchSets = remote.patchSets;
        setRulesLoadState(builtInLoaded ? 'remote_patch_only_built_in' : 'remote_patch_only_no_built_in');
      } else if (!root.liveSettings.overloadModeEnabled) {
        selected = remote.rules;
        sourceFiles = remoteWrittenFiles;
        appliedPatchSets = remote.patchSets;
        setRulesLoadState(
          remote.health.sources.some(source => source.ok && !source.fromCache)
            ? 'remote_verified'
            : 'cache_remote_rules_after_remote_failure'
        );
      } else if (root.liveSettings.overloadModeStrategy === 'patch-only') {
        selected = builtInLoaded ? selectedBuiltIn : { providers: {} };
        sourceFiles = builtInLoaded ? [builtIn] : [];
        appliedPatchSets = remote.patchSets;
        setRulesLoadState('remote_built_in_patched');
      } else if (root.liveSettings.overloadModeStrategy === 'merge-only') {
        selected = mergeRuleFiles([...(builtInLoaded ? [selectedBuiltIn] : []), remote.rules]);
        sourceFiles = [...(builtInLoaded ? [builtIn] : []), ...remoteWrittenFiles];
        remote.health.rulePatches = skippedPatches(remote.patchSets, 'patches are disabled by the merge-only strategy');
        setRulesLoadState('remote_built_in_merged');
      } else {
        selected = mergeRuleFiles([...(builtInLoaded ? [selectedBuiltIn] : []), remote.rules]);
        sourceFiles = [...(builtInLoaded ? [builtIn] : []), ...remoteWrittenFiles];
        appliedPatchSets = remote.patchSets;
        setRulesLoadState('remote_built_in_merged');
      }
    } else if (builtInLoaded) {
      selected = selectedBuiltIn;
      sourceFiles = [builtIn];
      setRulesLoadState(
        root.liveSettings.remoteRulesEnabled && pairList().length ? 'remote_failed' : 'bundled_rules_loaded'
      );
    } else if (root.liveSettings.remoteRulesEnabled && legacyCacheRules(root.liveSettings.remoteRulescache)) {
      sourceFiles = [legacyCacheRules(root.liveSettings.remoteRulescache)];
      selected = withoutCustomProviders(sourceFiles[0]);
      setRulesLoadState('cache_remote_rules_after_bundled_failure');
    } else if (root.liveSettings.builtInRulesEnabled) {
      sourceFiles = [fallbackRules()];
      selected = withoutCustomProviders(sourceFiles[0]);
      setRulesLoadState('fallback_rules_used');
    } else {
      setRulesLoadState('custom_only_no_rules');
    }

    if (appliedPatchSets.length)
      selected = applyPatches(selected, appliedPatchSets, root.liveSettings.remoteRulesHealth);
    const collisionResults = [
      ...(builtInLoaded ? collisionReport(builtIn, 'built-in') : []),
      ...remote.loaded.flatMap(item => collisionReport(item.file, item.ruleURL)),
      ...collisionReport(selected, 'merged')
    ];
    if (root.liveSettings.remoteRulesHealth) root.liveSettings.remoteRulesHealth.collisions = collisionResults;
    const hasCustomProviders = Object.keys(root.liveSettings.custom_rules?.providers || {}).length > 0;
    lastMergeCounts = { disabledProviders: 0, overriddenProviders: 0 };
    selected = withCustomRules(selected, root.liveSettings.custom_rules, true);
    // Last, so that rule ids, merging and disabled providers don't depend on it.
    const { defaultRequestTypes, requestTypesOverride } = root.liveSettings;
    selected = {
      ...selected,
      providers: root.LinkumoriRuleValues.useDefaultTypes(selected.providers, defaultRequestTypes, requestTypesOverride)
    };
    if (sourceFiles.includes(builtIn))
      lastMergeCounts.disabledProviders +=
        Object.keys(wantedBuiltIn.providers).length - Object.keys(selectedBuiltIn.providers).length;
    const overriddenNames = namesFromCustomRules();
    lastMergeCounts.overriddenProviders = sourceFiles.reduce(
      (count, file) =>
        count +
        Object.entries(file?.providers || {}).filter(
          ([name, provider]) => overriddenNames.has(name) && provider.active !== false
        ).length,
      0
    );
    if (hasCustomProviders) {
      const baseStatus = root.liveSettings.rulesLoadState;
      if (baseStatus === 'remote_built_in_merged') root.liveSettings.rulesLoadState = 'remote_built_in_merged_custom';
      else if (baseStatus === 'cache_remote_built_in_merged')
        root.liveSettings.rulesLoadState = 'cache_remote_built_in_merged_custom';
      else if (baseStatus === 'cache_remote_rules_after_remote_failure')
        root.liveSettings.rulesLoadState = 'cache_remote_custom_rules_after_remote_failure';
      else if (baseStatus === 'cache_remote_rules_after_bundled_failure')
        root.liveSettings.rulesLoadState = 'cache_remote_custom_rules_after_bundled_failure';
      else if (baseStatus === 'remote_verified') root.liveSettings.rulesLoadState = 'remote_custom_rules_merged';
      else if (baseStatus === 'custom_only_no_rules') root.liveSettings.rulesLoadState = 'custom_only_loaded';
      else if (baseStatus === 'remote_failed' || baseStatus === 'bundled_rules_loaded')
        root.liveSettings.rulesLoadState = 'custom_rules_merged';
    }
    selected = { ...selected, metadata: selected.metadata || builtIn.metadata || remote.rules.metadata || null };
    root.liveSettings.LinkumoriRulesData = selected;
    root.liveSettings.rulesMetadata = selected.metadata;
    root.liveSettings.rulesHash = await root.LinkumoriRuntime.sha256Hex(canonical(selected)).catch(() => '');
    const written = writtenCounts(sourceFiles);
    const writtenCustom = writtenCounts([root.liveSettings.custom_rules]);
    root.liveSettings.mergeStats = {
      writtenProviders: written.providers + writtenCustom.providers,
      writtenRules: written.rules + writtenCustom.rules,
      customRules: writtenCustom.rules,
      source: hasRemoteProviders ? 'remote' : builtInLoaded ? 'built-in' : hasCustomProviders ? 'custom' : 'built-in',
      providerCount: Object.keys(selected.providers || {}).length,
      builtInProviders: builtInLoaded ? Object.keys(builtIn.providers || {}).length : 0,
      remoteProviders: Object.keys(remote.rules?.providers || {}).length,
      customProviders: Object.keys(root.liveSettings.custom_rules?.providers || {}).length,
      collisions: collisionResults.length,
      disabledProviders: lastMergeCounts.disabledProviders,
      overriddenProviders: lastMergeCounts.overriddenProviders,
      hasCustomRules: Object.keys(root.liveSettings.custom_rules?.providers || {}).length > 0,
      rulesLoadState: root.liveSettings.rulesLoadState
    };
    root.updateProviderData?.();
    // The finished rules are large; write them only when they are different.
    const sameRules = !!previousHash && previousHash === root.liveSettings.rulesHash;
    await root.LinkumoriSettings.save([
      ...(sameRules ? [] : ['LinkumoriRulesData']),
      'ruleLoadError',
      'remoteRulescache',
      'remoteRulesHealth',
      'rulesLoadState',
      'rulesMetadata',
      'rulesHash',
      'mergeStats'
    ]).catch(error => {
      // The saved rules are still the old ones: write them at the next load.
      root.liveSettings.rulesHash = '';
      throw error;
    });
    return selected;
  }
  async function reloadOwnRules() {
    return readShippedRules();
  }
  async function fetchRemoteRulesNow() {
    return readShippedRules();
  }
  // Settings the finished rules are built from.
  const RULE_SETTINGS = new Set([
    'builtInRulesEnabled',
    'remoteRulesEnabled',
    'primaryRuleURL',
    'primaryHashURL',
    'remoteRuleSets',
    'remoteRuleCapabilities',
    'remoteRulescache',
    'overloadModeEnabled',
    'overloadModeStrategy',
    'defaultRequestTypes',
    'requestTypesOverride',
    'custom_rules',
    'customrules_import_exclusions',
    'linkumori_rule_id_pins'
  ]);
  // Saves settings and puts them to work at once, so nothing needs a restart.
  // Everything else follows from the storage change (linkumori_startup.js).
  async function applySettings(values) {
    const changed = await root.LinkumoriSettings.setMany(values);
    const rulesReloaded = changed.some(key => RULE_SETTINGS.has(key));
    if (rulesReloaded) await readShippedRules();
    return { changed, rulesReloaded };
  }
  function remoteSourcesStatus() {
    return clone(root.liveSettings.remoteRulesHealth || {});
  }
  async function grantRemoteCapabilities(ruleURL, capabilities) {
    if (!isValidRemoteURL(ruleURL)) throw new Error('Invalid remote rule address');
    const files = clone(root.liveSettings.remoteRuleCapabilities?.files || {});
    const accepted = unique(capabilities).filter(value => ['redirect', 'block'].includes(value));
    files[ruleURL] = { accepted };
    root.liveSettings.remoteRuleCapabilities = { files };
    await root.LinkumoriSettings.save('remoteRuleCapabilities');
    return fetchRemoteRulesNow();
  }

  Object.assign(root, {
    readShippedRules,
    applySettings,
    reloadOwnRules,
    fetchRemoteRulesNow,
    remoteSourcesStatus,
    grantRemoteCapabilities,
    withCustomRules,
    builtInRulesData: bundledFile
  });
  root.LinkumoriRuleSources = Object.freeze({
    readShippedRules,
    applySettings,
    reloadOwnRules,
    fetchRemoteRulesNow,
    remoteSourcesStatus,
    grantRemoteCapabilities,
    withCustomRules,
    parseFile,
    merge: (a, b) => mergeRuleFiles([a, b]),
    loadRemoteSources,
    isValidRemoteURL,
    attachActivationIds
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
