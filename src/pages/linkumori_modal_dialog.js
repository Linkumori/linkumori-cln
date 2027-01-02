/*
 * Linkumori — src/pages/linkumori_modal_dialog.js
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
 * Themed alert, confirm and prompt dialogs shared by Linkumori pages, used in
 * place of the browser's own.
 */
(function setUpDialogs(host) {
  'use strict';

  if (host.LinkumoriDialogs) return;

  const LAYER_ID = 'linkumori-dialog-layer';
  const SHEET_ID = 'linkumori-dialog-sheet-style';
  const FONT = '"MFB Oldstyle", serif';
  const tone = (name, fallback) => `var(${name}, ${fallback})`;
  const ink = tone('--text-primary', '#e8e5df');
  const line = '1px solid ' + tone('--border-color', '#2e2d2a');
  const raised = tone('--bg-tertiary', '#1f1f1e');
  const accent = tone('--button-primary', '#1f4e79');

  // Selector (under the layer) → declarations, in camelCase.
  const STYLE = [
    [
      '',
      {
        position: 'fixed',
        inset: 0,
        zIndex: 100000,
        display: 'none',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(0, 0, 0, 0.55)',
        backdropFilter: 'blur(4px)',
        padding: '16px'
      }
    ],
    ['.is-open', { display: 'flex' }],
    [
      ' .lnk-sheet',
      {
        width: 'min(520px, 92vw)',
        background: tone('--bg-secondary', '#1b1b1a'),
        color: ink,
        fontFamily: FONT,
        border: line,
        borderRadius: '12px',
        boxShadow: '0 20px 50px rgba(0, 0, 0, 0.4)',
        overflow: 'hidden'
      }
    ],
    [' .lnk-sheet-head', { padding: '14px 16px', borderBottom: line, background: raised }],
    [' .lnk-sheet-heading', { margin: 0, fontSize: '16px', color: ink }],
    [' .lnk-sheet-main', { padding: '16px' }],
    [' .lnk-sheet-text', { margin: 0, color: ink, whiteSpace: 'pre-wrap', lineHeight: 1.5 }],
    [
      ' .lnk-sheet-field',
      {
        marginTop: '12px',
        width: '100%',
        padding: '9px 10px',
        borderRadius: '8px',
        border: '1px solid ' + tone('--input-border', '#2e2d2a'),
        background: tone('--input-bg', '#1f1f1e'),
        color: ink,
        fontFamily: FONT,
        fontSize: 'inherit'
      }
    ],
    [' .lnk-sheet-buttons', { padding: '12px 16px 16px', display: 'flex', justifyContent: 'flex-end', gap: '10px' }],
    [
      ' .lnk-sheet-button',
      {
        border: 'none',
        borderRadius: '8px',
        padding: '8px 14px',
        fontFamily: FONT,
        fontSize: 'inherit',
        cursor: 'pointer'
      }
    ],
    [' .lnk-sheet-button.is-secondary', { background: tone('--button-secondary', '#5f5b54'), color: '#ffffff' }],
    [' .lnk-sheet-button.is-primary', { background: accent, color: '#ffffff' }],
    [' .lnk-sheet-options', { marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }],
    [
      ' .lnk-sheet-option',
      {
        textAlign: 'left',
        background: raised,
        color: ink,
        border: line,
        borderRadius: '8px',
        padding: '10px 12px',
        fontFamily: FONT,
        fontSize: 'inherit',
        cursor: 'pointer'
      }
    ],
    [' .lnk-sheet-option:hover, #LAYER .lnk-sheet-option:focus-visible', { borderColor: accent }],
    [' .lnk-sheet-option-name', { display: 'block', fontWeight: 400 }],
    [
      ' .lnk-sheet-option-note',
      { display: 'block', marginTop: '2px', fontSize: '0.9em', opacity: 0.8, wordBreak: 'break-all' }
    ],
    [' .lnk-sheet-button.is-secondary:hover', { background: tone('--button-secondary-hover', '#4a4640') }],
    [' .lnk-sheet-button.is-primary:hover', { background: tone('--button-hover', '#2f5f8f') }]
  ];

  const kebab = name => name.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
  function styleText() {
    return STYLE.map(([selector, rules]) => {
      const body = Object.entries(rules)
        .map(([name, value]) => `${kebab(name)}: ${value};`)
        .join(' ');
      return `#${LAYER_ID}${selector.replace('#LAYER', '#' + LAYER_ID)} { ${body} }`;
    }).join('\n');
  }

  const localized = key => host.LinkumoriPageUtils.translate(key);

  function make(tag, className, props = {}) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    return Object.assign(node, props);
  }

  function layer() {
    if (!document.getElementById(SHEET_ID))
      document.head.appendChild(make('style', '', { id: SHEET_ID, textContent: styleText() }));
    let node = document.getElementById(LAYER_ID);
    if (node) return node;
    node = make('div', '', { id: LAYER_ID });
    node.setAttribute('role', 'dialog');
    node.setAttribute('aria-modal', 'true');
    node.style.display = 'none';
    document.body.appendChild(node);
    return node;
  }

  // Per kind: default title (message key and English), the confirm button's key, and the result when dismissed.
  const KINDS = {
    notify: {
      title: 'modal_alert_title',
      confirmKey: 'button_close',
      dismissed: () => undefined,
      cancellable: false
    },
    ask: {
      title: 'button_confirm',
      confirmKey: 'button_confirm',
      dismissed: () => false,
      cancellable: true
    },
    askText: {
      title: 'modal_prompt_title',
      confirmKey: 'button_confirm',
      dismissed: () => ({ confirmed: false, value: '' }),
      cancellable: true
    },
    pick: {
      title: 'button_confirm',
      confirmKey: 'button_confirm',
      dismissed: () => null,
      cancellable: true
    }
  };

  const waiting = [];
  let showing = false;

  function request(kind, settings) {
    return new Promise(resolve => {
      waiting.push({ kind, settings: settings || {}, resolve });
      if (!showing) presentNext();
    });
  }

  function presentNext() {
    const job = waiting.shift();
    showing = Boolean(job);
    if (!job) return;

    const { kind, settings, resolve } = job;
    const spec = KINDS[kind];
    const node = layer();
    const heading = settings.title || localized(spec.title);
    const text = settings.message == null ? '' : String(settings.message);

    const titleNode = make('h2', 'lnk-sheet-heading', { id: LAYER_ID + '-title', textContent: heading });
    const textNode = make('p', 'lnk-sheet-text', { id: LAYER_ID + '-message', textContent: text });
    const head = make('div', 'lnk-sheet-head');
    head.append(titleNode);
    const main = make('div', 'lnk-sheet-main');
    main.append(textNode);
    const buttons = make('div', 'lnk-sheet-buttons');

    let field = null;
    if (kind === 'askText') {
      field = make('input', 'lnk-sheet-field', {
        type: 'text',
        value: settings.defaultValue == null ? '' : String(settings.defaultValue)
      });
      field.setAttribute('aria-label', heading);
      main.append(field);
    }

    const finish = outcome => {
      node.classList.remove('is-open');
      node.style.display = 'none';
      node.replaceChildren();
      document.removeEventListener('keydown', onKey, true);
      resolve(outcome);
      presentNext();
    };
    const dismiss = () => finish(spec.dismissed());

    let firstOption = null;
    if (kind === 'pick') {
      const list = make('div', 'lnk-sheet-options');
      for (const option of Array.isArray(settings.choices) ? settings.choices : []) {
        const button = make('button', 'lnk-sheet-option', { type: 'button' });
        button.append(
          make('span', 'lnk-sheet-option-name', { textContent: option.label == null ? '' : String(option.label) })
        );
        if (option.detail) button.append(make('span', 'lnk-sheet-option-note', { textContent: String(option.detail) }));
        button.onclick = () => finish(option.value);
        list.append(button);
        firstOption ||= button;
      }
      main.append(list);
    }

    if (spec.cancellable) {
      const cancel = make('button', 'lnk-sheet-button is-secondary', { type: 'button' });
      cancel.textContent = settings.cancelText || localized('button_cancel');
      cancel.onclick = dismiss;
      buttons.append(cancel);
    }
    let accept = null;
    if (kind !== 'pick') {
      accept = make('button', 'lnk-sheet-button is-primary', { type: 'button' });
      accept.textContent = settings.okText || localized(spec.confirmKey);
      accept.onclick = () => {
        if (kind === 'notify') finish();
        else if (kind === 'ask') finish(true);
        else finish({ confirmed: true, value: field ? field.value : '' });
      };
      buttons.append(accept);
    }

    const sheet = make('div', 'lnk-sheet');
    sheet.append(head, main, buttons);
    node.replaceChildren(sheet);
    node.setAttribute('aria-labelledby', titleNode.id);
    node.setAttribute('aria-describedby', textNode.id);
    node.style.display = 'flex';
    node.classList.add('is-open');

    function onKey(event) {
      if (event.key === 'Escape') dismiss();
      else if (event.key === 'Enter' && kind === 'askText' && document.activeElement === field) {
        finish({ confirmed: true, value: field.value });
      }
    }
    document.addEventListener('keydown', onKey, true);
    node.onclick = event => {
      if (event.target === node) dismiss();
    };

    setTimeout(() => {
      if (field) {
        field.focus();
        field.select();
      } else {
        (firstOption || accept)?.focus();
      }
    }, 0);
  }

  host.LinkumoriDialogs = {
    notify: (message, options = {}) => request('notify', { ...options, message }),
    ask: (message, options = {}) => request('ask', { ...options, message }),
    askText: (message, defaultValue = '', options = {}) => request('askText', { ...options, message, defaultValue }),
    pick: (message, choices = [], options = {}) => request('pick', { ...options, message, choices })
  };
})(window);
