/*
 * Linkumori — src/shared/linkumori_rule_pins.js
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
 * A rule without an "id" gets one generated from its text (see
 * linkumori_rule_ids.js), so when its text changes upstream its id changes
 * and a setting saved under the old id stops applying. The first time such
 * a rule is switched off, its id is pinned here: a pin records the
 * provider, list, id and the rule's text at that moment. On every load the
 * pin is matched against the provider's current rules (same text, same
 * generated id, or text similar enough) and the matched rule keeps the
 * pinned id however its text has drifted. A pin that matches nothing is
 * reported as orphaned instead of silently doing nothing.
 *
 * Pins are only made for rules someone switched off, so the store stays
 * small; rules with their own "id" never need one.
 *
 * Loaded as a classic script after linkumori_rule_ids.js (background,
 * custom rules page) and imported by linkumori.js; all read
 * globalThis.LinkumoriIdPins.
 */
(function (root) {
  'use strict';

  const PINS_KEY = 'linkumori_rule_id_pins';
  const MATCH_CUTOFF = 0.8;
  const SEP = '\u0000';

  const ids = () => root.LinkumoriIdentity;
  const isRecord = root.LinkumoriRuleFormat.isObject;
  const asList = value => (Array.isArray(value) ? value : []);
  const trimmedString = value => (typeof value === 'string' ? value.trim() : '');
  const distinctStrings = values =>
    Array.from(new Set(asList(values).map(v => String(v || '').trim()))).filter(Boolean);

  function ruleFingerprint(section, text) {
    const ruleText = String(text || '');
    return { text: ruleText, hash: ids().fnvHash36(section + SEP + ruleText) };
  }

  // Counts each pair of adjacent characters in the text.
  function pairCounts(text) {
    const counts = new Map();
    for (let at = 1; at < text.length; at++) {
      const pair = text[at - 1] + text[at];
      counts.set(pair, 1 + (counts.get(pair) ?? 0));
    }
    return counts;
  }

  // Dice coefficient over character pairs: 1 for equal text, 0 for nothing shared.
  function diceSimilarity(left, right) {
    const first = String(left || '');
    const second = String(right || '');
    if (first === second) return 1;
    if (Math.min(first.length, second.length) < 2) return 0;
    const secondPairs = pairCounts(second);
    let common = 0;
    for (const [pair, count] of pairCounts(first)) common += Math.min(count, secondPairs.get(pair) || 0);
    return (common * 2) / (first.length + second.length - 2);
  }

  function normalizePin(raw) {
    if (!isRecord(raw)) return null;
    const provider = trimmedString(raw.provider);
    const generatedId = trimmedString(raw.generatedId);
    const section = typeof raw.section === 'string' ? raw.section : '';
    const toggled = isRecord(raw.fingerprintAtToggle) ? raw.fingerprintAtToggle : null;
    const toggledText = toggled && typeof toggled.text === 'string' ? toggled.text : '';
    if (!provider || !generatedId || !toggledText || !ids().ID_LISTS.includes(section)) return null;

    const pin = {
      provider,
      section,
      generatedId,
      sourceListId: (typeof raw.sourceListId === 'string' && raw.sourceListId) || 'built-in',
      fingerprintAtToggle: ruleFingerprint(section, toggledText),
      disableKeys: distinctStrings(raw.disableKeys),
      pinnedAt: typeof raw.pinnedAt === 'string' ? raw.pinnedAt : ''
    };
    const lastSeen = raw.lastSeenText;
    if (typeof lastSeen === 'string' && lastSeen !== '' && lastSeen !== toggledText) pin.lastSeenText = lastSeen;
    return pin;
  }

  const samePin = (a, b) => a.provider === b.provider && a.generatedId === b.generatedId;
  const mergeKeys = (target, source) => {
    target.disableKeys = distinctStrings(target.disableKeys.concat(source.disableKeys));
  };

  function tidyPins(value) {
    let parsed = value;
    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed);
      } catch (_) {
        parsed = null;
      }
    }
    const byKey = new Map();
    for (const item of asList(parsed)) {
      const pin = normalizePin(item);
      if (!pin) continue;
      const key = pin.provider + SEP + pin.generatedId;
      if (byKey.has(key)) mergeKeys(byKey.get(key), pin);
      else byKey.set(key, pin);
    }
    return Array.from(byKey.values());
  }

  function pinFor(details) {
    const { provider, section, generatedId, text, sourceListId, disableKeys } = details;
    const pinnedAt = new Date().toISOString();
    return normalizePin({
      provider,
      section,
      generatedId,
      sourceListId,
      fingerprintAtToggle: { text },
      disableKeys,
      pinnedAt
    });
  }

  function mergePin(pins, pin) {
    const list = tidyPins(pins);
    const incoming = normalizePin(pin);
    if (incoming) {
      const current = list.find(item => samePin(item, incoming));
      if (current) mergeKeys(current, incoming);
      else list.push(incoming);
    }
    return list;
  }

  function pinOf(pins, provider, generatedId) {
    for (const pin of asList(pins)) {
      if (pin && pin.provider === provider && pin.generatedId === generatedId) return pin;
    }
    return null;
  }

  const textsOf = pin => [pin.fingerprintAtToggle.text].concat(pin.lastSeenText ? [pin.lastSeenText] : []);
  const bestSimilarity = (pin, text) => Math.max(...textsOf(pin).map(known => diceSimilarity(known, text)));

  // Rules with generated ids in each section, one per distinct text, in list order.
  function generatedCandidates(providerData) {
    const assigned = ids().idsForProvider(providerData || {});
    const bySection = {};
    for (const section of ids().ID_LISTS) {
      const texts = new Set();
      bySection[section] = [];
      asList(providerData && providerData[section]).forEach((rule, index) => {
        const slot = assigned[section][index];
        if (!slot || !slot.generated) return;
        const text = ids().textOfRule(rule);
        if (texts.has(text)) return;
        texts.add(text);
        bySection[section].push({ index, text, id: slot.id });
      });
    }
    return bySection;
  }

  function matchPins(providerData, pins) {
    const overrides = new Map();
    const results = [];
    const active = asList(pins).filter(Boolean);
    if (!active.length) return { overrides, results };

    const candidates = generatedCandidates(providerData);
    const taken = new Set();
    const found = new Map();
    const slotKey = (pin, candidate) => pin.section + SEP + candidate.text;
    const available = (pin, candidate) => !taken.has(slotKey(pin, candidate));
    const take = (pin, candidate, status, similarity) => {
      const key = slotKey(pin, candidate);
      taken.add(key);
      found.set(pin, { pin, status, index: candidate.index, text: candidate.text, similarity });
      if (candidate.id !== pin.generatedId) overrides.set(key, pin.generatedId);
    };
    const unmatched = () => active.filter(pin => !found.has(pin));

    // Pass 1: the rule still has a text the pin remembers.
    for (const pin of active) {
      const texts = textsOf(pin);
      const hit = candidates[pin.section].find(c => available(pin, c) && texts.includes(c.text));
      if (hit) take(pin, hit, 'exact', 1);
    }
    // Pass 2: the rule's generated id is still the pinned one.
    for (const pin of unmatched()) {
      const hit = candidates[pin.section].find(c => available(pin, c) && c.id === pin.generatedId);
      if (hit) take(pin, hit, 'id', bestSimilarity(pin, hit.text));
    }
    // Pass 3: closest remaining text above the threshold, best pairs first.
    const scored = [];
    for (const pin of unmatched()) {
      for (const candidate of candidates[pin.section]) {
        if (!available(pin, candidate)) continue;
        const similarity = bestSimilarity(pin, candidate.text);
        if (similarity >= MATCH_CUTOFF) scored.push({ pin, candidate, similarity });
      }
    }
    scored.sort((x, y) => y.similarity - x.similarity);
    for (const { pin, candidate, similarity } of scored) {
      if (!found.has(pin) && available(pin, candidate)) take(pin, candidate, 'similar', similarity);
    }

    for (const pin of active) {
      results.push(found.get(pin) || { pin, status: 'orphaned', index: -1, text: '', similarity: 0 });
    }
    return { overrides, results };
  }

  root.LinkumoriIdPins = Object.freeze({
    PINS_KEY,
    MATCH_CUTOFF,
    pinFor,
    pinOf,
    ruleFingerprint,
    tidyPins,
    matchPins,
    diceSimilarity,
    mergePin
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
