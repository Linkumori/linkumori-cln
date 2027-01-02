/*
 * Linkumori — src/background/linkumori_provider.js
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
 * Linkumori provider matching, defined by docs/filter-syntax.md.
 */
(function (root) {
  'use strict';

  function asList(value) {
    return Array.isArray(value) ? value : value == null ? [] : [value];
  }
  function requestType(request) {
    const type = String(request?.type || 'main_frame');
    return type === 'main_frame' || type === 'history' ? 'document' : type === 'sub_frame' ? 'subdocument' : type;
  }
  function withGeneratedIds(data) {
    if (!root.LinkumoriIdentity) return data;
    const assigned = root.LinkumoriIdentity.idsForProvider(data);
    const output = { ...data };
    for (const section of root.LinkumoriIdentity.ID_LISTS) {
      const entries = asList(data[section]);
      if (!entries.length) continue;
      output[section] = entries.map((entry, index) => {
        const id = assigned[section]?.[index]?.id;
        if (typeof entry === 'string') return { matchPattern: entry, ...(id ? { id } : {}) };
        return entry && typeof entry === 'object' ? { ...entry, ...(entry.id || !id ? {} : { id }) } : entry;
      });
    }
    return output;
  }

  class Provider {
    constructor(name, data = {}, options = {}) {
      this.name = String(name || 'provider');
      this.data = withGeneratedIds(data && typeof data === 'object' ? data : {});
      this.active = this.data.active !== false;
      this.block = this.data.block === true;
      this.redirectTab = this.data.redirectTab === true;
      this.cleanHistory = this.data.cleanHistory !== false;
      this.methods = asList(this.data.methods).map(value => String(value).toUpperCase());
      this.resourceTypes = asList(this.data.resourceTypes || options.resourceTypes).map(value =>
        String(value).toLowerCase()
      );
      this.patterns = asList(this.data.domainPatterns).map(String);
      this.regexPattern =
        !this.patterns.length && typeof this.data.regexPattern === 'string' ? this.data.regexPattern : '';
      this.compiledRegexPattern = this.regexPattern ? safeRegExp(this.regexPattern, 'i') : null;
      this.exceptionRules = asList(this.data.exceptions).map(item =>
        typeof item === 'string' ? { matchPattern: item } : item || {}
      );
      this.exceptionsByHost = new Map();
      this.unindexedExceptions = [];
      for (const rule of this.exceptionRules) {
        const text = String(rule.matchPattern || '');
        const pattern = text.startsWith('|') ? root.LinkumoriPatternIndex.build(text) : null;
        const entry = { rule, text, pattern };
        if (!pattern?.indexKey) this.unindexedExceptions.push(entry);
        else {
          if (!this.exceptionsByHost.has(pattern.indexKey)) this.exceptionsByHost.set(pattern.indexKey, []);
          this.exceptionsByHost.get(pattern.indexKey).push(entry);
        }
      }
    }

    getName() {
      return this.name;
    }
    getMethods() {
      return this.methods.slice();
    }
    getResourceTypes() {
      return this.resourceTypes.slice();
    }
    getLookupTokens() {
      const patterns = this.regexPattern ? asList(this.data.hostHints) : this.patterns;
      const keys = patterns.map(pattern => root.LinkumoriPatternIndex.hostIndexKey(pattern));
      return keys.length && keys.every(Boolean) ? [...new Set(keys)] : [];
    }
    matchMethod(method) {
      return !this.methods.length || this.methods.includes(String(method || 'GET').toUpperCase());
    }
    matchResourceType(type) {
      return !this.resourceTypes.length || this.resourceTypes.includes(String(type || '').toLowerCase());
    }
    matchURL(url) {
      if (!this.active) return false;
      try {
        const parsed = new URL(url);
        if (!parsed.hostname) return false;
      } catch (_) {
        return false;
      }
      if (this.regexPattern) return !!this.compiledRegexPattern && this.compiledRegexPattern.test(url);
      if (!this.patterns.length) return false;
      return this.patterns.some(pattern => root.LinkumoriPatternIndex.test(pattern, url));
    }
    matchRequestURL(request) {
      if (!this.matchURL(request?.url || '')) return false;
      if (!this.matchMethod(request?.method)) return false;
      const type = requestType(request);
      return this.matchResourceType(type) || this.matchResourceType(request?.type);
    }
    isExcepted(url, request = {}) {
      if (!this.exceptionRules.length) return false;
      const matchesEntry = ({ rule, text, pattern }) => {
        if (!text) return false;
        let matches;
        if (pattern) matches = pattern.accepts(url);
        else if (root.LinkumoriProviderCleaner?.urlExceptionMatches)
          matches = root.LinkumoriProviderCleaner.urlExceptionMatches(text, url);
        else if (text.startsWith('|') || text === '*') matches = root.LinkumoriPatternIndex.test(text, url);
        else {
          const literal = root.LinkumoriRemoveParam?.readRegexLiteral(text, 'i');
          matches = literal ? literal.test(url) : testRegex(text, url);
        }
        if (!matches) return false;
        const applies = root.LinkumoriProviderCleaner?.ruleApplies
          ? root.LinkumoriProviderCleaner.ruleApplies(rule, this.name, request, url, rule._linkumoriActivationIds || [])
          : rule.active !== false;
        return applies;
      };
      if (this.unindexedExceptions.some(matchesEntry)) return true;
      if (typeof url === 'string')
        for (const key of root.LinkumoriPatternIndex.hostIndexKeys(url))
          if (this.exceptionsByHost.get(key)?.some(matchesEntry)) return true;
      return false;
    }
    getAppliedPatternForUrl(url) {
      if (this.regexPattern && this.compiledRegexPattern?.test(url)) return this.regexPattern;
      return this.patterns.find(pattern => root.LinkumoriPatternIndex.test(pattern, url)) || '';
    }
  }

  function safeRegExp(source, flags = '') {
    try {
      return new RegExp(source, flags);
    } catch (_) {
      return null;
    }
  }
  function testRegex(source, value) {
    const regex = safeRegExp(source, 'i');
    return !!regex && regex.test(value);
  }
  root.Provider = Provider;
  root.LinkumoriProvider = Object.freeze({ Provider, asList, requestType, safeRegExp, testRegex, withGeneratedIds });
})(typeof globalThis !== 'undefined' ? globalThis : this);
