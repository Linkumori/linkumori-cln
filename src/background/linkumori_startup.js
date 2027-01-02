/*
 * Linkumori — src/background/linkumori_startup.js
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
 * Bringing the add-on up when the event page starts, and keeping the
 * running parts in step with settings changed elsewhere (a page, another
 * window, an import). Published as globalThis.LinkumoriStartup.
 */
(function (root) {
  'use strict';
  const CONSENT_KEYS = ['popupConsentAccepted', 'popupConsentPolicyVersionAccepted', 'popupConsentAdultAccepted'];
  const SWITCHED_OFF_KEYS = ['linkumori_disabled_rule_ids', 'linkumori_rule_id_pins'];
  const BADGE_KEYS = ['badgeEnabled', 'badgeColor'];
  let running = null;
  let started = false;

  async function loadPublicSuffixList() {
    const list = root.linkumoriPsl;
    if (typeof list?.init !== 'function') return false;
    try {
      await list.init({ dataPath: 'third-party/public_suffix_list.dat', runtimeAPI: root.browser.runtime });
      root.LinkumoriPatternIndex?.reset?.();
      return true;
    } catch (error) {
      console.warn('Linkumori: public suffix list unavailable', error);
      return false;
    }
  }

  function applyConsent() {
    if (root.mayStartCleaning()) return root.beginCleaning();
    root.stopCleaning();
    return false;
  }

  // Rules that could not be loaded or saved must not keep cleaning off: it
  // then works with the rules in memory.
  async function loadRules() {
    try {
      await root.readShippedRules();
    } catch (error) {
      console.error('Linkumori: loading the rules failed', error);
    }
  }

  // Restarts only the engine: loads the rules again, empties the caches and
  // attaches the request listener anew. The old rules clean until the new ones
  // are ready, and the extension's pages stay open.
  async function restartEngine() {
    await loadPublicSuffixList();
    await loadRules();
    root.stopCleaning();
    return applyConsent();
  }

  function run() {
    running ||= (async () => {
      // First, so that it can try again if something below fails.
      root.watchdogStart?.();
      await Promise.all([root.LinkumoriSettings.ready(), loadPublicSuffixList()]);
      root.askForConsentAgain();
      // Remote rules can take a while to download. Until then, clean with the
      // rules saved last time.
      if (
        root.liveSettings.remoteRulesEnabled &&
        Object.keys(root.liveSettings.LinkumoriRulesData?.providers || {}).length
      )
        await applyConsent();
      await loadRules();
      await applyConsent();
      await root.registerPageScripts?.();
      root.LinkumoriToolbar?.refreshIcon();
      root.syncLinkMenu?.();
      root.syncHistoryCleaner?.();
      started = true;
      return root.liveSettings;
    })().catch(error => {
      console.error('Linkumori startup failed', error);
      running = null;
      throw error;
    });
    return running;
  }

  // run() has logged a failure already, and the watchdog tries again.
  const start = () => void run().catch(() => {});

  function followSettingChanges(changes, areaName) {
    if (areaName !== 'local') return;
    // A change can wake the event page. Until the settings are read, the live
    // ones are only defaults, and by those a valid consent looks refused.
    if (!root.LinkumoriSettings.isLoaded()) {
      root.LinkumoriSettings.ready().then(
        () => followSettingChanges(changes, areaName),
        () => {}
      );
      return;
    }
    const keys = Object.keys(changes);
    const state = root.LinkumoriStorageState;
    // Changes made by the background itself are in the live settings already.
    const fromOutside = keys.filter(key => !root.LinkumoriSettings.isOwnWrite(key, changes[key].newValue));
    for (const key of fromOutside)
      if (Object.prototype.hasOwnProperty.call(state.defaults, key))
        root.liveSettings[key] = state.normalize(key, changes[key].newValue);
    const changed = key => keys.includes(key);

    if (CONSENT_KEYS.some(changed)) applyConsent();
    if (changed('cleaningEnabled') || changed('linkumori-theme') || changed('linkumori-custom-themes'))
      root.LinkumoriToolbar?.refreshIcon();
    if (changed('copyLinkMenuEnabled')) root.syncLinkMenu?.();
    if (changed('historyCleaningEnabled')) root.syncHistoryCleaner?.();
    if (BADGE_KEYS.some(changed)) root.LinkumoriToolbar?.redrawBadge();
    if (SWITCHED_OFF_KEYS.some(changed) || fromOutside.includes('LinkumoriRulesData')) root.updateProviderData?.();
  }

  root.browser?.storage?.onChanged?.addListener(followSettingChanges);
  root.browser?.runtime?.onInstalled?.addListener(details => {
    if (details.reason !== 'install') return;
    const welcome = root.browser.runtime.getURL('ui/html/settings.html?source=first_install#legal');
    Promise.resolve(root.browser.tabs.create({ url: welcome })).catch(() => {});
  });
  root.browser?.runtime?.onStartup?.addListener(start);
  root.browser?.runtime?.onSuspend?.addListener(() => root.LinkumoriSettings.flush());

  root.LinkumoriStartup = Object.freeze({ run, restartEngine, isStarted: () => started });
  start();
})(typeof globalThis !== 'undefined' ? globalThis : this);
