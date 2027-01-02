/*
 * Linkumori — src/pages/linkumori_page_core.js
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
 * Shared extension-page core: accessibility controls and manifest version labels.
 */
(() => {
  'use strict';

  const { translate, escapeHtml } = globalThis.LinkumoriPageUtils;
  const icons = globalThis.LinkumoriUiIcons;
  const SAVE_KEY = 'linkumori_accessibility_tools_v1';
  const P = 'lk-assist-';
  const MIN_FONT = -2;
  const MAX_FONT = 3;

  const STANDARD = 'a11y_value_default';

  // Settings that step through a list of values and then back to "off".
  // legacyOn: the value an old boolean `true` maps to.
  const STEPPED = {
    contrast: {
      off: 'normal',
      values: ['medium', 'high', 'ultra'],
      names: {
        normal: STANDARD,
        medium: 'a11y_value_medium',
        high: 'a11y_value_high',
        ultra: 'a11y_value_ultra'
      }
    },
    saturation: {
      off: 'default',
      values: ['low', 'high', 'none'],
      legacyOn: 'high',
      names: {
        default: STANDARD,
        low: 'a11y_value_low',
        high: 'a11y_value_high',
        none: 'label_none'
      }
    },
    textSpacing: {
      off: 'default',
      values: ['light', 'medium', 'heavy'],
      legacyOn: 'medium',
      names: {
        default: STANDARD,
        light: 'a11y_value_light',
        medium: 'a11y_value_medium',
        heavy: 'a11y_value_heavy'
      }
    },
    lineHeight: {
      off: 'default',
      values: ['2em', '3em', '4em'],
      legacyOn: '2em',
      names: { default: STANDARD, '2em': '2x', '3em': '3x', '4em': '4x' }
    },
    fontFamily: {
      off: 'default',
      values: ['arial', 'times', 'verdana'],
      oldName: 'fontSelection',
      names: {
        default: STANDARD,
        arial: 'Arial',
        times: 'Times',
        verdana: 'Verdana'
      }
    },
    colorFilter: {
      off: 'default',
      values: ['protanopia', 'deuteranopia', 'tritanopia', 'grayscale'],
      names: {
        default: 'a11y_value_no_filter',
        protanopia: 'a11y_value_protanopia',
        deuteranopia: 'a11y_value_deuteranopia',
        tritanopia: 'a11y_value_tritanopia',
        grayscale: 'a11y_value_grayscale'
      }
    },
    textAlign: {
      off: 'default',
      values: ['left', 'center', 'right'],
      names: {
        default: STANDARD,
        left: 'a11y_value_left',
        center: 'a11y_value_center',
        right: 'a11y_value_right'
      }
    }
  };
  const FONT_NAMES = {
    '-2': 'a11y_value_extra_small',
    '-1': 'a11y_value_small',
    0: STANDARD,
    1: 'a11y_value_large',
    2: 'a11y_value_extra_large',
    3: 'a11y_value_largest'
  };
  // On/off settings, and older stored names that also count.
  const SWITCHES = ['highlightLinks', 'invert', 'hideImages', 'bigCursor', 'pauseAnimations', 'dyslexiaFont'];
  const SWITCH_ALIASES = { bigCursor: 'biggerCursor' };

  const BLANK = Object.freeze({
    contrast: 'normal',
    highlightLinks: false,
    invert: false,
    saturation: 'default',
    fontLevel: 0,
    textSpacing: 'default',
    lineHeight: 'default',
    hideImages: false,
    bigCursor: false,
    pauseAnimations: false,
    dyslexiaFont: false,
    fontFamily: 'default',
    colorFilter: 'default',
    textAlign: 'default'
  });

  const iconMarkup = name =>
    icons.render(`a11y-${name}`, { class: `${P}icon`, 'aria-hidden': 'true', focusable: 'false' });

  // Tool kinds: `step` cycles a STEPPED setting, `flip` toggles a switch,
  // `font` moves the text size by `by` (or to 0 when `by` is null).
  const tool = (action, labelKey, look, behaviour) => ({
    action,
    labelKey,
    ...look,
    ...behaviour
  });
  const GROUPS = [
    {
      titleKey: 'a11y_group_vision',
      tools: [
        tool('contrast-cycle', 'a11y_high_contrast', { icon: 'contrast' }, { step: 'contrast' }),
        tool('color-filter', 'a11y_color_filter', { icon: 'color-filter' }, { step: 'colorFilter' }),
        tool('saturation', 'a11y_saturation', { icon: 'saturation' }, { step: 'saturation' }),
        tool('invert', 'a11y_invert', { icon: 'invert' }, { flip: 'invert' }),
        tool('highlight-links', 'a11y_highlight_links', { icon: 'link' }, { flip: 'highlightLinks' }),
        tool('hide-images', 'a11y_hide_images', { icon: 'hide-images' }, { flip: 'hideImages' })
      ]
    },
    {
      titleKey: 'a11y_group_reading',
      tools: [
        tool('font-increase', 'a11y_text_size_increase', { glyph: 'A+' }, { font: 1 }),
        tool('font-decrease', 'a11y_text_size_decrease', { glyph: 'A-' }, { font: -1 }),
        tool('font-normal', 'a11y_default_text_size', { glyph: 'A' }, { font: null }),
        tool('font-selection', 'a11y_font_selection', { glyph: 'Ff' }, { step: 'fontFamily' }),
        tool('dyslexia-font', 'a11y_dyslexia_friendly', { icon: 'dyslexia' }, { flip: 'dyslexiaFont' }),
        tool('text-spacing', 'a11y_text_spacing', { icon: 'text-spacing' }, { step: 'textSpacing' }),
        tool('line-height', 'a11y_line_height', { icon: 'line-height' }, { step: 'lineHeight' }),
        tool('text-align', 'a11y_text_align', { icon: 'text-align' }, { step: 'textAlign' })
      ]
    },
    {
      titleKey: 'a11y_group_interaction',
      tools: [
        tool('pause-animations', 'a11y_pause_animations', { icon: 'pause' }, { flip: 'pauseAnimations' }),
        tool('big-cursor', 'a11y_bigger_cursor', { icon: 'cursor' }, { flip: 'bigCursor' })
      ]
    }
  ];
  const TOOL_BY_ACTION = new Map(GROUPS.flatMap(group => group.tools).map(entry => [entry.action, entry]));

  let prefs = { ...BLANK };
  let layer = null;
  let panel = null;
  let opener = null;
  let shade = null;
  let speaker = null;
  let pointer = null;
  let focusBefore = null;
  let panelOpen = false;
  let followingPointer = false;
  let listening = false;

  // ---- stored preferences ----

  const clampFont = level => Math.max(MIN_FONT, Math.min(MAX_FONT, Math.round(level)));

  function tidy(raw) {
    const clean = { ...BLANK };
    if (!raw || typeof raw !== 'object') return clean;
    for (const [name, setting] of Object.entries(STEPPED)) {
      const given = setting.oldName ? raw[name] || raw[setting.oldName] : raw[name];
      if (setting.legacyOn && typeof given === 'boolean') clean[name] = given ? setting.legacyOn : setting.off;
      else clean[name] = given === setting.off || setting.values.includes(given) ? given : setting.off;
    }
    for (const name of SWITCHES)
      clean[name] = Boolean(raw[name] || (SWITCH_ALIASES[name] && raw[SWITCH_ALIASES[name]]));
    clean.fontLevel = clampFont(Number(raw.fontLevel) || 0);
    return clean;
  }

  const same = (a, b) => Object.keys(BLANK).every(name => a[name] === b[name]);

  // The add-on's own storage, wrapped so both API styles look the same.
  function extensionAreas() {
    const { browser: promised, chrome: callbacks } = globalThis;
    if (promised?.storage) {
      const area = promised.storage.local;
      if (!area) return [];
      return [
        {
          get: async key => {
            const found = await area.get(key);
            return found ? found[key] : null;
          },
          set: async (key, value) => area.set({ [key]: value })
        }
      ];
    }
    const area = callbacks?.storage?.local;
    if (!area) return [];
    const failed = () => callbacks.runtime && callbacks.runtime.lastError;
    return [
      {
        get: key =>
          new Promise(resolve => area.get(key, found => resolve(failed() ? null : found ? found[key] : null))),
        set: (key, value) =>
          new Promise((resolve, reject) =>
            area.set({ [key]: value }, () => (failed() ? reject(callbacks.runtime.lastError) : resolve()))
          )
      }
    ];
  }

  async function readPrefs() {
    for (const area of extensionAreas()) {
      try {
        const saved = await area.get(SAVE_KEY);
        if (saved) return saved;
      } catch (_) {}
    }
    try {
      return JSON.parse(localStorage.getItem(SAVE_KEY) || '{}');
    } catch (_) {
      return {};
    }
  }

  async function writePrefs() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(prefs));
    } catch (_) {}
    for (const area of extensionAreas()) {
      try {
        await area.set(SAVE_KEY, prefs);
      } catch (_) {}
    }
  }

  function adopt(raw) {
    const next = tidy(raw);
    if (same(prefs, next)) return;
    prefs = next;
    paint();
    refreshTools();
  }

  // Another page (or tab) changed the preferences.
  function listenForOtherPages() {
    if (listening) return;
    listening = true;
    const source = globalThis.browser?.storage?.onChanged || globalThis.chrome?.storage?.onChanged;
    source?.addListener((changed, area) => {
      if (area !== 'local') return;
      const change = changed && changed[SAVE_KEY];
      if (change && Object.prototype.hasOwnProperty.call(change, 'newValue')) adopt(change.newValue || {});
    });
    window.addEventListener('storage', event => {
      if (event.key !== SAVE_KEY) return;
      try {
        adopt(event.newValue ? JSON.parse(event.newValue) : {});
      } catch (_) {
        adopt({});
      }
    });
  }

  // ---- labels ----

  const nameOf = entry => translate(entry.labelKey);
  const onOff = on => (on ? translate('a11y_value_on') : translate('a11y_value_off'));
  const valueName = (names, value) => (names[value] ? translate(names[value]) : String(value));
  const withStatus = (label, status) => `${label}: ${status}`;

  function statusOf(entry) {
    if (entry.step) return valueName(STEPPED[entry.step].names, prefs[entry.step]);
    if (entry.flip) return onOff(prefs[entry.flip]);
    return valueName(FONT_NAMES, prefs.fontLevel);
  }

  function isOn(entry) {
    if (entry.step) return prefs[entry.step] !== STEPPED[entry.step].off;
    if (entry.flip) return prefs[entry.flip];
    if (entry.font === null) return prefs.fontLevel === 0;
    return entry.font > 0 ? prefs.fontLevel > 0 : prefs.fontLevel < 0;
  }

  const litSteps = entry => (entry.step ? STEPPED[entry.step].values.indexOf(prefs[entry.step]) + 1 : 0);

  // ---- markup ----

  const COLOR_MATRICES = {
    protanopia: '0.567 0.433 0 0 0 0.558 0.442 0 0 0 0 0.242 0.758 0 0 0 0 0 1 0',
    deuteranopia: '0.625 0.375 0 0 0 0.7 0.3 0 0 0 0 0.3 0.7 0 0 0 0 0 1 0',
    tritanopia: '0.95 0.05 0 0 0 0 0.433 0.567 0 0 0 0.475 0.525 0 0 0 0 0 1 0'
  };

  function filterDefs() {
    const filters = Object.entries(COLOR_MATRICES)
      .map(
        ([name, values]) =>
          `<filter id="${P}${name}-filter"><feColorMatrix type="matrix" values="${values}"></feColorMatrix></filter>`
      )
      .join('\n');
    return `<svg class="${P}filter-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>${filters}</defs></svg>`;
  }

  function toolMarkup(entry) {
    const label = nameOf(entry);
    const status = statusOf(entry);
    const full = escapeHtml(withStatus(label, status));
    const visual = entry.glyph
      ? `<span class="${P}text-icon" aria-hidden="true">${entry.glyph}</span>`
      : iconMarkup(entry.icon);
    const count = entry.step ? STEPPED[entry.step].values.length : 0;
    const dots = count
      ? `\n<span class="${P}steps" aria-hidden="true">${`<span class="${P}step"></span>`.repeat(count)}</span>`
      : '';
    return `<button type="button" class="${P}tool" data-a11y-action="${entry.action}" aria-pressed="false" aria-label="${full}" title="${full}">
<span class="${P}tool-visual">${visual}</span>
<span class="${P}tool-label">${escapeHtml(label)}</span>
<span class="${P}tool-status" aria-hidden="true">${escapeHtml(status)}</span>${dots}
</button>`;
  }

  const groupMarkup = group => `<div class="${P}group">
<h3>${escapeHtml(translate(group.titleKey))}</h3>
<div class="${P}grid">
${group.tools.map(toolMarkup).join('\n')}
</div>
</div>`;

  function panelMarkup() {
    const say = key => escapeHtml(translate(key));
    return `${filterDefs()}
<div id="${P}backdrop" class="${P}backdrop" hidden></div>
<section id="${P}modal" class="${P}modal" role="dialog" aria-modal="true" aria-labelledby="${P}title" tabindex="-1" hidden>
<div class="${P}modal-header">
<button type="button" id="${P}reset" class="${P}reset" aria-label="${say('a11y_reset_all_settings')}" title="${say('button_reset')}">
${iconMarkup('reset')}
</button>
<h2 id="${P}title">${say('a11y_title')}</h2>
<button type="button" id="${P}close" class="${P}close" aria-label="${say('a11y_close')}" title="${say('button_close')}">
${iconMarkup('close')}
</button>
</div>
<div class="${P}modal-body">
${GROUPS.map(groupMarkup).join('\n')}
</div>
</section>
<div id="${P}live-region" class="${P}visually-hidden" role="status" aria-live="polite" aria-atomic="true"></div>
<div id="${P}cursor" class="${P}cursor" aria-hidden="true" hidden>${icons.render('a11y-cursor-shape', { 'aria-hidden': 'true', focusable: 'false' })}</div>`;
  }

  // ---- the button that opens the panel ----

  function placeOpener() {
    const existing = document.querySelector('[data-lk-assist-trigger]');
    if (existing) return existing;
    const button = document.createElement('button');
    button.type = 'button';
    button.id = `${P}trigger`;
    button.className = `${P}inline-trigger`;
    button.setAttribute('data-lk-assist-trigger', '');

    const actions = document.querySelector('.topbar-tools, .topbar-buttons');
    const themeButton = document.querySelector(
      '.header #theme-toggle, .header .theme-toggle-btn, header #theme-toggle, header .theme-toggle-btn'
    );
    const header = document.querySelector('.header, header');
    const main = document.querySelector('main#main-content, main');
    if (themeButton) themeButton.before(button);
    else if (actions) actions.appendChild(button);
    else if (header) header.appendChild(button);
    else if (main) main.insertBefore(button, main.firstChild);
    else document.body.insertBefore(button, document.body.firstChild);
    return button;
  }

  function prepareOpener(button) {
    const title = translate('a11y_title');
    if (!button.id) button.id = `${P}trigger`;
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', `${P}modal`);
    if (!button.getAttribute('aria-label')) button.setAttribute('aria-label', title);
    if (!button.getAttribute('title')) button.setAttribute('title', title);
    if (button.textContent.trim() || button.querySelector('svg, img')) return;
    const hidden = escapeHtml(translate('a11y_open'));
    globalThis.LinkumoriPageUtils.setHTML(
      button,
      `<span class="${P}visually-hidden">${hidden}</span>\n${iconMarkup('accessibility')}`
    );
  }

  function build() {
    opener = placeOpener();
    layer = document.createElement('div');
    layer.id = `${P}tools`;
    layer.className = `${P}layer`;
    globalThis.LinkumoriPageUtils.setHTML(layer, panelMarkup());
    document.body.appendChild(layer);
    const part = name => layer.querySelector(`#${P}${name}`);
    panel = part('modal');
    shade = part('backdrop');
    speaker = part('live-region');
    pointer = part('cursor');

    prepareOpener(opener);
    opener.addEventListener('click', openPanel);
    shade.addEventListener('click', closePanel);
    part('close').addEventListener('click', closePanel);
    part('reset').addEventListener('click', resetAll);
    layer.addEventListener('click', event => {
      const button = event.target.closest('[data-a11y-action]');
      if (!button || !layer.contains(button) || button.disabled) return;
      event.preventDefault();
      use(button.dataset.a11yAction, event);
    });
    document.addEventListener('keydown', onKey);
  }

  // ---- actions ----

  function say(message) {
    if (!speaker) return;
    speaker.textContent = '';
    window.requestAnimationFrame(() => {
      speaker.textContent = message;
    });
  }

  function nextStep(current, setting) {
    const at = setting.values.indexOf(current);
    if (at === -1) return setting.values[0];
    return at === setting.values.length - 1 ? setting.off : setting.values[at + 1];
  }

  function use(action, event = null) {
    if (action === 'reset') {
      resetAll();
      return;
    }
    const entry = TOOL_BY_ACTION.get(action);
    if (!entry) return;
    const label = nameOf(entry);
    if (entry.step) {
      const setting = STEPPED[entry.step];
      prefs[entry.step] = nextStep(prefs[entry.step], setting);
      say(withStatus(label, valueName(setting.names, prefs[entry.step])));
    } else if (entry.flip) {
      prefs[entry.flip] = !prefs[entry.flip];
      const state = prefs[entry.flip] ? translate('a11y_enabled') : translate('a11y_disabled');
      say(`${label} ${state}`);
    } else if (entry.font === null) {
      prefs.fontLevel = 0;
      say(translate('a11y_default_text_size_selected'));
    } else {
      prefs.fontLevel = clampFont(prefs.fontLevel + entry.font);
      say(withStatus(label, valueName(FONT_NAMES, prefs.fontLevel)));
    }
    paint();
    refreshTools();
    if (action === 'big-cursor' && prefs.bigCursor && event?.detail > 0) movePointer(event);
    void writePrefs();
  }

  function resetAll() {
    prefs = { ...BLANK };
    say(translate('a11y_reset_announcement'));
    paint();
    refreshTools();
    void writePrefs();
  }

  // ---- applying preferences to the page ----

  const FONT_CLASSES = { '-2': 'xsmall', '-1': 'small', 1: 'large', 2: 'xlarge', 3: 'xxlarge' };
  const COLOR_FILTER_CSS = {
    protanopia: `url("#${P}protanopia-filter")`,
    deuteranopia: `url("#${P}deuteranopia-filter")`,
    tritanopia: `url("#${P}tritanopia-filter")`,
    grayscale: 'grayscale(1)'
  };
  const SATURATION_CSS = { low: 'saturate(0.55)', high: 'saturate(2)', none: 'grayscale(1) saturate(0)' };
  // Which element carries each stepped setting's value class, and its prefix.
  const VALUE_CLASSES = [
    ['body', 'contrast', 'contrast-'],
    ['body', 'textSpacing', 'text-spacing-'],
    ['body', 'lineHeight', 'line-height-'],
    ['body', 'fontFamily', 'font-'],
    ['body', 'textAlign', 'text-align-'],
    ['html', 'colorFilter', 'filter-'],
    ['html', 'saturation', 'saturation-']
  ];

  function paint() {
    const html = document.documentElement;
    const { body } = document;
    if (!body) return;
    const strong = prefs.contrast === 'high' || prefs.contrast === 'ultra';
    html.classList.toggle(`${P}high-contrast`, strong);
    const flags = {
      'high-contrast': strong,
      'highlight-links': prefs.highlightLinks,
      'text-spacing': prefs.textSpacing !== 'default',
      'line-height': prefs.lineHeight !== 'default',
      'hide-images': prefs.hideImages,
      'pause-animations': prefs.pauseAnimations,
      'dyslexia-font': prefs.dyslexiaFont
    };
    for (const [name, on] of Object.entries(flags)) body.classList.toggle(P + name, on);
    for (const [where, name, prefix] of VALUE_CLASSES) {
      const element = where === 'html' ? html : body;
      for (const value of STEPPED[name].values) element.classList.toggle(P + prefix + value, prefs[name] === value);
    }

    for (const size of Object.values(FONT_CLASSES)) body.classList.remove(`${P}font-${size}`);
    if (FONT_CLASSES[prefs.fontLevel]) body.classList.add(`${P}font-${FONT_CLASSES[prefs.fontLevel]}`);

    const filters = [
      { medium: 'contrast(1.35)', ultra: 'contrast(1.8)' }[prefs.contrast],
      prefs.invert ? 'invert(1) hue-rotate(180deg)' : '',
      COLOR_FILTER_CSS[prefs.colorFilter],
      SATURATION_CSS[prefs.saturation]
    ].filter(Boolean);
    body.classList.toggle(`${P}filtered`, filters.length > 0);
    body.style.setProperty(`--${P}page-filter`, filters.length ? filters.join(' ') : 'none');
    followPointer();
  }

  function refreshTools() {
    if (!layer) return;
    for (const entry of TOOL_BY_ACTION.values()) {
      const button = layer.querySelector(`[data-a11y-action="${entry.action}"]`);
      if (!button) continue;
      const status = statusOf(entry);
      const full = withStatus(nameOf(entry), status);
      button.setAttribute('aria-pressed', String(isOn(entry)));
      button.setAttribute('aria-label', full);
      button.title = full;
      const shown = button.querySelector(`.${P}tool-status`);
      if (shown) shown.textContent = status;
      const lit = litSteps(entry);
      button.querySelectorAll(`.${P}step`).forEach((dot, index) => dot.classList.toggle('active', index < lit));
    }
  }

  // ---- the panel ----

  function openPanel() {
    if (panelOpen) return;
    focusBefore = document.activeElement;
    panelOpen = true;
    shade.hidden = false;
    panel.hidden = false;
    opener.setAttribute('aria-expanded', 'true');
    panel.focus({ preventScroll: true });
  }

  function closePanel() {
    if (!panelOpen) return;
    panelOpen = false;
    shade.hidden = true;
    panel.hidden = true;
    opener.setAttribute('aria-expanded', 'false');
    const back = focusBefore && typeof focusBefore.focus === 'function' ? focusBefore : opener;
    back.focus({ preventScroll: true });
  }

  const FOCUSABLE =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function onKey(event) {
    if (!panelOpen) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closePanel();
      return;
    }
    if (event.key !== 'Tab') return;
    // Keep Tab inside the panel.
    const stops = [...panel.querySelectorAll(FOCUSABLE)].filter(element => element.offsetParent !== null);
    if (!stops.length) {
      event.preventDefault();
      panel.focus({ preventScroll: true });
      return;
    }
    const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
    if (document.activeElement !== edge) return;
    event.preventDefault();
    (event.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
  }

  // ---- the bigger cursor ----

  function followPointer() {
    if (!pointer || prefs.bigCursor === followingPointer) return;
    const method = prefs.bigCursor ? 'addEventListener' : 'removeEventListener';
    document[method]('pointermove', movePointer, true);
    document[method]('mouseleave', hidePointer, true);
    followingPointer = prefs.bigCursor;
    if (!followingPointer) hidePointer();
  }

  function movePointer(event) {
    if (!prefs.bigCursor || !pointer) return;
    pointer.hidden = false;
    pointer.style.transform = `translate(${event.clientX}px, ${event.clientY}px)`;
    document.documentElement.classList.add(`${P}big-cursor`);
    document.body.classList.add(`${P}big-cursor`);
  }

  function hidePointer() {
    if (pointer) pointer.hidden = true;
    document.documentElement.classList.remove(`${P}big-cursor`);
    document.body?.classList.remove(`${P}big-cursor`);
  }

  async function start() {
    if (!document.body || document.getElementById(`${P}tools`)) return;
    prefs = tidy(await readPrefs());
    build();
    listenForOtherPages();
    paint();
    refreshTools();
  }

  // Pages with a theme button and no code of their own for it.
  document.querySelector('[data-theme-toggle]')?.addEventListener('click', () => {
    globalThis.LinkumoriAppearance?.toggleTheme().catch(() => {});
  });

  function showVersion() {
    const version = browser.runtime.getManifest().version;
    const shown = globalThis.LinkumoriPageUtils?.localizeDigits?.(version) || version;
    for (const node of document.querySelectorAll('[data-linkumori-version], #version')) node.textContent = shown;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  showVersion();
})();
