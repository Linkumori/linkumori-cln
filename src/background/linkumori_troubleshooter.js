/*
 * Linkumori — src/background/linkumori_troubleshooter.js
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
 * Answers "did Linkumori break this page, and which rule?" for one tab.
 *
 * 1. Pause check: cleaning is paused for the tab's site (temporary tab
 *    whitelist), the tab reloads, and the person says whether the page
 *    works now.
 * 2. Rule hunt: the rules that fired on the tab are switched off one at
 *    a time; after each, the tab reloads and the person says whether the
 *    page is fixed. The rule that fixes it stays off; every other rule is
 *    switched back on.
 *
 * The state is kept in session storage, so it survives the popup closing
 * and the background page unloading.
 */
const DIAGNOSIS_SESSION_PREFIX = 'linkumori_troubleshooter_diagnosis_';
const DIAGNOSIS_RULE_LIMIT = 64;
const diagnosesByTab = new Map();
let diagnosesReady = null;

const listOrEmpty = value => (Array.isArray(value) ? value : []);
const sizeOf = value => (Array.isArray(value) ? value.length : 0);
const failure = key => ({ success: false, error: diagnosisText(key) });
const engineCall = name => (typeof globalThis[name] === 'function' ? globalThis[name] : null);
const whitelistCall = name => (typeof globalThis[name] === 'function' ? globalThis[name] : null);

const diagnosisText = key => globalThis.LinkumoriRuntime?.message(key) || key;

function diagnosisStore() {
  if (typeof browser === 'undefined') return null;
  return browser.storage?.session || null;
}

// Reads saved diagnoses once; a paused site goes back on the tab's temporary whitelist.
function readDiagnoses() {
  diagnosesReady ||= (async () => {
    const store = diagnosisStore();
    if (!store?.get) return;
    try {
      const saved = (await store.get(null)) || {};
      for (const key of Object.keys(saved)) {
        const value = saved[key];
        if (!key.startsWith(DIAGNOSIS_SESSION_PREFIX) || !value || typeof value !== 'object') continue;
        const tabId = Number(key.slice(DIAGNOSIS_SESSION_PREFIX.length));
        if (!Number.isInteger(tabId) || tabId < 0) continue;
        diagnosesByTab.set(tabId, value);
        const pause = whitelistCall('pauseSiteInTab');
        if (value.phase === 'paused' && value.domain && pause) pause(value.domain, tabId);
      }
    } catch (_) {}
  })();
  return diagnosesReady;
}

async function writeDiagnosis(tabId) {
  const store = diagnosisStore();
  if (!store?.set) return false;
  const key = DIAGNOSIS_SESSION_PREFIX + tabId;
  const state = diagnosesByTab.get(tabId);
  try {
    await (state ? store.set({ [key]: state }) : store.remove(key));
    return true;
  } catch (_) {
    return false;
  }
}

// The part of a diagnosis the popup shows.
function diagnosisView(state) {
  if (!state) return { phase: 'idle' };
  const hunting = state.phase === 'bisect' && Array.isArray(state.testing);
  const testedRules = hunting ? state.testing.map(index => state.rules?.[index]) : [];
  const view = {
    phase: state.phase,
    domain: state.domain || '',
    verdict: state.verdict || null,
    round: state.round || 0,
    totalRules: sizeOf(state.rules),
    suspects: sizeOf(state.suspects),
    testing: sizeOf(state.testing),
    roundsLeft: sizeOf(state.suspects),
    remaining: state.phase === 'found' ? sizeOf(state.remaining) : 0,
    culprit: null,
    testingRuleIds: testedRules.map(rule => rule?.runtimeRuleId).filter(Boolean),
    skipped: sizeOf(state.skipped),
    passed: sizeOf(state.passed),
    keptOff: sizeOf(state.keptOff),
    testingRules: testedRules
      .filter(Boolean)
      .map(rule => ({ label: rule.label || rule.ruleId || '', providerName: rule.providerName || '' }))
  };
  const culprit = Number.isInteger(state.culprit) ? state.rules?.[state.culprit] : null;
  if (culprit) view.culprit = Object.assign({}, culprit);
  return view;
}

function asTabId(tabId) {
  const number = Number(tabId);
  return Number.isInteger(number) && number >= 0 ? number : null;
}

// Loads saved diagnoses, then returns the tab id (or null) and its diagnosis.
async function tabDiagnosis(tabId) {
  await readDiagnoses();
  const id = asTabId(tabId);
  return { id, state: id === null ? null : diagnosesByTab.get(id) };
}

async function diagnosisFor(tabId) {
  const { state } = await tabDiagnosis(tabId);
  return diagnosisView(state);
}

async function keepAndReport(id, state) {
  diagnosesByTab.set(id, state);
  await writeDiagnosis(id);
  return { success: true, diagnosis: diagnosisView(state) };
}

async function beginPauseTest(tabId, domain) {
  const { id, state: current } = await tabDiagnosis(tabId);
  const site = String(domain || '')
    .toLowerCase()
    .trim();
  if (id === null || !site) return failure('troubleshooter_error_invalid_tab');
  if (current?.phase === 'bisect') {
    return failure('troubleshooter_error_search_running');
  }
  const pausedSites = whitelistCall('pausedSitesInTab');
  const wasPaused = Boolean(pausedSites) && pausedSites(id).includes(site);
  const pause = whitelistCall('pauseSiteInTab');
  if (!wasPaused && pause) pause(site, id);
  return keepAndReport(id, { phase: 'paused', domain: site, addedPause: !wasPaused, startedAt: Date.now() });
}

// Undoes the pause this diagnosis added (not one the person had already set).
function liftPause(id, state) {
  const unpause = whitelistCall('unpauseSiteInTab');
  if (state?.addedPause && state.domain && unpause) unpause(state.domain, id);
}

async function reportPauseTest(tabId, worksNow) {
  const { id, state } = await tabDiagnosis(tabId);
  if (state?.phase !== 'paused') {
    return failure('troubleshooter_error_no_pause_check');
  }
  liftPause(id, state);
  const verdict = worksNow === true ? 'linkumori' : 'not-linkumori';
  return keepAndReport(id, { phase: 'checked', domain: state.domain, verdict, startedAt: state.startedAt });
}

const switches = (state, indexes, enabled) =>
  indexes.map(index => ({ identity: state.rules[index].identity, enabled }));

// Switches off the first remaining suspect for the next round.
function switchOffNextSuspect(state) {
  state.testing = state.suspects.slice(0, 1);
  state.round = (state.round || 0) + 1;
  return globalThis.setRuleSwitches(switches(state, state.testing, false));
}

// Switches the rules tested this round back on, except those to keep off.
async function switchBackTested(state, keepOff = []) {
  if (!sizeOf(state?.testing)) return;
  const kept = new Set(keepOff);
  const back = state.testing.filter(index => !kept.has(index));
  state.testing = [];
  if (back.length) await globalThis.setRuleSwitches(switches(state, back, true));
}

// The fired rules that are on and can be switched, one per rule, at most DIAGNOSIS_RULE_LIMIT.
function huntableRules(identities) {
  const stateOf = engineCall('ruleSwitchState');
  if (!stateOf) return [];
  const seen = new Set();
  const found = [];
  for (const identity of listOrEmpty(identities)) {
    if (!identity || typeof identity !== 'object') continue;
    const rule = stateOf(identity);
    const key = rule?.runtimeRuleId || rule?.toggleId;
    if (!rule?.available || !rule.enabled || seen.has(key)) continue;
    seen.add(key);
    found.push({
      identity,
      ruleId: rule.ruleId,
      runtimeRuleId: rule.runtimeRuleId || '',
      providerName: rule.providerName,
      section: rule.section,
      label: String(identity.ruleId || rule.ruleId || '')
    });
  }
  return found.slice(0, DIAGNOSIS_RULE_LIMIT);
}

function countHuntableRules(identities) {
  return { success: true, count: huntableRules(identities).length };
}

function huntRuleKey(rule) {
  if (rule?.runtimeRuleId) return rule.runtimeRuleId;
  return (rule?.providerName || '') + '\u0000' + (rule?.label || rule?.ruleId || '');
}

// Fired rules the hunt has not seen yet, up to the rule limit.
function unseenHuntRules(state, identities) {
  const seen = new Set(listOrEmpty(state?.rules).map(huntRuleKey));
  const room = Math.max(0, DIAGNOSIS_RULE_LIMIT - (state?.rules?.length || 0));
  return huntableRules(identities)
    .filter(rule => !seen.has(huntRuleKey(rule)))
    .slice(0, room);
}

async function countNewHuntRules(tabId, identities) {
  const { state } = await tabDiagnosis(tabId);
  const count = state?.phase === 'found' ? unseenHuntRules(state, identities).length : 0;
  return { success: true, count };
}

async function beginRuleHunt(tabId, identities) {
  const { id, state: previous } = await tabDiagnosis(tabId);
  if (id === null) return failure('troubleshooter_error_invalid_tab');
  if (!engineCall('ruleSwitchState') || !engineCall('setRuleSwitches')) {
    return failure('troubleshooter_error_rules_loading');
  }
  if (previous?.phase === 'bisect') await switchBackTested(previous);
  if (previous?.phase === 'paused') liftPause(id, previous);

  const rules = huntableRules(identities);
  if (!rules.length) {
    return failure('troubleshooter_error_no_switchable_rules');
  }
  const state = {
    phase: 'bisect',
    domain: previous?.domain || '',
    verdict: previous?.verdict || null,
    startedAt: Date.now(),
    rules,
    suspects: rules.map((_, index) => index),
    testing: [],
    round: 0,
    culprit: null
  };
  if (rules.length === 1) state.confirming = true;
  const switched = await switchOffNextSuspect(state);
  if (!switched?.success) {
    return {
      success: false,
      error: switched?.error || diagnosisText('troubleshooter_error_switch_off_failed')
    };
  }
  return keepAndReport(id, state);
}

async function reportRuleHunt(tabId, fixedNow, skip = false) {
  const { id, state } = await tabDiagnosis(tabId);
  if (state?.phase !== 'bisect') return failure('troubleshooter_error_no_search');
  const tested = new Set(state.testing);
  const testedList = state.testing.slice();
  const fixed = skip === true ? false : fixedNow === true;
  state.confirming = false;
  if (skip === true) state.skipped = listOrEmpty(state.skipped).concat(testedList);

  const untested = state.suspects.filter(index => !tested.has(index));
  state.suspects = fixed ? state.suspects.filter(index => tested.has(index)) : untested;
  const pinned = fixed && state.suspects.length === 1;
  state.remaining = pinned ? untested : [];
  await switchBackTested(state, pinned ? state.suspects : []);

  if (!state.suspects.length) {
    state.phase = 'not-found';
  } else if (pinned) {
    state.phase = 'found';
    [state.culprit] = state.suspects;
  } else {
    // One suspect left: switch it off once more to confirm it.
    const confirming = state.suspects.length === 1;
    let switched;
    if (confirming) {
      state.confirming = true;
      state.testing = state.suspects.slice();
      state.round = (state.round || 0) + 1;
      switched = await globalThis.setRuleSwitches(switches(state, state.testing, false));
    } else {
      switched = await switchOffNextSuspect(state);
    }
    if (!switched?.success) state.phase = 'not-found';
  }
  await writeDiagnosis(id);
  return { success: true, diagnosis: diagnosisView(state) };
}

async function resumeRuleHunt(tabId, identities = [], keepOff = false) {
  const { id, state } = await tabDiagnosis(tabId);
  if (state?.phase !== 'found') return failure('troubleshooter_error_no_found_rule');
  const culprit = state.culprit;
  const known = Number.isInteger(culprit) && state.rules[culprit];
  if (known && keepOff === true) {
    state.keptOff = listOrEmpty(state.keptOff).concat([culprit]);
  } else if (known) {
    await globalThis.setRuleSwitches([{ identity: state.rules[culprit].identity, enabled: true }]);
    state.passed = listOrEmpty(state.passed).concat([culprit]);
  }
  state.culprit = null;
  state.suspects = listOrEmpty(state.remaining).slice();
  state.remaining = [];
  for (const rule of unseenHuntRules(state, identities)) {
    state.suspects.push(state.rules.length);
    state.rules.push(rule);
  }
  state.testing = [];
  state.confirming = false;
  if (!state.suspects.length) {
    state.phase = 'not-found';
  } else {
    state.phase = 'bisect';
    const switched = await switchOffNextSuspect(state);
    if (!switched?.success) state.phase = 'not-found';
  }
  await writeDiagnosis(id);
  return { success: true, diagnosis: diagnosisView(state) };
}

async function endDiagnosis(tabId) {
  const { id, state } = await tabDiagnosis(tabId);
  if (id === null) return failure('troubleshooter_error_invalid_tab');
  if (state?.phase === 'bisect') await switchBackTested(state);
  if (state?.phase === 'paused') liftPause(id, state);
  diagnosesByTab.delete(id);
  await writeDiagnosis(id);
  return { success: true, diagnosis: diagnosisView(null) };
}

async function saveDiagnosisRecording(json, filename) {
  if (typeof json !== 'string' || !browser.downloads?.download) {
    return failure('troubleshooter_error_download_unavailable');
  }
  const name = String(filename || 'linkumori-troubleshooter.json').replace(/[^a-z0-9._-]/gi, '_');
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  try {
    await browser.downloads.download({ url, filename: name, saveAs: true });
  } catch (error) {
    URL.revokeObjectURL(url);
    const reason = String(error?.message || error);
    if (/cancel/i.test(reason)) return { success: false, canceled: true };
    console.error('[Linkumori] Troubleshooter export failed:', error);
    return { success: false, error: reason };
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return { success: true };
}

if (typeof browser !== 'undefined' && browser.tabs?.onRemoved?.addListener) {
  browser.tabs.onRemoved.addListener(async tabId => {
    await readDiagnoses();
    if (diagnosesByTab.has(tabId)) await endDiagnosis(tabId);
  });
}

readDiagnoses();

Object.assign(globalThis, {
  DIAGNOSIS_SESSION_PREFIX,
  DIAGNOSIS_RULE_LIMIT,
  diagnosisText,
  diagnosisStore,
  readDiagnoses,
  writeDiagnosis,
  diagnosisView,
  asTabId,
  diagnosisFor,
  beginPauseTest,
  liftPause,
  reportPauseTest,
  switchOffNextSuspect,
  switchBackTested,
  huntableRules,
  countHuntableRules,
  huntRuleKey,
  unseenHuntRules,
  countNewHuntRules,
  beginRuleHunt,
  reportRuleHunt,
  resumeRuleHunt,
  endDiagnosis,
  saveDiagnosisRecording
});
