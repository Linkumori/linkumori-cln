/*
 * Linkumori — src/background/linkumori_message_router.js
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
 * The operations extension pages may ask the background for. A page sends
 * { linkumori: <operation>, args: [...] } (see linkumori_background_client.js)
 * and gets back { value } or { error }. Only operations listed here run.
 */
(function (root) {
  'use strict';

  const store = () => root.LinkumoriSettings;
  const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const isText = value => typeof value === 'string';

  // Background functions a page may call as-is, by their global name.
  const PASS_THROUGH = Object.freeze(
    `
    applySettings
    reloadOwnRules
    ownRulesSummary
    getProviderSnapshot
    builtInRulesData
    providerOrder
    rehearseProviderOrder
    sampleUrlForProvider
    tryRulesOnUrl
    mergeSummary
    remoteSourcesStatus
    fetchRemoteRulesNow
    grantRemoteCapabilities
    allowSite
    disallowSite
    allowHistoryRewrite
    disallowHistoryRewrite
    historyRewriteSites
    pauseSiteInTab
    unpauseSiteInTab
    pausedSitesInTab
    openBlockedSite
    pauseForAWhile
    holdUntilRestart
    resumeNow
    beginTabRecording
    endTabRecording
    tabRecording
    discardTabRecording
    ruleSwitchState
    setRuleSwitch
    diagnosisFor
    beginPauseTest
    reportPauseTest
    beginRuleHunt
    reportRuleHunt
    endDiagnosis
    resumeRuleHunt
    countHuntableRules
    countNewHuntRules
    saveDiagnosisRecording
    queuedSelfTest
    queueSelfTest
    useSelfTestRules
    traceRequestForTest
  `
      .trim()
      .split(/\s+/)
  );

  const handlers = Object.create(null);
  handlers.fetchSetting = key => {
    if (!isText(key)) throw new Error('Invalid setting key');
    return store().get(key);
  };
  handlers.fetchSettings = async keys => {
    if (!Array.isArray(keys) || !keys.every(isText)) throw new Error('Invalid setting keys');
    return Object.fromEntries(await Promise.all(keys.map(async key => [key, await store().get(key)])));
  };
  handlers.writeSetting = (key, value) => store().set(key, value);
  handlers.writeSettings = async values => {
    await store().setMany(values);
    return true;
  };
  handlers.settingsBackup = () => store().exportAll();
  handlers.tidyLink = (url, request) => root.tidyLink(url, request);
  handlers.beginCleaning = () => root.beginCleaning();
  handlers.redrawBadge = tabId => root.LinkumoriToolbar.redrawBadge(tabId);
  PASS_THROUGH.forEach(name => {
    handlers[name] = (...args) => root[name](...args);
  });

  // { linkumori: <operation>, args } → { value } or { error }.
  async function answer(request) {
    const name = request && typeof request === 'object' ? request.linkumori : undefined;
    if (!isText(name) || !owns(handlers, name)) return { error: 'Unsupported background operation' };
    try {
      await store().ready();
      const value = await handlers[name](...(Array.isArray(request.args) ? request.args : []));
      return { value };
    } catch (error) {
      return { error: error?.message || 'Background operation failed' };
    }
  }

  root.browser.runtime.onMessage.addListener(request =>
    request && typeof request === 'object' && isText(request.linkumori) ? answer(request) : undefined
  );
  root.LinkumoriRequests = Object.freeze({ answer, operations: () => Object.keys(handlers) });
})(typeof globalThis !== 'undefined' ? globalThis : this);
