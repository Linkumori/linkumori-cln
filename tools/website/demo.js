/*
 * Linkumori — tools/website/demo.js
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
 * The "See it work" demo on the website's front page. It cleans a pasted
 * link with the built-in rules (data/linkumori-rules.json), reading each
 * filter with the add-on's own parser (LinkumoriRemoveParam) and running a
 * provider's entries in the add-on's own order (LinkumoriRulePipeline).
 *
 * It is a model of the engine, not the engine: it treats the link as a page
 * you typed into the address bar, matches `||name.*^` against any suffix
 * instead of the Public Suffix List, and leaves out CNAME uncloaking, the
 * whitelist and History API cleaning. LinkumoriDemo.clean() works in Node
 * too, which is how the tests check it.
 */
(function (root) {
  'use strict';
  const MAX_CYCLES = 10;
  const esc = text => String(text).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

  // ---- Patterns (docs/filter-syntax.md, Patterns) ----
  const patternCache = new Map();
  function separatorsAndWildcards(text) {
    let out = '';
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '*') out += '.*';
      else if (c === '^') out += text[i + 1] === '/' ? '' : '(?:[/?:#&=]|$)';
      else out += esc(c);
    }
    return out;
  }
  function patternRegex(pattern) {
    if (patternCache.has(pattern)) return patternCache.get(pattern);
    let regex = null;
    try {
      const literal = /^\/(.+)\/([a-z]*)$/i.exec(pattern);
      if (pattern === '*' || pattern === '') regex = /^/;
      else if (literal) regex = new RegExp(literal[1], literal[2].replace(/[gy]/g, ''));
      else {
        let body = pattern,
          source = '';
        const anchoredEnd = body.endsWith('|') && !body.startsWith('||', body.length - 2);
        if (anchoredEnd) body = body.slice(0, -1);
        if (body.startsWith('||')) {
          body = body.slice(2);
          const host = /^[^/^?#:]*/.exec(body)[0];
          const rest = body.slice(host.length);
          source = '^[a-z][a-z0-9+.-]*://(?:[^/?#@]*@)?(?:[^/?#:]*\\.)?';
          if (host.endsWith('.*')) source += `${esc(host.slice(0, -2))}\\.[^/?#:]+`;
          else if (host.endsWith('.')) source += `${esc(host)}[^/?#:]+`;
          else source += host.split('*').map(esc).join('[^/?#]*');
          source += rest && !/^\^?$/.test(rest) ? separatorsAndWildcards(rest) : '(?::\\d+)?(?:[/?#]|$)';
        } else if (body.startsWith('|')) source = `^${separatorsAndWildcards(body.slice(1))}`;
        else source = separatorsAndWildcards(body);
        regex = new RegExp(source + (anchoredEnd ? '$' : ''), 'i');
      }
    } catch (_) {
      regex = null;
    }
    patternCache.set(pattern, regex);
    return regex;
  }
  const matchesPattern = (pattern, url) => {
    const regex = patternRegex(pattern);
    return !!regex && regex.test(url);
  };

  // ---- Parameters in the query and the fragment ----
  function safeDecode(text) {
    try {
      return decodeURIComponent(String(text).replace(/\+/g, ' '));
    } catch (_) {
      return text;
    }
  }
  function splitURL(url) {
    const hashAt = url.indexOf('#');
    const beforeHash = hashAt < 0 ? url : url.slice(0, hashAt);
    const fragment = hashAt < 0 ? null : url.slice(hashAt + 1);
    const queryAt = beforeHash.indexOf('?');
    return {
      base: queryAt < 0 ? beforeHash : beforeHash.slice(0, queryAt),
      query: queryAt < 0 ? null : beforeHash.slice(queryAt + 1),
      fragment
    };
  }
  /** Removes (or rewrites) parameters for which decide(name, value) returns true or a new value. */
  function editParams(url, decide, removed) {
    const parts = splitURL(url);
    const edit = (text, part) =>
      text
        .split('&')
        .map(piece => {
          if (!piece) return piece;
          const equal = piece.indexOf('=');
          const rawName = equal < 0 ? piece : piece.slice(0, equal);
          const rawValue = equal < 0 ? '' : piece.slice(equal + 1);
          const verdict = decide(safeDecode(rawName), safeDecode(rawValue), part);
          if (verdict === true) {
            removed.push(safeDecode(rawName));
            return null;
          }
          if (typeof verdict === 'string') return `${rawName}=${encodeURIComponent(verdict)}`;
          return piece;
        })
        .filter(piece => piece !== null)
        .join('&');
    let query = parts.query === null ? null : edit(parts.query, 'query');
    // A fragment is read as parameters only when it looks like them.
    let fragment = parts.fragment;
    if (fragment !== null && fragment.includes('=') && !fragment.startsWith('?')) fragment = edit(fragment, 'fragment');
    return `${parts.base}${query ? `?${query}` : ''}${fragment ? `#${fragment}` : ''}`;
  }

  // ---- $removeparam filters, read by the add-on's parser ----
  const TYPES = new Set([
    'document',
    'subdocument',
    'script',
    'stylesheet',
    'image',
    'imageset',
    'media',
    'font',
    'object',
    'xmlhttprequest',
    'websocket',
    'ping',
    'other'
  ]);
  const hostOf = url => {
    try {
      return new URL(url).hostname;
    } catch (_) {
      return '';
    }
  };
  const inDomainList = (host, list) => {
    let positive = false,
      hit = false;
    for (const item of root.LinkumoriRemoveParam.splitValues(list)) {
      const negated = item.startsWith('~');
      const name = (negated ? item.slice(1) : item).toLowerCase();
      const matched = host === name || host.endsWith(`.${name}`);
      if (negated && matched) return false;
      if (!negated) positive = true;
      if (!negated && matched) hit = true;
    }
    return positive ? hit : true;
  };
  /** Whether a filter's modifiers allow a page load typed into the address bar. */
  function modifiersAllow(filter, url) {
    const include = [],
      exclude = [];
    for (const token of filter.modifiers) {
      const lower = token.toLowerCase();
      const [name, value = ''] = [lower.split('=')[0], token.slice(token.indexOf('=') + 1)];
      if (TYPES.has(name)) include.push(name);
      else if (name.startsWith('~') && TYPES.has(name.slice(1))) exclude.push(name.slice(1));
      else if (name === 'third-party' || name === 'strict-third-party') return false;
      else if (name === 'domain' || name === 'to') {
        // The engine checks domain= against the URL being cleaned, like to= (an @@ entry
        // also against the page, and a typed address has none).
        if (!inDomainList(hostOf(url), value)) return false;
      } else if (name === 'method') {
        const methods = root.LinkumoriRemoveParam.splitValues(value.toLowerCase());
        if (methods.includes('~get') || (methods.some(m => !m.startsWith('~')) && !methods.includes('get')))
          return false;
      }
    }
    if (exclude.includes('document')) return false;
    return !include.length || include.includes('document');
  }
  function filterMatches(filter, name, value) {
    const mode = filter.value;
    const matchCase = filter.modifiers.some(item => item.toLowerCase() === 'match-case');
    const compare = text => (matchCase ? String(text) : String(text).toLowerCase());
    if (mode.kind === 'all') return true;
    if (mode.kind === 'except') return compare(name) !== compare(mode.name);
    let matched;
    if (mode.kind === 'prefix') matched = compare(name).startsWith(compare(mode.name));
    else if (mode.kind === 'regex') {
      mode.regex.lastIndex = 0;
      matched = mode.regex.test(name) || mode.regex.test(`${name}=${value}`);
    } else matched = compare(name) === compare(mode.name || '');
    return mode.negate ? !matched : matched;
  }

  // ---- Providers ----
  const asRule = entry => (typeof entry === 'string' ? { matchPattern: entry } : entry || {});
  const allowsPageLoad = rule =>
    !Array.isArray(rule.resourceTypes) || !rule.resourceTypes.length || rule.resourceTypes.includes('main_frame');

  /** Compiles a CLN rule file's providers once, for clean(). */
  function compile(file) {
    return Object.entries(file?.providers || {}).map(([key, provider]) => ({
      key,
      provider,
      patterns: provider.regexPattern ? [`/${provider.regexPattern}/i`] : provider.domainPatterns || ['*'],
      filters: root.LinkumoriRulePipeline.removeParamEntries(provider)
        .map(entry => ({ entry, filter: root.LinkumoriRemoveParam.readRemoveparam(entry.text) }))
        .filter(item => item.filter)
    }));
  }

  function runProvider(item, url, options) {
    const { provider } = item;
    if (Array.isArray(provider.methods) && provider.methods.length && !provider.methods.includes('GET')) return null;
    if (!allowsPageLoad(provider)) return null;
    if (!item.patterns.some(pattern => matchesPattern(pattern, url))) return null;
    for (const exception of provider.exceptions || []) {
      const text = asRule(exception).matchPattern;
      if (/^\|/.test(text) ? matchesPattern(text, url) : (patternRegex(`/${text}/i`) || /$^/).test(url)) return null;
    }
    if (provider.block === true)
      return options.blockOn ? { url, blocked: true, removed: [], provider: item.key } : null;

    const removed = [];
    let current = url;
    if (options.redirectOn) {
      for (const entry of provider.redirections || []) {
        const rule = asRule(entry);
        if (!allowsPageLoad(rule) || rule.active === false) continue;
        const fixed = /^(.*?)\$redirect=(.+)$/.exec(rule.matchPattern);
        if (fixed && matchesPattern(fixed[1], current))
          return { url: fixed[2], redirected: true, removed, provider: item.key };
        const match = !fixed && (patternRegex(`/${rule.matchPattern}/i`) || /$^/).exec(current);
        if (match && match[1]) {
          const target = safeDecode(match[1]);
          if (/^https?:\/\//i.test(target)) return { url: target, redirected: true, removed, provider: item.key };
        }
      }
      for (const entry of provider.paramRedirects || []) {
        const rule = asRule(entry);
        const name = new RegExp(`^(?:${rule.matchPattern})$`, rule.flags ?? 'i');
        const parts = splitURL(current);
        for (const piece of (parts.query || '').split('&')) {
          const equal = piece.indexOf('=');
          const value = safeDecode(equal < 0 ? '' : piece.slice(equal + 1));
          if (name.test(safeDecode(equal < 0 ? piece : piece.slice(0, equal))) && /^https?:\/\//i.test(value))
            return { url: value, redirected: true, removed, provider: item.key };
        }
      }
    }

    // rawRules, rules and referral, in the order CLN 1.0 defines.
    for (const step of root.LinkumoriRulePipeline.entries(provider, !options.keepReferral)) {
      const rule = step.rule;
      if (!allowsPageLoad(rule)) continue;
      if ((rule.exceptions || []).some(text => (patternRegex(`/${text}/i`) || /$^/).test(current))) continue;
      if (step.stage === 0) {
        if (root.LinkumoriRemoveParam.splitRawRule(step.text)) continue;
        let regex;
        try {
          regex = new RegExp(step.text, rule.flags ?? 'gi');
        } catch (_) {
          continue;
        }
        const replacement = rule.replacePattern ? rule.replacePattern.replace(/§(\d+)§/g, '$$$1') : '';
        const next = current.replace(regex, replacement);
        if (next !== current) {
          removed.push(step.text);
          current = next;
        }
        continue;
      }
      let name;
      try {
        name = new RegExp(`^(?:${step.text})$`, rule.flags ?? 'i');
      } catch (_) {
        continue;
      }
      current = editParams(
        current,
        (param, value) =>
          name.test(param) ? (rule.replacePattern ? rule.replacePattern.replace(/§1§/g, value) : true) : false,
        removed
      );
    }

    // $removeparam filters, after the sorted entries, guarded by the provider's @@ entries.
    const usable = item.filters.filter(
      ({ entry, filter }) =>
        !(entry.referral && options.keepReferral) &&
        entry.rule.active !== false &&
        allowsPageLoad(entry.rule) &&
        (filter.pattern === '*' || matchesPattern(filter.pattern, url)) &&
        modifiersAllow(filter, url)
    );
    const exceptions = usable.filter(({ filter }) => filter.exception).map(({ filter }) => filter);
    const strip = usable.filter(({ filter }) => !filter.exception).map(({ filter }) => filter);
    if (strip.length)
      current = editParams(
        current,
        (param, value) =>
          !exceptions.some(filter => filterMatches(filter, param, value)) &&
          strip.some(filter => filterMatches(filter, param, value)),
        removed
      );
    return current !== url ? { url: current, removed, provider: item.key } : null;
  }

  /**
   * Cleans one link. Returns { url, removed: [names], providers: [keys], redirected, blocked }
   * or null when the text is not an http(s) link.
   */
  function clean(compiled, input, options = {}) {
    let current;
    try {
      current = new URL(String(input).trim()).href;
    } catch (_) {
      return null;
    }
    if (!/^https?:/i.test(current)) return null;
    const result = { url: current, removed: [], providers: [], redirected: false, blocked: false };
    const seen = new Set([current]);
    for (let cycle = 0; cycle < MAX_CYCLES; cycle++) {
      let changed = null;
      for (const item of compiled) {
        changed = runProvider(item, current, options);
        if (changed) break;
      }
      if (!changed) break;
      result.removed.push(...changed.removed);
      if (!result.providers.includes(changed.provider)) result.providers.push(changed.provider);
      if (changed.blocked) {
        result.blocked = true;
        break;
      }
      if (changed.redirected) result.redirected = true;
      if (seen.has(changed.url)) break;
      seen.add(changed.url);
      current = changed.url;
    }
    result.url = current;
    return result;
  }

  root.LinkumoriDemo = Object.freeze({ clean, compile, patternRegex });

  // ---- The page ----
  if (typeof document === 'undefined') return;
  document.addEventListener('DOMContentLoaded', () => {
    const box = document.getElementById('demo');
    if (!box) return;
    const input = document.getElementById('demo-input');
    const out = document.getElementById('demo-out');
    const removedList = document.getElementById('demo-removed');
    const status = document.getElementById('demo-status');
    const keepReferral = document.getElementById('demo-referral');
    const copy = document.getElementById('demo-copy');
    let compiled = null,
      loading = null;

    const load = () =>
      (loading ||= fetch(box.dataset.rules, { cache: 'no-cache' })
        .then(response => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.json();
        })
        .then(file => {
          compiled = compile(file);
          status.textContent = `Built-in rules loaded: ${compiled.length} providers.`;
        })
        .catch(error => {
          status.textContent = `The rules could not be loaded (${error.message}). Open the site from a web server, not as a file.`;
          loading = null;
        }));

    const show = () => {
      if (!compiled) {
        load().then(() => compiled && show());
        return;
      }
      const result = clean(compiled, input.value, { keepReferral: keepReferral.checked, blockOn: true });
      removedList.textContent = '';
      if (!result) {
        out.textContent = 'Paste a link that starts with http:// or https://.';
        out.classList.add('is-none');
        copy.disabled = true;
        return;
      }
      out.classList.remove('is-none');
      copy.disabled = false;
      if (result.blocked) {
        out.textContent = 'Blocked: a rule marks this address as tracking.';
        out.classList.add('is-none');
        copy.disabled = true;
      } else out.textContent = result.url;
      const names = [...new Set(result.removed)];
      if (!names.length && !result.blocked) {
        const li = document.createElement('li');
        li.className = 'none';
        li.textContent = 'Nothing to remove.';
        removedList.append(li);
      }
      for (const name of names) {
        const li = document.createElement('li');
        li.textContent = name;
        removedList.append(li);
      }
      if (result.providers.length)
        status.textContent = `Matched ${result.providers.join(', ')} · ${compiled.length} providers loaded.`;
    };

    let timer = null;
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(show, 120);
    });
    input.addEventListener('focus', load, { once: true });
    keepReferral.addEventListener('change', show);
    box.querySelectorAll('[data-sample]').forEach(button =>
      button.addEventListener('click', () => {
        input.value = button.dataset.sample;
        show();
      })
    );
    copy.addEventListener('click', () => {
      if (!navigator.clipboard) return;
      navigator.clipboard.writeText(out.textContent).then(() => {
        copy.textContent = 'Copied';
        setTimeout(() => (copy.textContent = 'Copy'), 1500);
      });
    });
    show();
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
