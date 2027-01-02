/*
 * Linkumori — src/pages/linkumori_regression_page.js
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
 * Regression page (ui/html/regression-tests.html): runs a regression suite handed over
 * from the settings page against the add-on and shows the results.
 */
(async () => {
  'use strict';

  const $ = id => document.getElementById(id);
  const statusLine = $('status');
  const tally = $('summary');
  const list = $('results');
  const againButton = $('run');
  const saveButton = $('export');
  const quick = new URLSearchParams(window.location.search).get('ci') === '1';
  const text = globalThis.LinkumoriPageUtils.translate;
  const background = (operation, ...args) => globalThis.LinkumoriBackground.call(operation, ...args);
  const store = (key, value) => background('writeSetting', key, value);
  const load = key => background('fetchSetting', key);
  const pause = ms => new Promise(done => setTimeout(done, ms));
  const asJson = value => JSON.stringify(value === undefined ? null : value);

  // Per-case storage the suite may set; the person's own values come back afterwards.
  const CASE_KEYS = ['userWhitelist', 'historyApiWhitelist'];
  // Settings the run switches off, saved first and put back at the end.
  const SWITCHED_OFF = ['builtInRulesEnabled', 'remoteRulesEnabled', 'allowReferralMarketing'];

  let suite = null;
  let report = null;
  let rulesNow = null;
  let caseStorageNow = {};

  async function setCaseStorage(testCase, ownValues) {
    const wanted = testCase.storage && typeof testCase.storage === 'object' ? testCase.storage : {};
    for (const key of CASE_KEYS) {
      const value = Object.prototype.hasOwnProperty.call(wanted, key) ? wanted[key] : ownValues[key];
      const encoded = asJson(value);
      if (caseStorageNow[key] === encoded) continue;
      await store(key, value);
      caseStorageNow[key] = encoded;
    }
  }

  async function setCaseRules(testCase) {
    const rules = {
      activationState: testCase.activationState || suite.activationState || undefined,
      providers: testCase.providers || suite.providers || {}
    };
    const encoded = JSON.stringify(rules);
    if (encoded === rulesNow) return undefined;
    const outcome = await background('useSelfTestRules', rules);
    rulesNow = encoded;
    await pause(quick ? 20 : 75);
    return outcome;
  }

  function landedOnBlockPage(url) {
    if (typeof url !== 'string') return false;
    try {
      const { pathname, searchParams } = new URL(url);
      return pathname.endsWith('/ui/html/site-blocked.html') && (searchParams.has('url') || searchParams.has('source'));
    } catch (_) {
      return false;
    }
  }

  async function tabUrl(tabId) {
    try {
      return (await browser.tabs.get(tabId)).url || null;
    } catch (_) {
      return null;
    }
  }

  // Resolves once the tab has loaded (or reached the block page), or after 10 seconds.
  function tabSettled(tabId, wantBlocked = false) {
    return new Promise(resolve => {
      let done = false;
      const end = async state => {
        if (done) return;
        done = true;
        clearTimeout(limit);
        browser.tabs.onUpdated.removeListener(watch);
        resolve({ status: state, url: await tabUrl(tabId) });
      };
      const limit = setTimeout(() => end('timeout'), 10000);
      const settle = async state => {
        const url = await tabUrl(tabId);
        if (!url || url === 'about:blank' || (wantBlocked && !landedOnBlockPage(url))) return;
        setTimeout(() => end(state), wantBlocked ? 150 : 0);
      };
      const watch = (id, change) => {
        if (id !== tabId) return;
        if ((change.url && wantBlocked && landedOnBlockPage(change.url)) || change.status === 'complete') {
          settle('complete');
        }
      };
      browser.tabs.onUpdated.addListener(watch);
    });
  }

  async function openInBackgroundTab(url, wantBlocked = false) {
    let tab = null;
    try {
      tab = await browser.tabs.create({ active: false, url: 'about:blank' });
      const settled = tabSettled(tab.id, wantBlocked);
      await browser.tabs.update(tab.id, { url });
      return await settled;
    } catch (_) {
      return { status: 'failed', url: null };
    } finally {
      if (tab?.id) {
        try {
          await browser.tabs.remove(tab.id);
        } catch (_) {}
      }
    }
  }

  const countOf = (results, kind) => results.filter(result => result.classification === kind).length;

  function showTally(results, total) {
    const values = [results.length, total, countOf(results, 'pass'), countOf(results, 'fail')];
    tally.textContent = text('regression_summary', values.concat(countOf(results, 'skipped_preference')));
  }

  function preferenceGaps(testCase, settings) {
    const requirements = testCase.preferences && typeof testCase.preferences === 'object' ? testCase.preferences : {};
    const mismatches = [];
    for (const [key, expected] of Object.entries(requirements)) {
      if (settings[key] !== expected) mismatches.push({ key, expected, actual: settings[key] });
    }
    return { requirements, mismatches };
  }

  const verdictOf = result =>
    result.classification === 'skipped_preference' ? 'SKIP' : result.passed ? 'PASS' : 'FAIL';

  function detailBlock(content) {
    const block = document.createElement('div');
    block.className = 'selfcheck-urls';
    block.textContent = content;
    return block;
  }

  function showResult(result) {
    const card = document.createElement('article');
    card.className = 'selfcheck-result ' + (result.classification === 'fail' ? 'fail' : 'pass');
    const badge = document.createElement('strong');
    badge.textContent = verdictOf(result);
    card.append(badge, ` — ${result.loadStatus} — ${result.dialect} — ${result.id}`);
    if (result.classification === 'skipped_preference') {
      const lines = result.preferenceMismatches.map(gap =>
        text('regression_preference_mismatch', [gap.key, gap.expected, gap.actual])
      );
      card.append(detailBlock(lines.join('\n')));
    } else if (result.classification === 'fail') {
      const wanted = result.expectedBlocked ? 'blocked page' : result.expectedOutput;
      const got = result.expectedBlocked ? result.actualNavigation || result.actualOutput : result.actualOutput;
      card.append(
        detailBlock(`${text('regression_expected_label')}: ${wanted}\n${text('regression_actual_label')}:   ${got}`)
      );
    }
    list.append(card);
  }

  async function saveReport() {
    if (!report) return;
    const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
    const file = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    await browser.downloads.download({
      url: URL.createObjectURL(file),
      filename: `Linkumori-Regression-${stamp}.json`,
      saveAs: true
    });
  }

  function reportFor(startedAt, finishedAt, settings, results) {
    return {
      startedAt,
      finishedAt,
      extensionSettings: settings,
      total: suite.cases.length,
      executed: results.length,
      passed: countOf(results, 'pass'),
      failed: countOf(results, 'fail'),
      skippedByPreference: countOf(results, 'skipped_preference'),
      results
    };
  }

  async function checkCase(testCase, settings, ownValues) {
    await setCaseRules(testCase);
    await setCaseStorage(testCase, ownValues);
    const wantBlocked = testCase.expectedBlocked === true;
    const visit =
      quick && !wantBlocked ? { status: 'skipped', url: null } : await openInBackgroundTab(testCase.input, wantBlocked);
    const trace = testCase.dialect === 'providerWebRequest';
    const answer =
      (await (
        trace
          ? background('traceRequestForTest', { ...(testCase.request || {}), url: testCase.input })
          : background('tryRulesOnUrl', testCase.input, '', testCase.request || {})
      ).catch(() => null)) || {};
    const actualOutput = answer.output || answer.after || testCase.input;
    const gaps = preferenceGaps(testCase, settings);
    const behaviorPassed = wantBlocked ? landedOnBlockPage(visit.url) : actualOutput === testCase.expectedOutput;
    const classification = gaps.mismatches.length ? 'skipped_preference' : behaviorPassed ? 'pass' : 'fail';
    return {
      id: testCase.id,
      dialect: testCase.dialect,
      loadStatus: visit.status,
      expectedOutput: testCase.expectedOutput,
      actualOutput,
      expectedBlocked: wantBlocked,
      actualNavigation: visit.url,
      passed: classification !== 'fail',
      behaviorPassed,
      classification,
      preferenceRequirements: gaps.requirements,
      preferenceMismatches: gaps.mismatches
    };
  }

  // Saves what the run changes, so it can be put back whatever happens.
  async function remember(saved) {
    for (const key of SWITCHED_OFF) saved[key] = await load(key);
    saved.linkumoriRulesData = await load('LinkumoriRulesData');
    saved.disabledProviderRuleIds = await load('linkumori_disabled_rule_ids');
    saved.providerRuleIdPins = await load('linkumori_rule_id_pins');
    saved.caseStorage = {};
    for (const key of CASE_KEYS) saved.caseStorage[key] = await load(key);
  }

  function putBack(saved) {
    const writes = [];
    for (const key of SWITCHED_OFF) if (key in saved) writes.push(store(key, saved[key]));
    if ('providerRuleIdPins' in saved) writes.push(store('linkumori_rule_id_pins', saved.providerRuleIdPins || []));
    if ('linkumoriRulesData' in saved) writes.push(background('useSelfTestRules', saved.linkumoriRulesData));
    if ('disabledProviderRuleIds' in saved) {
      writes.push(store('linkumori_disabled_rule_ids', saved.disabledProviderRuleIds || []));
    }
    if (saved.caseStorage) for (const key of CASE_KEYS) writes.push(store(key, saved.caseStorage[key]));
    return Promise.allSettled(writes);
  }

  async function runSuite() {
    if (!suite) return;
    const total = suite.cases.length;
    const startedAt = new Date().toISOString();
    rulesNow = null;
    report = null;
    againButton.disabled = true;
    saveButton.disabled = true;
    list.innerHTML = '';
    showTally([], total);

    let settings = {};
    const saved = {};
    const results = [];
    try {
      settings = { ...((await background('settingsBackup')) || {}) };
      delete settings.LinkumoriRulesData;
      await remember(saved);
      caseStorageNow = {};
      for (const key of CASE_KEYS) caseStorageNow[key] = asJson(saved.caseStorage[key]);
      await background('beginCleaning');
      for (const key of SWITCHED_OFF) await store(key, false);

      for (const [index, testCase] of suite.cases.entries()) {
        const position = `${index + 1} / ${total}: ${testCase.id}`;
        statusLine.textContent = `${text('regression_running')} ${position}`;
        const result = await checkCase(testCase, settings, saved.caseStorage);
        results.push(result);
        report = reportFor(startedAt, null, settings, results.slice());
        saveButton.disabled = false;
        showResult(result);
        showTally(results, total);
        statusLine.textContent = `${verdictOf(result)} ${position}`;
        if (!quick) await pause(25);
      }
      report = reportFor(startedAt, new Date().toISOString(), settings, results);
      window.linkumoriSelfTestReport = report;
      saveButton.disabled = false;
      statusLine.textContent = text('regression_finished');
    } catch (error) {
      statusLine.textContent = `${text('regression_run_failed')}: ${error?.message ? error.message : String(error)}`;
    } finally {
      await putBack(saved);
      againButton.disabled = false;
    }
  }

  suite = (await background('queuedSelfTest')) || null;
  if (!suite || !Array.isArray(suite.cases)) {
    statusLine.textContent = text('regression_no_suite');
    againButton.disabled = true;
    return;
  }
  againButton.addEventListener('click', runSuite);
  saveButton.addEventListener('click', saveReport);
  runSuite();
})();
