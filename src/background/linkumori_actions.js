/*
 * Linkumori — src/background/linkumori_actions.js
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
 * The browser actions Linkumori adds to Firefox's own interface.
 *
 * Toolbar button: its icon (following the theme, grey while cleaning is
 * off) and, when the badge is on, how many changes Linkumori made in each
 * tab since its page last changed. Published as globalThis.LinkumoriToolbar.
 *
 *   refreshIcon()              redraw the icon from the current settings
 *   redrawBadge(tabId?)       redraw one tab's badge, or every tab's
 *   countTabCleaning(tabId)    one more change in a tab; returns its count
 *   forgetTab(tabId)           clear a tab's count
 *
 * Context menu: the optional *Copy clean link* item on links. Published as
 * globalThis.syncLinkMenu(), which adds or removes it to match the settings.
 */
(function (root) {
  'use strict';

  // The toolbar icon follows the theme set in Linkumori: the light or dark
  // theme icon (the same colours as the pages' header logo), or the grey
  // icon while cleaning is paused. "system" follows the browser's colour
  // scheme, and the icon changes when that does.
  const ICON_BY_THEME = {
    light: 'ui/img/linkumori_logo_light.svg',
    dark: 'ui/img/linkumori_logo_dark.svg'
  };
  const darkScheme = typeof root.matchMedia === 'function' ? root.matchMedia('(prefers-color-scheme: dark)') : null;
  // A custom theme uses the light or dark icon, whichever its page colour
  // is closer to (as theme_bootstrap.js decides).
  function customBase(id) {
    const themes = root.liveSettings?.['linkumori-custom-themes'];
    const theme = Array.isArray(themes) ? themes.find(item => item?.id === id) : null;
    const page = String(theme?.colors?.page || '');
    if (!/^#[0-9a-f]{6}$/i.test(page)) return null;
    const channel = i => {
      const v = parseInt(page.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    const lum = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
    return 1.05 / (lum + 0.05) > (lum + 0.05) / 0.05 ? 'dark' : 'light';
  }
  function activeTheme() {
    const theme = String(root.liveSettings?.['linkumori-theme'] || '').toLowerCase();
    if (theme === 'light' || theme === 'dark') return theme;
    if (theme.startsWith('custom:')) {
      const base = customBase(theme.slice(7));
      if (base) return base;
    }
    return darkScheme && !darkScheme.matches ? 'light' : 'dark';
  }
  // The toolbar popup follows this scheme rather than its own (see
  // theme_bootstrap.js), so it matches the extension's tabs.
  function saveSystemScheme() {
    if (!darkScheme) return;
    try {
      root.localStorage?.setItem('linkumori-system-scheme', darkScheme.matches ? 'dark' : 'light');
    } catch (_) {}
  }
  saveSystemScheme();
  darkScheme?.addEventListener?.('change', () => {
    saveSystemScheme();
    refreshIcon();
    redrawBadge();
  });
  const PAUSED_ICON = 'ui/img/icon128_paused.png';
  const DEFAULT_BADGE_COLOR = '#1f4e79';
  const button = () => root.browser?.action;
  const quietly = promise => Promise.resolve(promise).catch(() => {});
  const changesInTab = new Map();

  function refreshIcon() {
    if (!button()) return;
    const path = root.liveSettings?.cleaningEnabled === false ? PAUSED_ICON : ICON_BY_THEME[activeTheme()];
    quietly(button().setIcon({ path }));
  }

  const badgeShown = () => root.liveSettings?.badgeEnabled === true;
  const badgeColor = () => root.liveSettings?.badgeColor || DEFAULT_BADGE_COLOR;
  function drawTabBadge(tabId) {
    const count = changesInTab.get(tabId) || 0;
    const text = badgeShown() && count > 0 ? String(count) : '';
    quietly(button().setBadgeText({ tabId, text }));
    quietly(button().setBadgeBackgroundColor({ tabId, color: badgeColor() }));
  }
  function redrawBadge(tabId = null) {
    if (!button()) return;
    if (tabId != null) {
      drawTabBadge(Number(tabId));
      return;
    }
    quietly(button().setBadgeBackgroundColor({ color: badgeColor() }));
    if (badgeShown() && typeof button().setBadgeTextColor === 'function')
      quietly(button().setBadgeTextColor({ color: root.linkumoriBadgeTextColor(badgeColor(), darkScheme?.matches) }));
    for (const id of changesInTab.keys()) drawTabBadge(id);
  }

  function countTabCleaning(tabId) {
    const id = Number(tabId);
    if (!Number.isInteger(id) || id < 0) return 0;
    const count = (changesInTab.get(id) || 0) + 1;
    changesInTab.set(id, count);
    redrawBadge(id);
    return count;
  }
  function forgetTab(tabId) {
    const id = Number(tabId);
    if (!Number.isInteger(id)) return;
    changesInTab.delete(id);
    redrawBadge(id);
  }
  root.browser?.tabs?.onUpdated?.addListener((tabId, change) => {
    if (change?.url) forgetTab(tabId);
  });
  root.browser?.tabs?.onRemoved?.addListener(forgetTab);

  root.LinkumoriToolbar = Object.freeze({ refreshIcon, redrawBadge, countTabCleaning, forgetTab });

  const ID = 'copy-link-to-clipboard';
  const title = () => root.LinkumoriRuntime.message('clipboard_copy_link');
  async function syncLinkMenu() {
    try {
      await root.browser.contextMenus.removeAll();
    } catch (_) {}
    if (root.liveSettings?.copyLinkMenuEnabled === false) return;
    try {
      root.browser.contextMenus.create({ id: ID, title: title(), contexts: ['link'] });
    } catch (_) {}
  }
  async function copyCleanLink(info, tab) {
    if (info.menuItemId !== ID || !info.linkUrl || !Number.isInteger(tab?.id)) return;
    const result = await root.tidyLink(info.linkUrl, { type: 'main_frame', method: 'GET', tabId: tab.id });
    const url = typeof result === 'string' ? result : result?.url || info.linkUrl;
    try {
      const present = await root.browser.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => typeof globalThis.linkumoriCopyText === 'function'
      });
      if (!present?.[0]?.result) {
        await root.browser.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['/src/content/linkumori_page_copy.js']
        });
      }
      await root.browser.scripting.executeScript({
        target: { tabId: tab.id },
        args: [url],
        func: value => globalThis.linkumoriCopyText(value)
      });
    } catch (error) {
      console.error('Linkumori: failed to copy the clean link', error);
    }
  }
  root.browser.contextMenus.onClicked.addListener(copyCleanLink);
  root.syncLinkMenu = syncLinkMenu;
})(typeof globalThis !== 'undefined' ? globalThis : this);
