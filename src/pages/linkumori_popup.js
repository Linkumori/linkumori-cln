/*
 * Linkumori — src/pages/linkumori_popup.js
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
 * Linkumori toolbar interface: settings, pause, consent, counters and navigation.
 */
globalThis.userWhitelist = [];
globalThis.historyApiWhitelist = [];
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const state = Object.create(null);
  const switches = {
    'cleaning-enabled': 'cleaningEnabled',
    logging: 'loggingEnabled',
    tabcounter: 'badgeEnabled',
    statistics: 'statisticsEnabled'
  };
  let activeTab = null;
  let activeHost = '';
  let pauseRefreshTimer = 0;
  let firefoxSignatureHash;
  const msg = (operation, args = []) => globalThis.LinkumoriBackground.call(operation, ...args);
  const t = globalThis.LinkumoriPageUtils.translate;
  const { asciiDomain, readableDomain, tidyIpAddress, normalizeDomain } = globalThis.LinkumoriPageUtils;
  async function signedFileHash() {
    for (const path of ['META-INF/MOZILLA.SF', 'META-INF/mozilla.sf']) {
      try {
        const response = await fetch(browser.runtime.getURL(path), { cache: 'no-store' });
        if (!response.ok) continue;
        const text = await response.text();
        const match = text.match(/^SHA256-Digest-Manifest:\s*(.*(?:\r?\n[ \t].*)*)/im);
        if (match) return match[1].replace(/\r?\n[ \t]/g, '').trim();
      } catch (_) {}
    }
    return '';
  }
  async function renderFirefoxSignature() {
    const value = $('license-firefox-signature-value');
    if (!value) return;
    if (firefoxSignatureHash === undefined) firefoxSignatureHash = await signedFileHash();
    const title = t('popup_html_firefox_signature_title');
    value.textContent = firefoxSignatureHash || t('popup_html_firefox_signature_unavailable');
    if (firefoxSignatureHash) value.title = `${title} ${firefoxSignatureHash}`;
    else value.removeAttribute('title');
  }
  function popupLanguage() {
    return globalThis.LinkumoriPageUtils.uiLanguage();
  }
  function setPopupDirection() {
    globalThis.LinkumoriPageUtils.applyLanguageLayout();
    // The pause button is left out: it spans the popup and wraps, and its
    // label changes with each click, which must not change the layout.
    const applyLongTextClass = () => {
      const long = [
        ...document.querySelectorAll('.menu-entry,.toggle-label,.pause-title,.halt-state,.press-group button')
      ].some(
        node => (node.offsetParent !== null || node.getClientRects().length) && node.textContent.trim().length > 28
      );
      document.body?.classList.toggle('popup-long-text', long);
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(applyLongTextClass);
    else applyLongTextClass();
  }
  Object.assign(globalThis, {
    asciiDomain,
    readableDomain,
    tidyIpAddress,
    normalizeDomain,
    popupLanguage,
    setPopupDirection
  });
  function setStatus(text, error = false) {
    const node = $('popup-whitelist-status');
    if (node) {
      node.textContent = text;
      node.dataset.state = error ? 'error' : 'ok';
    }
  }
  function renderSwitch(id, value) {
    const node = $(id);
    if (!node) return;
    node.classList.toggle('active', value === true);
    node.setAttribute('role', 'switch');
    node.setAttribute('aria-checked', value === true ? 'true' : 'false');
    node.tabIndex = 0;
  }
  async function setValue(key, value) {
    state[key] = value;
    await msg('writeSetting', [key, value]);
    render();
  }
  function renderStats() {
    const total = Math.max(0, Number(state.checkedParameterCount) || 0);
    const cleaned = Math.max(0, Number(state.cleanedUrlCount) || 0);
    const percent = total ? Math.min(100, (cleaned * 100) / total) : 0;
    if ($('statistics-total-elements'))
      $('statistics-total-elements').textContent = globalThis.LinkumoriPageUtils.localizeDigits(total);
    if ($('statistics-value'))
      $('statistics-value').textContent = globalThis.LinkumoriPageUtils.localizeDigits(cleaned);
    if ($('statistics-value-global-percentage'))
      $('statistics-value-global-percentage').textContent = `${percent.toFixed(1).replace(/\.0$/, '')}%`;
    if ($('progress-blocked')) $('progress-blocked').style.width = `${percent}%`;
    if ($('statistic-section')) $('statistic-section').hidden = state.statisticsEnabled === false;
  }
  function renderVisibility() {
    if ($('log-section')) {
      const visible = state.loggingEnabled !== false;
      $('log-section').hidden = !visible;
      $('log-section').style.display = visible ? 'block' : 'none';
    }
    if ($('statistic-section')) {
      const visible = state.statisticsEnabled !== false;
      $('statistic-section').hidden = !visible;
      $('statistic-section').style.display = visible ? 'block' : 'none';
    }
    const tabcounter = $('tabcounter')?.closest('.toggle-row, .switchable-wrap, .config-row');
    if (tabcounter) tabcounter.hidden = false;
  }
  function render() {
    for (const [id, key] of Object.entries(switches)) renderSwitch(id, state[key] !== false);
    renderVisibility();
    renderStats();
    void renderPause();
    void renderDynamicWhitelist();
  }
  async function load() {
    Object.assign(
      state,
      await msg('fetchSettings', [
        [
          ...Object.values(switches),
          'checkedParameterCount',
          'cleanedUrlCount',
          'temporaryPauseUntil',
          'pauseUntilRestart'
        ]
      ])
    );
    activeTab = (await browser.tabs.query({ active: true, currentWindow: true }))[0] || null;
    try {
      activeHost = activeTab?.url ? new URL(activeTab.url).hostname.toLowerCase() : '';
    } catch (_) {
      activeHost = '';
    }
    render();
    applyConsentGate();
    applyLanguage();
  }
  function isListed(host, entries) {
    const ascii = normalizeDomain(host);
    return (
      !!ascii &&
      (Array.isArray(entries) ? entries : []).some(item => {
        const text = typeof item === 'string' ? item : item?.domain || item?.host || '';
        return normalizeDomain(String(text)) === ascii;
      })
    );
  }
  async function readWhitelistScopes(tabId, strict = false) {
    const read = (name, params = []) => (strict ? msg(name, params) : msg(name, params).catch(() => []));
    const [persistent, history, temporary] = await Promise.all([
      read('fetchSetting', ['userWhitelist']),
      read('historyRewriteSites'),
      read('pausedSitesInTab', [tabId])
    ]);
    return { persistent: persistent || [], history: history || [], temporary: temporary || [] };
  }
  function whitelistScope(host, lists) {
    return isListed(host, lists.temporary)
      ? 'tab'
      : isListed(host, lists.persistent)
        ? 'general'
        : isListed(host, lists.history)
          ? 'history'
          : 'none';
  }
  function displayDomain(host) {
    const ascii = normalizeDomain(host),
      unicode = readableDomain(ascii);
    return unicode && unicode !== ascii ? `${unicode} (${ascii})` : ascii;
  }
  const scopeClasses = {
    none: 'not-whitelisted',
    general: 'whitelisted',
    history: 'history-api-whitelisted',
    tab: 'tab-whitelisted'
  };
  async function renderDynamicWhitelist() {
    const button = $('singledynamicwhitelistunwhitelistbutton');
    if (!button) return;
    button.hidden = false;
    button.classList.remove('is-hidden', ...Object.values(scopeClasses));
    button.style.display = 'block';
    const usable = !!activeHost && Number.isInteger(activeTab?.id) && /^https?:/i.test(activeTab.url || '');
    if (!usable) {
      button.textContent = t('addcurrentdomain_to_whitelist');
      button.disabled = true;
      button.title = t('popup_dynamic_whitelist_unavailable_title');
      button.setAttribute('aria-label', t('popup_dynamic_whitelist_unavailable_aria'));
      button.removeAttribute('aria-pressed');
      delete button.dataset.scope;
      setPopupDirection();
      return;
    }
    const scope = whitelistScope(activeHost, await readWhitelistScopes(activeTab.id));
    const shown = displayDomain(activeHost);
    const messages = {
      none: 'popup_whitelist_add_general',
      general: 'popup_whitelist_cycle_general',
      history: 'popup_whitelist_cycle_history_api',
      tab: 'popup_whitelist_remove_tab'
    };
    const key = messages[scope];
    button.disabled = false;
    button.dataset.scope = scope;
    button.classList.add(scopeClasses[scope]);
    button.setAttribute('aria-pressed', String(scope !== 'none'));
    button.textContent = t(key, [shown]);
    button.title = button.textContent;
    button.setAttribute('aria-label', button.textContent);
    setPopupDirection();
  }
  async function whitelistStep(name, params) {
    try {
      await msg(name, params);
      return true;
    } catch (_) {
      return false;
    }
  }
  async function toggleCurrentWhitelist() {
    if (!activeHost || !Number.isInteger(activeTab?.id)) {
      window.alert(t('error_messages_get_current_domain'));
      return;
    }
    const button = $('singledynamicwhitelistunwhitelistbutton');
    if (button) button.disabled = true;
    const host = normalizeDomain(activeHost),
      tabId = activeTab.id;
    let success = false;
    try {
      const lists = await readWhitelistScopes(tabId, true);
      const scope = whitelistScope(host, lists);
      if (scope === 'none') success = await whitelistStep('allowSite', [host]);
      else if (scope === 'general') {
        if (await whitelistStep('disallowSite', [host])) {
          success = isListed(host, lists.history) || (await whitelistStep('allowHistoryRewrite', [host]));
          if (!success) await whitelistStep('allowSite', [host]);
        }
      } else if (scope === 'history') {
        if (await whitelistStep('disallowHistoryRewrite', [host])) {
          success = await whitelistStep('pauseSiteInTab', [host, tabId]);
          if (!success) await whitelistStep('allowHistoryRewrite', [host]);
        }
      } else success = await whitelistStep('unpauseSiteInTab', [host, tabId]);
    } catch (_) {
      success = false;
    }
    await renderDynamicWhitelist();
    if (!button) return;
    if (success) {
      button.classList.add('whitelist-feedback-success');
      setTimeout(() => button.classList.remove('whitelist-feedback-success'), 800);
    } else window.alert(`${t('whitelist_update_failed')}: ${displayDomain(host)}`);
  }
  async function openActivityLog() {
    const loggerUrl = browser.runtime.getURL('ui/html/activity-log.html');
    try {
      const tabs = await browser.tabs.query({});
      const open = tabs.find(tab => typeof tab.url === 'string' && tab.url.split(/[?#]/)[0] === loggerUrl);
      if (open) {
        await browser.tabs.update(open.id, { active: true });
        if (Number.isInteger(open.windowId)) await browser.windows?.update?.(open.windowId, { focused: true });
        return;
      }
    } catch (_) {}
    await browser.tabs.create({ url: loggerUrl });
  }
  function formatRemaining(ms) {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    if (seconds >= 3600)
      return `${Math.floor(seconds / 3600)}${t('popup_pause_unit_hour_short')} ${Math.ceil((seconds % 3600) / 60)}${t('popup_pause_unit_min_short')}`;
    if (seconds >= 60) return `${Math.ceil(seconds / 60)}${t('popup_pause_unit_min_short')}`;
    return t('popup_pause_less_than_minute');
  }
  async function renderPause() {
    clearTimeout(pauseRefreshTimer);
    const status = $('temporary-pause-status');
    const untilRestart = state.pauseUntilRestart === true;
    const until = Number(state.temporaryPauseUntil) || 0;
    const paused = untilRestart || until > Date.now();
    if (status)
      status.textContent = paused
        ? untilRestart
          ? t('popup_pause_status_until_restart')
          : t('popup_pause_status_timed', formatRemaining(until - Date.now()))
        : t('popup_pause_status_inactive');
    // One button steps through the pauses, like the whitelist button:
    // 15 minutes, then 1 hour, then until restart, then back to cleaning.
    const stage = pauseStage();
    const toggle = $('pause-toggle-btn');
    if (toggle) {
      const [key, titleKey] = PAUSE_STAGES[stage];
      toggle.dataset.stage = stage;
      toggle.className = `pause-stage-${stage}`;
      toggle.textContent = t(key);
      toggle.title = t(titleKey);
      toggle.setAttribute('aria-label', `${status?.textContent || ''}. ${toggle.textContent}`);
    }
    if (paused && !untilRestart)
      pauseRefreshTimer = setTimeout(
        () => {
          void renderPause();
        },
        Math.min(1000, Math.max(200, until - Date.now()))
      );
  }
  const PAUSE_STAGES = {
    none: ['popup_pause_cycle_none', 'popup_pause_15m_title'],
    short: ['popup_pause_cycle_short', 'popup_pause_1h_title'],
    long: ['popup_pause_cycle_long', 'popup_pause_until_restart_title'],
    restart: ['popup_pause_cycle_restart', 'popup_pause_resume_now_title']
  };
  // A timed pause with more than 15 minutes left is the 1 hour step.
  function pauseStage() {
    if (state.pauseUntilRestart === true) return 'restart';
    const left = (Number(state.temporaryPauseUntil) || 0) - Date.now();
    if (left <= 0) return 'none';
    return left > 15 * 60000 ? 'long' : 'short';
  }
  async function pause(minutes) {
    try {
      const result = minutes === null ? await msg('holdUntilRestart') : await msg('pauseForAWhile', [minutes]);
      state.temporaryPauseUntil = result?.until || 0;
      state.pauseUntilRestart = result?.mode === 'restart';
      await renderPause();
    } catch (error) {
      setStatus(error.message, true);
    }
  }
  async function resume() {
    try {
      await msg('resumeNow');
      state.temporaryPauseUntil = 0;
      state.pauseUntilRestart = false;
      await renderPause();
    } catch (error) {
      setStatus(error.message, true);
    }
  }
  function setView(target, moveFocus = false) {
    const main = $('main-content-panel'),
      license = $('license-content'),
      troubleshooting = $('troubleshooter-panel');
    if (main) main.style.display = target === 'main-content-panel' ? 'flex' : 'none';
    if (license) license.style.display = target === 'license-content' ? 'block' : 'none';
    if (troubleshooting) troubleshooting.style.display = target === 'troubleshooter-panel' ? 'flex' : 'none';
    if (main) main.hidden = target !== 'main-content-panel';
    if (license) license.hidden = target !== 'license-content';
    if (troubleshooting) troubleshooting.hidden = target !== 'troubleshooter-panel';
    const whitelist = $('whitelist-panel');
    if (whitelist && target !== 'whitelist-panel') whitelist.hidden = true;
    document
      .querySelectorAll('.menu-entry')
      .forEach(item => item.classList.toggle('active', item.dataset.target === target));
    if (moveFocus) $('main-content')?.focus({ preventScroll: true });
  }
  // The License tab and the consent page have a switch, like the settings page: one panel
  // shows at a time, and the arrow keys move between the choices.
  function setupLicenseTabs(list) {
    const tabs = [...list.querySelectorAll('.license-subtab')];
    const select = (index, focus) => {
      tabs.forEach((tab, i) => {
        const active = i === index;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
        const panel = $(tab.getAttribute('aria-controls'));
        if (panel) panel.hidden = !active;
      });
      if (focus) tabs[index].focus();
    };
    tabs.forEach((tab, index) => tab.addEventListener('click', () => select(index, false)));
    list.addEventListener('keydown', event => {
      const current = tabs.indexOf(document.activeElement);
      if (current < 0) return;
      const rtl = getComputedStyle(tabs[0]).direction === 'rtl';
      const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[event.key];
      let target = null;
      if (step) target = (current + step + tabs.length) % tabs.length;
      else if (event.key === 'Home') target = 0;
      else if (event.key === 'End') target = tabs.length - 1;
      if (target === null) return;
      event.preventDefault();
      select(target, true);
    });
  }
  function applyLanguage() {
    const firstParty = t('popup_html_first_party_badge');
    document.querySelectorAll('[data-first-party]').forEach(node => {
      node.querySelector('.first-party-badge')?.remove();
      const badge = document.createElement('span');
      badge.className = 'first-party-badge';
      badge.textContent = firstParty;
      node.append(' ', badge);
    });
    const version = $('version')?.textContent || browser.runtime.getManifest().version;
    if ($('license-version')) $('license-version').textContent = globalThis.LinkumoriPageUtils.localizeDigits(version);
    const manifestVersion = browser.runtime.getManifest().version;
    if ($('license-source-repo-link-direct') && /^[0-9.]+$/.test(manifestVersion || ''))
      $('license-source-repo-link-direct').href =
        `https://github.com/Linkumori/linkumori-cln/releases/tag/linkumori-v${manifestVersion}`;
    for (const [id, file] of [
      ['license-psl-download-link', 'third-party/public_suffix_list.dat'],
      ['license-mpl-download-link', 'third-party/MPL-2.0.txt']
    ]) {
      const link = $(id);
      if (!link || link.dataset.bound) continue;
      link.dataset.bound = 'true';
      link.href = browser.runtime.getURL(file);
      link.addEventListener('click', event => {
        if (!browser.downloads?.download) return;
        event.preventDefault();
        browser.downloads.download({ url: link.href, filename: file.split('/').pop(), saveAs: true }).catch(() => {});
      });
    }
    void renderFirefoxSignature();
    const name = browser.runtime.getManifest().name;
    if ($('license-name')) $('license-name').textContent = name;
    if ($('cleaning-tools-icon'))
      $('cleaning-tools-icon').href = browser.runtime.getURL('ui/html/settings.html#cleaner');
    if ($('name')) $('name').textContent = name;
  }
  let consentDocuments = null;
  // Read once, and only when there is something to accept.
  function showConsentDocuments() {
    consentDocuments ||= Promise.all(
      ['privacy', 'license'].map(kind =>
        globalThis.LinkumoriPageUtils.showLegalDocument($(`consent-${kind}`), kind).catch(() => {
          $(`consent-${kind}`).textContent = t('load_failed');
        })
      )
    );
  }
  async function applyConsentGate() {
    const gate = $('popup-consent-gate');
    if (!gate) return;
    const keys = globalThis.LinkumoriConsentState?.STORAGE_KEYS || {};
    const saved = await browser.storage.local.get([
      keys.policyVersion || 'popupConsentPolicyVersionAccepted',
      keys.adult || 'popupConsentAdultAccepted'
    ]);
    const current = globalThis.LinkumoriConsentState?.currentVersions?.() || {
      policyVersion: Number(globalThis.Linkumoriversion)
    };
    const accepted =
      globalThis.LinkumoriConsentState?.isCurrentAcceptance?.({
        policyVersion: current.policyVersion,
        acceptedPolicyVersion: saved[keys.policyVersion || 'popupConsentPolicyVersionAccepted'],
        adultAccepted: saved[keys.adult || 'popupConsentAdultAccepted'] === true
      }) || false;
    gate.hidden = accepted;
    gate.classList.toggle('hidden', accepted);
    gate.classList.remove('pending');
    document.body.classList.toggle('agree-locked', !accepted);
    if (!accepted) showConsentDocuments();
    const checkbox = $('popup-consent-checkbox'),
      button = $('popup-consent-accept');
    const allChecked = () => checkbox?.checked === true;
    if (button) button.disabled = !allChecked();
    if (button && button.dataset.linkumoriBound !== 'true') {
      button.dataset.linkumoriBound = 'true';
      button.addEventListener('click', async () => {
        if (!allChecked()) return;
        button.disabled = true;
        try {
          const policyVersion = current.policyVersion || 1;
          const signature =
            globalThis.LinkumoriConsentState?.createTextSignature?.({
              title: $('popup-consent-title')?.textContent,
              description: $('welcome-about')?.textContent,
              checkbox: $('popup-consent-checkbox-label')?.textContent
            }) || '';
          await browser.storage.local.set({
            popupConsentAccepted: true,
            popupConsentPolicyVersionAccepted: policyVersion,
            popupConsentAdultAccepted: true,
            popupConsentPolicySignatureAccepted: signature
          });
          gate.hidden = true;
          gate.classList.add('hidden');
          document.body.classList.remove('agree-locked');
        } catch (error) {
          button.disabled = false;
          $('popup-consent-error').textContent = error.message;
        }
      });
    }
    for (const id of ['popup-consent-legal-link', 'legal-link'])
      if ($(id)) $(id).href = browser.runtime.getURL('ui/html/settings.html?source=popup#legal');
    if ($('license-guide-link')) $('license-guide-link').href = browser.runtime.getURL('ui/html/rules-guide.html');
    if ($('license-mpl-link')) $('license-mpl-link').href = browser.runtime.getURL('third-party/MPL-2.0.txt');
    if ($('license-notice-link')) $('license-notice-link').href = browser.runtime.getURL('NOTICE.html');
  }
  function navigate(event) {
    const item = event.target.closest('.menu-entry');
    if (!item) return;
    const target = item.dataset.target;
    if (target === 'troubleshooter-panel') {
      $('troubleshooter-panel').hidden = false;
      $('troubleshooter-panel').style.display = 'flex';
      $('main-content-panel').hidden = true;
      $('main-content-panel').style.display = 'none';
      $('license-content').hidden = true;
      $('license-content').style.display = 'none';
      document.querySelectorAll('.menu-entry').forEach(node => node.classList.toggle('active', node === item));
    } else setView(target, true);
  }
  document.querySelectorAll('.switchable-switch').forEach(node => {
    node.addEventListener('click', async () => {
      const key = switches[node.id];
      if (!key) return;
      try {
        await setValue(key, state[key] === false);
      } catch (error) {
        setStatus(error.message, true);
      }
    });
    node.addEventListener('keydown', event => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        node.click();
      }
    });
  });
  document.querySelectorAll('.menu-entry').forEach(node => node.addEventListener('click', navigate));
  document.querySelectorAll('.license-subtabs').forEach(setupLicenseTabs);
  $('singledynamicwhitelistunwhitelistbutton')?.addEventListener('click', toggleCurrentWhitelist);
  $('pause-toggle-btn')?.addEventListener('click', () => {
    const stage = pauseStage();
    if (stage === 'none') void pause(15);
    else if (stage === 'short') void pause(60);
    else if (stage === 'long') void pause(null);
    else void resume();
  });
  $('reset-counter-btn')?.addEventListener('click', async () => {
    try {
      await Promise.all([
        msg('writeSetting', ['checkedParameterCount', 0]),
        msg('writeSetting', ['cleanedUrlCount', 0])
      ]);
      state.checkedParameterCount = state.cleanedUrlCount = 0;
      renderStats();
    } catch (error) {
      setStatus(error.message, true);
    }
  });
  $('logging-page')?.addEventListener('click', event => {
    event.preventDefault();
    void openActivityLog();
  });
  $('customrules')?.addEventListener('click', event => {
    event.preventDefault();
    browser.tabs.create({ url: browser.runtime.getURL('ui/html/settings.html#customrule') });
  });
  $('report-button')?.addEventListener('click', () => {
    const reportUrl = new URL(browser.runtime.getURL('ui/html/report-issue.html'));
    if (/^https?:/i.test(activeTab?.url || '')) reportUrl.searchParams.set('url', activeTab.url);
    browser.tabs.create({ url: reportUrl.toString() });
  });
  $('theme-toggle')?.addEventListener('click', async () => {
    try {
      await globalThis.LinkumoriAppearance?.toggleTheme?.();
    } catch (error) {
      setStatus(error.message, true);
    }
  });
  $('popup-consent-checkbox')?.addEventListener('change', () => {
    if ($('popup-consent-accept')) $('popup-consent-accept').disabled = !$('popup-consent-checkbox').checked;
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, change] of Object.entries(changes)) state[key] = change.newValue;
    render();
    if (changes.popupConsentPolicyVersionAccepted || changes.popupConsentAdultAccepted) void applyConsentGate();
    if (changes['linkumori-theme']) {
      globalThis.LinkumoriAppearance?.adoptTheme?.(changes['linkumori-theme'].newValue);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      void load();
    }
  });
  document.addEventListener('DOMContentLoaded', () => setView('main-content-panel'), { once: true });
  void load().catch(error => setStatus(error.message, true));
})();
