/*
 * Linkumori — tools/website/site.js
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
 * Behaviour every page of the website shares: the light/dark switch, the
 * menu on narrow screens, links on headings, copy buttons on code, the
 * current section in the contents list, and sections fading in. Every page
 * works without it; it is loaded in <head> so the theme is set before the
 * page is drawn.
 */
(function () {
  'use strict';
  const root = document.documentElement;
  const THEME_KEY = 'linkumori-site-theme';

  function storedTheme() {
    try {
      return localStorage.getItem(THEME_KEY);
    } catch (_) {
      return null;
    }
  }
  function systemTheme() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
  }
  root.classList.add('js');
  applyTheme(storedTheme() || systemTheme());
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', event => {
      if (!storedTheme()) applyTheme(event.matches ? 'dark' : 'light');
    });
  }
  // Content never waits on an animation: everything shows after a moment, even in a background tab.
  setTimeout(() => root.classList.add('settled'), 1600);

  document.addEventListener('DOMContentLoaded', () => {
    const themeButton = document.querySelector('.theme-btn');
    const syncThemeButton = () => {
      const dark = root.getAttribute('data-theme') === 'dark';
      themeButton.setAttribute('aria-pressed', String(dark));
      themeButton.title = dark ? 'Switch to the light theme' : 'Switch to the dark theme';
    };
    if (themeButton) {
      syncThemeButton();
      themeButton.addEventListener('click', () => {
        const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        try {
          localStorage.setItem(THEME_KEY, next);
        } catch (_) {
          /* storage unavailable: the choice lasts until the page is left */
        }
        syncThemeButton();
      });
    }

    const bar = document.querySelector('.bar');
    const menuButton = document.querySelector('.menu-btn');
    if (bar && menuButton) {
      const setOpen = open => {
        bar.classList.toggle('open', open);
        menuButton.setAttribute('aria-expanded', String(open));
      };
      menuButton.addEventListener('click', () => setOpen(!bar.classList.contains('open')));
      document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && bar.classList.contains('open')) {
          setOpen(false);
          menuButton.focus();
        }
      });
      bar.querySelectorAll('nav a').forEach(link => link.addEventListener('click', () => setOpen(false)));
    }

    // Sections fade in as they come into view.
    const reveals = document.querySelectorAll('.reveal');
    if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const observer = new IntersectionObserver(
        entries =>
          entries.forEach(entry => {
            if (entry.isIntersecting) {
              entry.target.classList.add('in');
              observer.unobserve(entry.target);
            }
          }),
        { rootMargin: '0px 0px -8% 0px' }
      );
      reveals.forEach(element => observer.observe(element));
    } else reveals.forEach(element => element.classList.add('in'));

    // Code listings get a bar with their language and a copy button.
    document.querySelectorAll('.doc pre, .codeblock pre').forEach(pre => {
      let block = pre.closest('.codeblock');
      const code = pre.querySelector('code') || pre;
      if (!block) {
        if (pre.closest('.figure, .tool')) return;
        block = document.createElement('div');
        block.className = 'codeblock';
        const bar = document.createElement('div');
        bar.className = 'codeblock-bar';
        const language = (/language-([\w-]+)/.exec(code.className) || [])[1] || '';
        const name = document.createElement('span');
        name.textContent = language === 'text' ? '' : language;
        bar.append(name);
        pre.replaceWith(block);
        block.append(bar, pre);
      }
      const barElement = block.querySelector('.codeblock-bar');
      if (!barElement || barElement.querySelector('.copy-code') || !navigator.clipboard) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'copy-code';
      button.textContent = 'Copy';
      button.addEventListener('click', () => {
        navigator.clipboard.writeText(code.innerText.replace(/\n$/, '')).then(
          () => {
            button.textContent = 'Copied';
            setTimeout(() => (button.textContent = 'Copy'), 1500);
          },
          () => {
            button.textContent = 'Copy failed';
          }
        );
      });
      barElement.append(button);
    });

    // Headings in documents get a link to themselves.
    document.querySelectorAll('.doc :is(h2, h3, h4)[id]').forEach(heading => {
      if (heading.querySelector('.anchor')) return;
      const link = document.createElement('a');
      link.className = 'anchor';
      link.href = `#${heading.id}`;
      link.textContent = '#';
      link.setAttribute('aria-label', `Link to ${heading.textContent.trim()}`);
      heading.append(link);
    });

    // On narrow screens the contents list starts closed, so the document comes first.
    const toc = document.querySelector('.toc details');
    if (toc && window.matchMedia('(max-width: 960px)').matches) toc.open = false;

    // The contents list marks the section on screen.
    const tocLinks = Array.from(document.querySelectorAll('.toc a[href^="#"]'));
    if (tocLinks.length && 'IntersectionObserver' in window) {
      const byId = new Map(tocLinks.map(link => [decodeURIComponent(link.hash.slice(1)), link]));
      const visible = new Set();
      const observer = new IntersectionObserver(
        entries => {
          entries.forEach(entry => (entry.isIntersecting ? visible.add : visible.delete).call(visible, entry.target));
          const first = [...visible].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
          if (!first) return;
          tocLinks.forEach(link => link.classList.toggle('active', link === byId.get(first.id)));
        },
        { rootMargin: '-80px 0px -60% 0px' }
      );
      byId.forEach((_, id) => {
        const target = document.getElementById(id);
        if (target) observer.observe(target);
      });
    }
  });
})();
