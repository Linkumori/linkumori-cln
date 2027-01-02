/*
 * Linkumori — src/pages/theme_favicon.js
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
 * Keeps page favicon aligned with the active Linkumori theme.
 */
(() => {
  const FALLBACK = 'dark';
  const SAVED_THEME = 'linkumori-theme';
  const LOGO_FOR = Object.freeze({
    light: '/ui/img/linkumori_logo_light.svg',
    dark: '/ui/img/linkumori_logo_dark.svg'
  });
  const page = document.documentElement;

  // data-theme holds the theme in use, "light" or "dark" (set by theme_bootstrap.js).
  function shownTheme() {
    const marked = page.getAttribute('data-theme');
    if (marked === 'light' || marked === 'dark') return marked;
    try {
      return globalThis.LinkumoriAppearance.resolveTheme(localStorage.getItem(SAVED_THEME));
    } catch (_) {
      return FALLBACK;
    }
  }

  function faviconLink() {
    const existing = document.querySelector('link[rel="icon"]');
    if (existing) return existing;
    const link = document.createElement('link');
    for (const [name, value] of [
      ['rel', 'icon'],
      ['sizes', 'any'],
      ['type', 'image/svg+xml']
    ])
      link.setAttribute(name, value);
    document.head.appendChild(link);
    return link;
  }

  function syncFavicon() {
    const wanted = LOGO_FOR[shownTheme()] || LOGO_FOR[FALLBACK];
    const link = faviconLink();
    if (link.getAttribute('href') !== wanted) link.setAttribute('href', wanted);
  }

  syncFavicon();
  new MutationObserver(changes => {
    if (changes.some(change => change.type === 'attributes' && change.attributeName === 'data-theme')) syncFavicon();
  }).observe(page, { attributes: true });
  try {
    const onChanged = typeof browser === 'undefined' ? null : browser.storage?.onChanged;
    onChanged?.addListener((changed, areaName) => {
      if (areaName === 'local' && changed[SAVED_THEME]) syncFavicon();
    });
  } catch (_) {}
})();
