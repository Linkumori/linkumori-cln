/*
 * Linkumori — ui/html/rules-guide.js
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
 * Rules guide page (ui/html/rules-guide.html): translation, theme, contents
 * search and the run-order calculator.
 */
(() => {
  'use strict';

  const appearance = globalThis.LinkumoriAppearance;
  const localStore = typeof browser !== 'undefined' ? browser.storage?.local || null : null;
  const byId = id => document.getElementById(id);

  // The contents list takes its text from the headings it points to.
  function nameContents() {
    for (const link of document.querySelectorAll('#guide-toc a[href^="#"]'))
      link.replaceChildren(...(byId(targetOf(link))?.cloneNode(true).childNodes || []));
  }

  function followStoredTheme() {
    const themeKey = appearance.THEME_SETTING;
    const show = theme => appearance.adoptTheme(theme);
    show(appearance.themeAtStart());
    if (localStore) {
      localStore
        .get([themeKey])
        .then(saved => saved[themeKey] && show(saved[themeKey]))
        .catch(() => {});
      browser.storage.onChanged.addListener((changes, area) => {
        const next = area === 'local' ? changes[themeKey]?.newValue : null;
        if (next) show(next);
      });
    }
    requestAnimationFrame(() => document.documentElement.classList.remove('look-preload'));
    byId('theme-toggle')?.addEventListener('click', () => appearance.toggleTheme().catch(() => {}));
  }

  function targetOf(link) {
    const fragment = link.hash.slice(1);
    try {
      return decodeURIComponent(fragment);
    } catch (_) {
      return fragment;
    }
  }

  // A section's text: its heading plus everything up to the next h2 or h3.
  function sectionText(link) {
    const heading = byId(targetOf(link));
    if (!heading) return link.textContent;
    let text = heading.textContent;
    for (let node = heading.nextElementSibling; node && node.tagName !== 'H2' && node.tagName !== 'H3'; ) {
      text += ' ' + node.textContent;
      node = node.nextElementSibling;
    }
    return text;
  }

  const sectionHas = (link, words) => sectionText(link).toLocaleLowerCase().includes(words);
  const ownLink = item => item.querySelector(':scope > a');

  function narrowContents() {
    const field = byId('toc-search');
    const contents = byId('guide-toc');
    if (!field || !contents) return;
    const words = field.value.trim().toLocaleLowerCase();
    let shown = 0;
    for (const entry of contents.querySelectorAll(':scope > ul > li')) {
      const parent = ownLink(entry);
      const parentHit = Boolean(parent) && sectionHas(parent, words);
      let anyChild = false;
      for (const child of entry.querySelectorAll(':scope > ul > li')) {
        const link = ownLink(child);
        const hit = parentHit || (link && sectionHas(link, words));
        child.hidden = !hit;
        anyChild ||= hit;
      }
      entry.hidden = !(parentHit || anyChild);
      if (!entry.hidden) shown += 1;
    }
    const nothing = byId('toc-empty');
    if (nothing) nothing.hidden = shown > 0;
  }

  function watchContents() {
    const field = byId('toc-search');
    field?.addEventListener('input', narrowContents);
    field?.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !field.value) return;
      field.value = '';
      narrowContents();
    });

    const linkFor = new Map();
    for (const link of document.querySelectorAll('#guide-toc a[href^="#"]')) linkFor.set(targetOf(link), link);
    const headings = [...document.querySelectorAll('.content h2[id], .content h3[id]')].filter(h => linkFor.has(h.id));
    if (headings.length === 0 || typeof IntersectionObserver !== 'function') return;

    let marked = null;
    const mark = id => {
      const link = linkFor.get(id);
      if (!link || link === marked) return;
      marked?.classList.remove('active');
      marked?.removeAttribute('aria-current');
      link.classList.add('active');
      link.setAttribute('aria-current', 'location');
      marked = link;
      const contents = byId('guide-toc');
      if (!contents) return;
      const box = link.getBoundingClientRect();
      const frame = contents.getBoundingClientRect();
      if (box.top < frame.top || box.bottom > frame.bottom) {
        contents.scrollTop += box.top - frame.top - frame.height / 2;
      }
    };

    // The current section is the last heading above a line a quarter down the window.
    const follow = () => {
      const line = window.innerHeight * 0.25;
      let current = headings[0];
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top > line) break;
        current = heading;
      }
      mark(current.id);
    };
    const watcher = new IntersectionObserver(follow, { rootMargin: '0px 0px -75% 0px' });
    headings.forEach(heading => watcher.observe(heading));
    follow();
  }

  document.addEventListener('DOMContentLoaded', () => {
    followStoredTheme();
    nameContents();
    narrowContents();
    watchContents();
    const calculator = byId('guide-run-order-calculator');
    if (calculator && globalThis.LinkumoriRunOrderCalculator && globalThis.LinkumoriBackground)
      globalThis.LinkumoriRunOrderCalculator.mount(calculator, { call: globalThis.LinkumoriBackground.call });
  });
})();
