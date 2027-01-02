/*
 * Linkumori — src/shared/linkumori_rule_ids.js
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
 * Every rule has an id: its own "id", or one generated from its list and
 * text ("utm_source" in rules → "field-utm-source"). The rule on/off
 * controls, show-rule and the custom rules editor all use these ids, so
 * the engine, storage, the editor and the CLI must generate the same ones.
 * See docs/filter-syntax.md §9.
 *
 * Loaded as a classic script (background, custom rules page) and imported
 * by linkumori.js; all read globalThis.LinkumoriIdentity.
 */
(function (root) {
  'use strict';

  const SEP = '\u0000';
  // Section → id prefix, in the order sections are scanned.
  const PREFIX_BY_SECTION = Object.freeze({
    exceptions: 'exception',
    rules: 'field',
    referral: 'referral',
    rawRules: 'raw',
    redirections: 'redirect',
    paramRedirects: 'param-redirect'
  });
  const ID_LISTS = Object.freeze(Object.keys(PREFIX_BY_SECTION));
  const LISTS_SHARING_TEXT = Object.freeze(['rules', 'rawRules', 'referral', 'paramRedirects']);
  const CAPABILITY_ORDER = Object.freeze(['strip', 'rewrite', 'except', 'redirect', 'block']);
  const CLN_READS_VERSION = root.LinkumoriRuleFormat.VERSION;
  const NAME_ESCAPES = '~|/,\\';

  const isRecord = root.LinkumoriRuleFormat.isObject;
  const isObjectLike = value => Boolean(value) && typeof value === 'object';
  const listOf = (provider, section) => {
    const value = provider ? provider[section] : undefined;
    return Array.isArray(value) ? value : [];
  };
  const aliasesOf = rule => (isObjectLike(rule) && Array.isArray(rule.aliases) ? rule.aliases : []);
  const marksReferral = rule => isRecord(rule) && rule.referral === true;
  const pushTo = (map, key, value) => {
    const bucket = map.get(key);
    if (bucket) bucket.push(value);
    else map.set(key, [value]);
  };

  // 32-bit FNV-1a, written out in base 36.
  function fnvHash36(value) {
    const text = String(value || '');
    let state = 0x811c9dc5;
    for (let at = 0; at < text.length; at += 1) state = Math.imul(state ^ text.charCodeAt(at), 0x01000193);
    return (state >>> 0).toString(36);
  }

  function textToId(value) {
    const words = String(value || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    return words.join('-');
  }

  function plainIdFor(section, matchPattern) {
    const slug = textToId(matchPattern).slice(0, 32);
    return (PREFIX_BY_SECTION[section] || 'field') + '-' + (slug || fnvHash36(matchPattern));
  }

  function textOfRule(rule) {
    if (typeof rule === 'string') return rule;
    return isRecord(rule) && typeof rule.matchPattern === 'string' ? rule.matchPattern : '';
  }

  function explicitIdOf(rule) {
    return isRecord(rule) && typeof rule.id === 'string' && rule.id !== '' ? rule.id : null;
  }

  function idsForProvider(provider) {
    const taken = new Set();
    const textsByBase = new Map();
    for (const section of ID_LISTS) {
      for (const rule of listOf(provider, section)) {
        const own = explicitIdOf(rule);
        if (own) taken.add(own);
        for (const alias of aliasesOf(rule)) if (typeof alias === 'string') taken.add(alias);
        const text = textOfRule(rule);
        if (own || !text) continue;
        const base = plainIdFor(section, text);
        if (!textsByBase.has(base)) textsByBase.set(base, new Set());
        textsByBase.get(base).add(section + SEP + text);
      }
    }
    const assigned = {};
    for (const section of ID_LISTS) {
      assigned[section] = listOf(provider, section).map(rule => {
        const own = explicitIdOf(rule);
        if (own) return { id: own, generated: false };
        const text = textOfRule(rule);
        if (!text) return null;
        const base = plainIdFor(section, text);
        const ambiguous = taken.has(base) || textsByBase.get(base).size > 1;
        return { id: ambiguous ? base + '-' + fnvHash36(text) : base, generated: true };
      });
    }
    return assigned;
  }

  // Whether two entries with the same text in this list would replace each other.
  function idFromText(section, text, isRemoveParamText) {
    switch (section) {
      case 'rawRules':
        return !text.trim().startsWith('@@');
      case 'rules':
      case 'referral':
        return !isRemoveParamText(text);
      default:
        return false;
    }
  }

  function describeEntry(section, index, rule) {
    const own = explicitIdOf(rule);
    return section + '[' + index + ']' + (own ? ' (id "' + own + '")' : '');
  }

  const sameEntry = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function textCollisions(provider, isRemoveParamText, report, replaced) {
    for (const section of LISTS_SHARING_TEXT) {
      const entries = listOf(provider, section);
      const positionsByText = new Map();
      entries.forEach((rule, index) => {
        const text = textOfRule(rule);
        if (text && idFromText(section, text, isRemoveParamText)) {
          pushTo(positionsByText, (isObjectLike(rule) && rule.referral === true) + SEP + text, index);
        }
      });
      for (const [first, ...later] of positionsByText.values()) {
        for (const index of later) {
          if (sameEntry(entries[first], entries[index])) continue;
          const text = textOfRule(entries[index]);
          replaced.add(section + SEP + text);
          report.push({
            severity: 'error',
            message:
              `${describeEntry(section, first, entries[first])} and ${describeEntry(section, index, entries[index])} ` +
              `both match "${text}"; only one of them takes effect — merge them into one entry`,
            section,
            text
          });
        }
      }
    }
  }

  function idOwners(provider, assigned) {
    const owners = new Map();
    for (const section of ID_LISTS) {
      listOf(provider, section).forEach((rule, index) => {
        const slot = assigned[section][index];
        if (!slot) return;
        const where = describeEntry(section, index, rule);
        pushTo(owners, slot.id, { where, section, rule, generated: slot.generated });
        for (const alias of aliasesOf(rule)) {
          if (typeof alias === 'string' && alias !== slot.id) {
            pushTo(owners, alias, { where: where + ' alias', section, rule, generated: false });
          }
        }
      });
    }
    return owners;
  }

  function idAndTextClashes(provider, isRemoveParamText, options = {}) {
    const report = [];
    const warn = message => report.push({ severity: 'warning', message });
    const replaced = new Set();
    textCollisions(provider, isRemoveParamText, report, replaced);
    if (options.ids === false) return report;

    const assigned = idsForProvider(provider);
    const owners = idOwners(provider, assigned);
    const placesOf = list => list.map(owner => owner.where);

    for (const [name, list] of owners) {
      if (list.length < 2 || list.every(owner => !owner.generated)) continue;
      if (list.some(owner => !owner.generated)) {
        report.push({ severity: 'error', message: `rule id "${name}" belongs to ${placesOf(list).join(' and ')}` });
        continue;
      }
      const lead = list[0];
      if (list.every(owner => sameEntry(owner.rule, lead.rule))) continue;
      if (replaced.has(lead.section + SEP + textOfRule(lead.rule))) continue;
      warn(
        `${placesOf(list).join(', ')} share the generated id "${name}", ` +
          'so turning one off turns off all of them — give each its own "id"'
      );
    }

    for (const section of ID_LISTS) {
      listOf(provider, section).forEach((rule, index) => {
        const slot = assigned[section][index];
        if (!slot || !slot.generated) return;
        const text = textOfRule(rule);
        const base = plainIdFor(section, text);
        if (slot.id === base) return;
        const holder = (owners.get(base) || []).find(owner => !owner.generated);
        if (!holder) return;
        warn(
          `${holder.where} uses "${base}", the id ${describeEntry(section, index, rule)} ` +
            `"${text}" would get, so that rule's id is "${slot.id}" instead and an on/off ` +
            `setting saved under "${base}" now applies to ${holder.where} — pick a different id`
        );
      });
    }
    return report;
  }

  function orderWarnings(provider, isRemoveParamText) {
    return referralOverlapWarnings(provider, isRemoveParamText);
  }

  function clnVersionIssue(data) {
    if (!isRecord(data) || !Object.prototype.hasOwnProperty.call(data, 'cln') || data.cln === CLN_READS_VERSION) {
      return null;
    }
    return `"cln" is ${JSON.stringify(data.cln)}, but this version of Linkumori only reads CLN "${CLN_READS_VERSION}"`;
  }

  function acceptsRedirectTarget(value) {
    if (typeof value !== 'string' || value.trim() === '') return false;
    try {
      const target = new URL(value.trim());
      return ['http:', 'https:'].includes(target.protocol) && target.hostname !== '';
    } catch (_) {
      return false;
    }
  }

  function removeParamEscapeIssue(value) {
    let text = String(value || '').trim();
    if (text[0] === '~') text = text.slice(1).trim();
    // A /regex/ value is left to the regex parser.
    if (text[0] !== '\\' && /^\/(?:\\.|[^/])+\/[a-z]*$/i.test(text)) return null;
    let at = text.indexOf('\\');
    while (at !== -1) {
      const escaped = text.charAt(at + 1);
      if (escaped === '' || !NAME_ESCAPES.includes(escaped)) {
        return `has "\\${escaped}" in its $removeparam value; only \\~, \\|, \\/, \\, and \\\\ are escapes (write a backslash as \\\\)`;
      }
      at = text.indexOf('\\', at + 2);
    }
    return null;
  }

  function capabilitiesUsedBy(data) {
    const seen = new Set();
    const providers = isObjectLike(data) && isObjectLike(data.providers) ? data.providers : {};
    for (const provider of Object.values(providers)) {
      if (!isRecord(provider)) continue;
      for (const section of ['rules', 'rawRules', 'referral']) {
        for (const rule of listOf(provider, section)) {
          const text = textOfRule(rule).trim();
          if (text) seen.add(text.startsWith('@@') ? 'except' : 'strip');
        }
      }
      const rewrites = ID_LISTS.some(section =>
        listOf(provider, section).some(rule => isObjectLike(rule) && typeof rule.replacePattern === 'string')
      );
      if (rewrites) seen.add('rewrite');
      if (listOf(provider, 'exceptions').length) seen.add('except');
      const redirects =
        listOf(provider, 'redirections').length ||
        listOf(provider, 'paramRedirects').length ||
        provider.redirectTab === true;
      if (redirects) seen.add('redirect');
      if (provider.block === true) seen.add('block');
    }
    return CAPABILITY_ORDER.filter(capability => seen.has(capability));
  }

  function withoutRedirects(provider) {
    const { redirections: _r, paramRedirects: _p, redirectTab: _t, ...rest } = provider;
    if (Array.isArray(rest.rawRules)) {
      rest.rawRules = rest.rawRules.map(rule => {
        if (typeof rule === 'string') return { matchPattern: rule, _linkumoriNoRedirect: true };
        return isRecord(rule) ? Object.assign({}, rule, { _linkumoriNoRedirect: true }) : rule;
      });
    }
    return rest;
  }

  function limitToCapabilities(data, acceptedCapabilities) {
    const accepted = new Set(Array.isArray(acceptedCapabilities) ? acceptedCapabilities : []);
    const keepRedirect = accepted.has('redirect');
    const keepBlock = accepted.has('block');
    if ((keepRedirect && keepBlock) || !isObjectLike(data) || !isObjectLike(data.providers)) return data;
    const providers = {};
    for (const [name, provider] of Object.entries(data.providers)) {
      if (!isRecord(provider)) {
        providers[name] = provider;
        continue;
      }
      const limited = keepRedirect ? Object.assign({}, provider) : withoutRedirects(provider);
      if (!keepBlock) delete limited.block;
      providers[name] = limited;
    }
    return Object.assign({}, data, { providers });
  }

  function referralOverlapWarnings(provider, isRemoveParamText) {
    const report = [];
    const warn = (message, text, kind) => report.push({ severity: 'warning', message, text, kind });
    const firstPlain = new Map();
    const firstFlagged = new Map();
    listOf(provider, 'rules').forEach((rule, index) => {
      const text = textOfRule(rule);
      if (!text || !idFromText('rules', text, isRemoveParamText)) return;
      const target = marksReferral(rule) ? firstFlagged : firstPlain;
      if (!target.has(text)) target.set(text, index);
    });
    const plainSpot = text => `rules[${firstPlain.get(text)}]`;
    const replacesPlain = (where, text) =>
      `${where}, so it replaces ${plainSpot(text)} while referral-marketing rules run, and ${plainSpot(text)} ` +
      'runs alone when referral marketing is allowed; keep one of them';

    for (const [text, index] of firstFlagged) {
      if (!firstPlain.has(text)) continue;
      const where = `rules[${index}] "${text}" has "referral": true and is also in ${plainSpot(text)} without it`;
      warn(replacesPlain(where, text), text, 'flagged-rules');
    }
    const handled = new Set();
    listOf(provider, 'referral').forEach((rule, index) => {
      const text = textOfRule(rule);
      if (!text || handled.has(text) || !idFromText('referral', text, isRemoveParamText)) return;
      handled.add(text);
      if (firstPlain.has(text)) {
        warn(replacesPlain(`referral[${index}] "${text}" is also in ${plainSpot(text)}`, text), text, 'referral-rules');
      }
      if (firstFlagged.has(text)) {
        warn(
          `referral[${index}] "${text}" is also in rules[${firstFlagged.get(text)}] with "referral": true, ` +
            `so only referral[${index}] takes effect; keep one of them`,
          text,
          'referral-flagged'
        );
      }
    });
    return report;
  }

  // Names a provider by what it matches: its URL pattern or its domain
  // patterns in any order. The disabled providers are stored this way.
  function providerSignature(provider) {
    const textsOf = value =>
      [value].flat().flatMap(item => (typeof item === 'string' && item.trim() ? [item.trim()] : []));
    const [regexPattern] = textsOf(provider?.regexPattern);
    if (regexPattern) return `url:${regexPattern}`;
    const domains = [...new Set(textsOf(provider?.domainPatterns))].sort((a, b) => a.localeCompare(b));
    return domains.length ? `domain:${domains.join('||')}` : '';
  }

  root.LinkumoriIdentity = Object.freeze({
    CLN_READS_VERSION,
    CAPABILITY_ORDER,
    ID_LISTS,
    capabilitiesUsedBy,
    clnVersionIssue,
    removeParamEscapeIssue,
    acceptsRedirectTarget,
    limitToCapabilities,
    idsForProvider,
    plainIdFor,
    providerSignature,
    referralOverlapWarnings,
    idAndTextClashes,
    orderWarnings,
    textOfRule,
    fnvHash36
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
