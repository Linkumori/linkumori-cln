/*
 * Linkumori — src/background/linkumori_url_patterns.js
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
 * Every URL pattern (domainPatterns, and the pattern in front of
 * $removeparam, exceptions and redirections) is compiled once, here, into
 * one object whose accepts(url) says whether the pattern matches the URL.
 *
 * Matching is done by Linkumori's URL matcher
 * (src/background/linkumori_url_matcher.js), the way filter lists such as
 * uBlock Origin's are matched: a pattern is parsed once, then matched
 * against each URL.
 *
 * Linkumori's own pattern rules are kept, as changes made to the pattern
 * before the matcher parses it, or as checks that can only narrow a match:
 *
 *   ^/                "^" right before "/" takes no character, so
 *                     ||host^/path means the path starts with /path
 *   ||host            a host with nothing after it (host characters, "*"
 *                     and maybe a port) ends at the end of the host (parsed
 *                     as ||host^), so ||example.com does not match
 *                     example.com.evil.org. Text such as "&a=" or "?a"
 *                     after the host is matched as written, with nothing
 *                     added
 *   ||*.host          same as ||host
 *   ||host.           a host that starts with these labels, as in
 *                     uBlock Origin: "||www.amazon." matches
 *                     www.amazon.de, "||email-link." email-link.example.com
 *   ||host.* + rest   host on any public suffix, then the rest of the
 *                     pattern right after it: "||amazon.*" followed by
 *                     "/gp/" matches amazon.co.uk/gp/ but not
 *                     amazon.evil.com/gp/ or amazon.de/a/gp/. The suffix
 *                     comes from the Public Suffix List
 *                     (linkumori_public_suffix.js). While the list
 *                     is loading, or for a host it does not list, the
 *                     pattern is a plain wildcard: "amazon." then
 *                     anything, then the rest.
 *   ||bücher.example  the host is matched in its punycode form
 *   /body/flags       a regex tested against the URL as given
 *   *                 every URL
 *
 * A URL with no host (it does not parse, or has an empty host) matches no
 * pattern.
 *
 * Exposes globalThis.LinkumoriPatternIndex.
 */
(function (root) {
  'use strict';

  const MAX_COMPILED = 20000;
  const MAX_URL_ENTRIES = 256;
  const MAX_SUFFIX_FILTERS = 64;
  const RING_SIZE = 4; // must stay a power of two
  const STAR = 42; // "*"

  const matcher = () => root.LinkumoriUrlMatcher || null;
  const neverMatches = Object.freeze({ form: 'never', indexKey: null, accepts: () => false });
  const alwaysMatches = Object.freeze({ form: 'all', indexKey: null, accepts: () => true });
  const emptyKeys = Object.freeze(new Set());
  const WORD = /[a-z0-9]+/g;
  // The host part of a URL whose host ends in one or more dots.
  const DOTTED_HOST = /^([a-z][a-z0-9+.-]*:\/\/(?:[^\/?#@]*@)?[^\/?#:.][^\/?#:]*?)\.+(?=[:\/?#]|$)/i;

  // Facts about a URL, read once and shared by every pattern tested on it.
  const parsedUrls = new Map();
  const ring = { urls: new Array(RING_SIZE).fill(null), entries: new Array(RING_SIZE).fill(null), next: 0 };
  const compiledPatterns = new Map();

  const tryOr = (fallback, read) => {
    try {
      return read();
    } catch (_) {
      return fallback;
    }
  };
  const readHost = (reader, url) => {
    const request = tryOr(null, () => reader.readUrl(url));
    return request && request.hostname ? request : null;
  };

  function describeUrl(url) {
    const facts = { url, request: null, requestNoDots: null, hostKeys: null, urlTokens: null };
    const reader = matcher();
    if (!reader || typeof url !== 'string' || url === '') return facts;
    if (!tryOr('', () => new URL(url).hostname)) return facts;
    facts.request = readHost(reader, url);
    if (facts.request) {
      const undotted = url.replace(DOTTED_HOST, '$1');
      if (undotted !== url) facts.requestNoDots = readHost(reader, undotted);
    }
    return facts;
  }

  function factsFor(url) {
    const { urls, entries } = ring;
    for (let slot = 0; slot < RING_SIZE; slot++) if (urls[slot] === url) return entries[slot];
    let facts = parsedUrls.get(url);
    if (facts === undefined) {
      facts = describeUrl(url);
      if (parsedUrls.size >= MAX_URL_ENTRIES) parsedUrls.clear();
      parsedUrls.set(url, facts);
    }
    urls[ring.next] = url;
    entries[ring.next] = facts;
    ring.next = (ring.next + 1) & (RING_SIZE - 1);
    return facts;
  }

  const filterHits = (filter, facts) =>
    filter.matches(facts.request) || (facts.requestNoDots !== null && filter.matches(facts.requestNoDots));

  // Every run of consecutive labels of the URL's host ("a.b.c" → a, a.b, a.b.c, b, b.c, c).
  function indexKeysForHost(url) {
    const facts = factsFor(url);
    if (!facts.request) return emptyKeys;
    if (facts.hostKeys === null) {
      const labels = facts.request.hostname.split(/[^a-z0-9_-]+/).filter(Boolean);
      const keys = new Set();
      labels.forEach((_, from) => {
        let run = '';
        for (let to = from; to < labels.length; to++) {
          run = to === from ? labels[to] : run + '.' + labels[to];
          keys.add(run);
        }
      });
      facts.hostKeys = keys;
    }
    return facts.hostKeys;
  }

  function wordsInUrl(url) {
    const facts = factsFor(url);
    if (facts.urlTokens !== null) return facts.urlTokens;
    const words = new Set();
    for (const request of [facts.request, facts.requestNoDots]) {
      if (!request) continue;
      [request.url, request.hostname].forEach(text => (text.match(WORD) || []).forEach(word => words.add(word)));
    }
    return (facts.urlTokens = words);
  }

  // Words of the pattern that any matching URL must contain whole.
  function wordsToTry(filter) {
    const text = filter.text;
    const pinnedStart = filter.anchoredStart && !filter.hostAnchored;
    const pinnedEnd = filter.anchoredEnd;
    const words = new Set();
    for (const { 0: word, index: from } of text.matchAll(WORD)) {
      const to = from + word.length;
      const openBefore = from === 0 ? !pinnedStart : text[from - 1] === '*';
      const openAfter = to === text.length ? !pinnedEnd : text[to] === '*';
      if (!openBefore && !openAfter) words.add(word);
    }
    return Array.from(words);
  }

  function asciiHost(host) {
    return /[^\x00-\x7f]/.test(host) ? tryOr(host, () => new URL('http://' + host).hostname) : host;
  }

  function regexLiteral(text) {
    const close = text.lastIndexOf('/');
    if (text[0] !== '/' || close < 1) return null;
    const flags = text.slice(close + 1);
    if (!/^[a-z]*$/i.test(flags)) return null;
    const expression = tryOr(null, () => new RegExp(text.slice(1, close), flags.replace(/[gy]/g, '')));
    if (!expression) return null;
    return { form: 'regex', indexKey: null, accepts: url => Boolean(factsFor(url).request) && expression.test(url) };
  }

  // The host a host-anchored filter needs, for indexing; null when it has none.
  function hostKeyOf(filter) {
    if (!filter.hostAnchored) return null;
    let host = filter.host.replace(/^\.+/, '');
    if (host.endsWith('.')) {
      host = host.replace(/\.+$/, '');
    } else if (filter.text.charCodeAt(0) === STAR) {
      const lastDot = host.lastIndexOf('.');
      host = lastDot < 0 ? '' : host.slice(0, lastDot);
    }
    return host !== '' && !host.includes('..') ? host : null;
  }

  // Rewrites "||host…" for the matcher; "||name.*" also returns the any-suffix base and rest.
  function prepareHostPattern(text) {
    let body = text.slice(2);
    if (body.startsWith('*.')) body = body.slice(2);
    const onlyHost = /^[a-z0-9_.*\u0080-\uffff-]+(?::[0-9]+)?$/.test(body);
    const hostText = /^[^\/^|*?#:]*/.exec(body)[0];
    const host = asciiHost(hostText);
    let rest = body.slice(hostText.length);
    let suffix = null;
    const wildSuffix =
      host.length > 1 && host.endsWith('.') && rest[0] === '*' && (rest.length === 1 || /[\/^|?#:]/.test(rest[1]));
    if (wildSuffix) {
      suffix = { base: host.slice(0, -1), rest: rest.slice(1) };
      if (onlyHost && suffix.rest === '') suffix.rest = '^';
    }
    const endsOpen = rest === '' && host.endsWith('.');
    if (onlyHost && !endsOpen && !/[\^|]$/.test(rest)) rest += '^';
    return { text: '||' + host + rest, suffix };
  }

  function anySuffixPattern(reader, filter, base, tail) {
    const exactFilters = new Map();
    const exactFor = suffix => {
      if (exactFilters.has(suffix)) return exactFilters.get(suffix);
      const exact = tryOr(null, () => reader.compilePattern('||' + base + '.' + suffix + tail));
      if (exactFilters.size >= MAX_SUFFIX_FILTERS) exactFilters.clear();
      exactFilters.set(suffix, exact);
      return exact;
    };
    return {
      form: 'anySuffix',
      indexKey: hostKeyOf(filter),
      requiredWords: () => wordsToTry(filter),
      accepts(url) {
        const facts = factsFor(url);
        const request = facts.request;
        if (!request || !filterHits(filter, facts)) return false;
        const publicSuffix = tryOr(null, () => reader.parseDomain(request.hostname))?.publicSuffix;
        if (!publicSuffix) return true;
        const hostname = request.hostname;
        if (hostname.length <= publicSuffix.length + 1) return false;
        const name = hostname.slice(0, hostname.length - publicSuffix.length - 1);
        if (name !== base && !name.endsWith('.' + base)) return false;
        const exact = exactFor(publicSuffix);
        return Boolean(exact) && filterHits(exact, facts);
      }
    };
  }

  function compileFresh(pattern) {
    const reader = matcher();
    const trimmed = String(pattern || '').trim();
    if (trimmed === '') return neverMatches;
    if (trimmed === '*') return alwaysMatches;
    const literal = regexLiteral(trimmed);
    if (literal) return literal;
    if (!reader) return neverMatches;

    let text = trimmed.toLowerCase().split('^/').join('/');
    let suffix = null;
    if (text.startsWith('||')) ({ text, suffix } = prepareHostPattern(text));
    const filter = tryOr(null, () => reader.compilePattern(text));
    if (!filter) return neverMatches;
    if (suffix) return anySuffixPattern(reader, filter, suffix.base, suffix.rest);
    return {
      form: 'pattern',
      indexKey: hostKeyOf(filter),
      requiredWords: filter.isRegexLiteral ? null : () => wordsToTry(filter),
      accepts(url) {
        const facts = factsFor(url);
        return Boolean(facts.request) && filterHits(filter, facts);
      }
    };
  }

  function build(pattern) {
    const key = String(pattern || '');
    const known = compiledPatterns.get(key);
    if (known !== undefined) return known;
    const compiled = compileFresh(key);
    if (compiledPatterns.size >= MAX_COMPILED) compiledPatterns.clear();
    compiledPatterns.set(key, compiled);
    return compiled;
  }

  function clearCaches() {
    compiledPatterns.clear();
    parsedUrls.clear();
    ring.urls.fill(null);
    ring.entries.fill(null);
  }

  root.LinkumoriPatternIndex = Object.freeze({
    build,
    test: (pattern, url) => build(pattern).accepts(url),
    hostIndexKey: pattern => build(pattern).indexKey,
    hostIndexKeys: url => indexKeysForHost(url),
    wordsOf: wordsInUrl,
    reset: clearCaches,
    available: () => Boolean(matcher())
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
