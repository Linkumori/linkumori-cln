/*
 * Linkumori — src/background/linkumori_runtime.js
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
 * Small background helpers: translated text, restarting the add-on,
 * hashing, and keeping the event page awake while it works. Published as
 * globalThis.LinkumoriRuntime.
 *
 * Also the watchdog: once a minute, finish a startup that failed and check
 * that cleaning still works on a known tracking URL. When it does not, the
 * engine alone is restarted; only if that does not help is the whole add-on
 * reloaded, at most twice in a row. Started by globalThis.watchdogStart().
 */
(function (root) {
  'use strict';
  function message(key, ...substitutions) {
    const found = value => (typeof value === 'string' && value && value !== key ? value : null);
    try {
      return found(root.browser.i18n.getMessage(key, substitutions)) || key;
    } catch (_) {
      return key;
    }
  }

  function restart() {
    return root.browser.runtime.reload();
  }

  async function sha256Hex(text) {
    const bytes = new TextEncoder().encode(String(text));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    let hex = '';
    for (const byte of digest) hex += byte.toString(16).padStart(2, '0');
    return hex;
  }

  const AWAKE_INTERVAL_MS = 20 * 1000;
  let awakeTimer = null;
  function stayAwake() {
    const ping = root.browser?.runtime?.getPlatformInfo;
    if (awakeTimer || !ping) return;
    awakeTimer = setInterval(() => ping().catch(() => {}), AWAKE_INTERVAL_MS);
  }

  root.LinkumoriRuntime = Object.freeze({ message, restart, sha256Hex });
  stayAwake();

  const ALARM = 'watchdog';
  const DIRTY = 'https://linkumori.com?utm_source=addon';
  const CLEAN = new URL('https://linkumori.com').href;
  let started = false;
  function cleaningWorks() {
    if (!root.cleaningIsOn?.()) return false;
    try {
      const provider = new root.Provider('linkumori-watchdog', {
        domainPatterns: ['||linkumori.com^'],
        rules: [{ id: 'watchdog-probe', matchPattern: 'utm_source' }]
      });
      const result = root.LinkumoriProviderCleaner.cleanProviderURL(provider, DIRTY, {
        type: 'main_frame',
        method: 'GET'
      });
      return new URL(typeof result === 'string' ? result : result?.url || DIRTY).href === CLEAN;
    } catch (_) {
      return false;
    }
  }
  async function rememberFailures(count) {
    root.liveSettings.selfTestFailureCount = count;
    await root.LinkumoriSettings.save('selfTestFailureCount');
    await root.LinkumoriSettings.flush();
  }
  async function check() {
    if (!root.LinkumoriSettings?.isAvailable?.()) return;
    if (!root.LinkumoriStartup.isStarted()) {
      await root.LinkumoriStartup.run();
      return;
    }
    if (root.liveSettings.cleaningEnabled === false || root.pausedForNow?.() || !root.mayStartCleaning?.()) return;
    const failures = Number(root.liveSettings.selfTestFailureCount) || 0;
    if (!cleaningWorks()) await root.LinkumoriStartup.restartEngine();
    if (cleaningWorks()) {
      if (failures > 0) await rememberFailures(0);
      return;
    }
    // Reload only once the count is saved: it is what limits the reloads.
    await rememberFailures(failures + 1);
    if (failures + 1 < 3) root.LinkumoriRuntime.restart();
  }
  let checking = null;
  function checkOnce() {
    checking ||= check()
      .catch(error => console.error('Linkumori: watchdog check failed', error))
      .finally(() => {
        checking = null;
      });
  }
  function watchdogStart() {
    if (started) return;
    started = true;
    try {
      root.browser.alarms.create(ALARM, { periodInMinutes: 1 });
    } catch (_) {}
  }
  root.browser?.alarms?.onAlarm?.addListener(alarm => {
    if (alarm?.name === ALARM) checkOnce();
  });
  root.watchdogStart = watchdogStart;
})(typeof globalThis !== 'undefined' ? globalThis : this);
