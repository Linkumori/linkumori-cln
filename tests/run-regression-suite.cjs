#!/usr/bin/env node
/*
 * Linkumori — tests/run-regression-suite.cjs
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
 * Runs tests/regression-suite.json against the add-on in Node.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT, loadAddon } = require('./helpers/addon.cjs');

// Storage a case may override; everything else keeps the add-on's value.
const PER_CASE_KEYS = ['userWhitelist', 'historyApiWhitelist'];
// Settings kept off so only the suite's own rules run.
const ALWAYS_OFF = ['builtInRulesEnabled', 'remoteRulesEnabled', 'allowReferralMarketing'];

function readOptions(words) {
  const options = { suite: path.join(ROOT, 'tests', 'regression-suite.json'), filter: null, verbose: false };
  for (let at = 0; at < words.length; at++) {
    const word = words[at];
    if (word === '--verbose' || word === '-v') options.verbose = true;
    else if (word === '--suite') options.suite = path.resolve(words[++at]);
    else if (word === '--help' || word === '-h') options.help = true;
    else options.filter = word;
  }
  return options;
}

// Storage that records consent to the current policy, so the add-on runs.
function acceptedConsent() {
  const sandbox = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', 'shared', 'linkumori_consent_config.js'), 'utf8'), sandbox);
  return {
    popupConsentAccepted: true,
    popupConsentPolicyVersionAccepted: sandbox.Linkumoriversion,
    popupConsentAdultAccepted: true
  };
}

function printHelp() {
  const header = fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 18);
  console.log(header.map(line => line.replace(/^\/\/ ?/, '')).join('\n'));
}

const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

function wasBlocked(output) {
  return (
    output.cancel === true ||
    output.blocked === true ||
    output.action === 'cancel' ||
    Boolean(output.result && output.result.cancel === true)
  );
}

function failureText(testCase, actual, error) {
  let detail;
  if (error) detail = `  error:    ${(error && error.stack) || error}`;
  else if (testCase.expectedBlocked === true) detail = `  expected: blocked\n  actual:   ${actual}`;
  else detail = `  input:    ${testCase.input}\n  expected: ${testCase.expectedOutput}\n  actual:   ${actual}`;
  return `FAIL ${testCase.dialect} — ${testCase.id}\n${detail}`;
}

async function main() {
  const options = readOptions(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return 0;
  }
  const suite = JSON.parse(fs.readFileSync(options.suite, 'utf8'));
  const cases = suite.cases.filter(testCase => !options.filter || String(testCase.id).includes(options.filter));

  const addon = await loadAddon({ storage: acceptedConsent() });
  // Calls a global of the add-on with JSON-copied arguments.
  const invoke = (name, ...values) =>
    vm.runInContext(`(json) => ${name}(...JSON.parse(json))`, addon)(JSON.stringify(values));
  const setSetting = (key, value) => invoke('LinkumoriSettings.set', key, value);

  for (const key of ALWAYS_OFF) setSetting(key, false);
  const ownStorage = {};
  for (const key of PER_CASE_KEYS) ownStorage[key] = invoke('LinkumoriSettings.get', key);
  const settings = { ...invoke('LinkumoriSettings.exportAll') };
  delete settings.LinkumoriRulesData;

  const tally = { pass: 0, fail: 0, skip: 0 };
  const failures = [];
  let rulesLoaded = null;

  for (const testCase of cases) {
    const rules = JSON.stringify({
      activationState: testCase.activationState || suite.activationState || undefined,
      providers: testCase.providers || suite.providers || {}
    });
    if (rules !== rulesLoaded) {
      invoke('useSelfTestRules', JSON.parse(rules));
      rulesLoaded = rules;
    }
    const wanted = testCase.storage && typeof testCase.storage === 'object' ? testCase.storage : {};
    for (const key of PER_CASE_KEYS) setSetting(key, own(wanted, key) ? wanted[key] : ownStorage[key]);

    // Settings the case needs are switched for this case only; unknown ones skip it.
    const switched = [];
    const unknown = [];
    for (const [key, value] of Object.entries(testCase.preferences || {})) {
      if (ALWAYS_OFF.includes(key) || settings[key] === value) continue;
      if (!(key in settings)) {
        unknown.push(`${key}: unknown setting`);
        continue;
      }
      setSetting(key, value);
      switched.push(key);
    }

    let output = {};
    let error = null;
    try {
      const pending =
        testCase.dialect === 'providerWebRequest'
          ? invoke('traceRequestForTest', { ...(testCase.request || {}), url: testCase.input })
          : invoke('tryRulesOnUrl', testCase.input, '', testCase.request || {});
      output = (await pending) || {};
    } catch (caught) {
      error = caught;
    }
    const actual = output.output || output.after || testCase.input;
    const ok = !error && (testCase.expectedBlocked === true ? wasBlocked(output) : actual === testCase.expectedOutput);
    for (const key of switched) setSetting(key, settings[key]);

    const verdict = unknown.length ? 'SKIP' : ok ? 'PASS' : 'FAIL';
    tally[verdict.toLowerCase()]++;
    if (verdict === 'FAIL') failures.push(failureText(testCase, actual, error));
    else if (options.verbose || verdict === 'SKIP') {
      const notes = unknown.length ? `\n  ${unknown.join('\n  ')}` : '';
      console.log(`${verdict} ${testCase.dialect} — ${testCase.id}${notes}`);
    }
  }

  failures.forEach(text => console.log(text));
  console.log(`\n${cases.length} cases: ${tally.pass} passed, ${tally.fail} failed, ${tally.skip} skipped`);
  return tally.fail > 0 ? 1 : 0;
}

main().then(
  code => process.exit(code),
  error => {
    console.error((error && error.stack) || error);
    process.exit(2);
  }
);
