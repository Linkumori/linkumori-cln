/*
 * Linkumori — src/pages/linkumori_run_order_calculator.js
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
 * The run-order calculator, for the rules guide and the custom rules
 * editor. Paste a CLN rule file, pick a provider, and it lists the
 * provider's rawRules, rules and referral entries in the order they run.
 * A URL can then be run through the provider, step by step. The order and the run both come from the
 * background's engine (providerOrder and rehearseProviderOrder), so they
 * are what cleaning does, with the file's request types applied.
 *
 *   LinkumoriRunOrderCalculator.mount(element, { call, start: 'example' | 'mine' })
 *
 * Published as globalThis.LinkumoriRunOrderCalculator.
 */
(function (root) {
  'use strict';

  const utils = () => root.LinkumoriPageUtils;
  const t = (key, ...values) => utils().translate(key, values);
  const num = value => utils().formatNumber(value, { maximumFractionDigits: 0 });

  // The worked example under Processing order in docs/filter-syntax.md.
  const EXAMPLE = {
    file: {
      cln: '1.0',
      providers: {
        shop: {
          domainPatterns: ['||shop.example^'],
          rawRules: [{ id: 'strip-jsessionid', matchPattern: ';jsessionid=[^/?#]*' }, '\\/ref=[^/?]*'],
          rules: [
            { id: 'token-rewrite', matchPattern: 'token', replacePattern: 'clean-§1§' },
            'utm_source',
            { id: 'aff-id', matchPattern: 'aff_id', referral: true },
            'fbclid',
            '$removeparam=/^pk_/'
          ],
          referral: ['tag']
        }
      }
    },
    url: 'https://shop.example/item/ref=abc;jsessionid=XYZ?utm_source=mail&token=abc123&fbclid=1&aff_id=7&tag=me&pk_c=2'
  };

  function make(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('data-') || key.startsWith('aria-') || key === 'role' || key === 'for')
        node.setAttribute(key, value === true ? '' : String(value));
      else node[key] = value;
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false || child === '') continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }
  const code = text => make('code', {}, text);

  function stepNotes(step) {
    const notes = [];
    if (step.id && !step.idGenerated) notes.push([t('editor_run_order_id'), ' ', code(step.id)]);
    if (step.referral) notes.push(t('run_order_calc_note_referral'));
    if (step.rewrite) notes.push(t('run_order_calc_note_rewrite'));
    if (step.replacedIds?.length)
      notes.push([
        t('run_order_calc_note_replaces'),
        ' ',
        step.replacedIds.map(code).flatMap((c, i) => (i ? [', ', c] : [c]))
      ]);
    if (step.off === 'all') notes.push(t('run_order_calc_note_off'));
    return notes.flatMap((note, i) => (i ? ['; ', note] : [note])).flat();
  }

  /** A table of steps as providerOrder() returns them. */
  function orderTable(steps) {
    const head = make(
      'thead',
      {},
      make(
        'tr',
        {},
        make('th', { scope: 'col', text: t('editor_run_order_sim_run') }),
        make('th', { scope: 'col', text: t('run_order_calc_col_entry') }),
        make('th', { scope: 'col', text: t('run_order_calc_col_notes') })
      )
    );
    const body = make('tbody');
    steps.forEach((step, index) => {
      const entry = [step.list ? `${step.list}[${num(step.source?.index ?? 0)}] ` : '', code(step.matchPattern)];
      body.append(
        make(
          'tr',
          { class: [step.referral ? 'is-referral' : '', step.off === 'all' ? 'is-off' : ''].join(' ').trim() || null },
          make('td', { class: 'lk-roc-num' }, num(index + 1)),
          make('td', { class: 'lk-roc-entry' }, entry),
          make('td', { class: 'lk-roc-notes' }, stepNotes(step))
        )
      );
    });
    if (!steps.length) body.append(make('tr', {}, make('td', { colSpan: 3, text: t('run_order_calc_no_steps') })));
    return make('div', { class: 'lk-roc-table-wrap' }, make('table', { class: 'lk-roc-table' }, head, body));
  }

  let mounted = 0;

  /**
   * Builds the calculator in `element`. `call(operation, ...args)` asks the
   * background. `start` picks what the file box starts with: the worked
   * example, or the person's saved custom rules (the example when there are none).
   * `readMine` reads those rules, `provider` names the one to show first and
   * `url` is the link to try on it.
   */
  function mount(
    element,
    { call, start = 'example', readMine = () => call('fetchSetting', 'custom_rules'), provider = null, url = '' } = {}
  ) {
    const id = `lk-roc-${++mounted}`;
    const input = make('textarea', {
      id: `${id}-file`,
      class: 'lk-roc-file',
      spellcheck: false,
      autocomplete: 'off',
      rows: 14,
      wrap: 'off',
      'aria-describedby': `${id}-status`
    });
    const providerSelect = make('select', { id: `${id}-provider` });
    const viewButton = (value, key) =>
      make('button', {
        type: 'button',
        class: 'lk-roc-view',
        'data-view': value,
        'aria-pressed': 'false',
        text: t(key)
      });
    const views = make(
      'span',
      { class: 'lk-roc-views', role: 'group', 'aria-label': t('editor_run_order_view_label') },
      viewButton('removed', 'editor_run_order_view_removed'),
      viewButton('allowed', 'editor_run_order_view_allowed')
    );
    const exampleButton = make('button', {
      type: 'button',
      class: 'btn button-kind-secondary button-kind-sm',
      text: t('run_order_calc_load_example')
    });
    const mineButton = make('button', {
      type: 'button',
      class: 'btn button-kind-secondary button-kind-sm',
      text: t('run_order_calc_load_mine')
    });
    const status = make('p', { id: `${id}-status`, class: 'lk-roc-status', role: 'status', 'aria-live': 'polite' });
    const tableSlot = make('div', { class: 'lk-roc-order' });
    const after = make('p', { class: 'lk-roc-after' });
    const urlInput = make('input', {
      id: `${id}-url`,
      type: 'url',
      class: 'lk-roc-url',
      spellcheck: false,
      autocomplete: 'off',
      placeholder: 'https://shop.example/item?utm_source=x'
    });
    const runButton = make('button', {
      type: 'submit',
      class: 'btn button-kind-primary button-kind-sm',
      text: t('editor_run_order_sim_run')
    });
    const generateButton = make('button', {
      type: 'button',
      class: 'btn button-kind-secondary button-kind-sm',
      text: t('editor_run_order_sim_generate')
    });
    const simForm = make(
      'form',
      { class: 'lk-roc-sim-form', novalidate: true },
      make('label', { for: urlInput.id, class: 'lk-roc-label', text: t('editor_run_order_sim_url_label') }),
      make('span', { class: 'lk-roc-sim-row' }, urlInput, runButton, generateButton)
    );
    const simOut = make('div', { class: 'lk-roc-sim-out', 'aria-live': 'polite' });

    element.replaceChildren(
      make(
        'div',
        { class: 'lk-roc' },
        make(
          'div',
          { class: 'lk-roc-field' },
          make(
            'div',
            { class: 'lk-roc-field-bar' },
            make('label', { for: input.id, text: t('run_order_calc_file_label') }),
            make('span', { text: 'JSON' })
          ),
          input
        ),
        make(
          'div',
          { class: 'lk-roc-bar' },
          make('label', { class: 'lk-roc-provider', for: providerSelect.id }, t('label_provider'), ' '),
          providerSelect,
          views,
          make('span', { class: 'lk-roc-loaders' }, exampleButton, mineButton)
        ),
        status,
        tableSlot,
        after,
        make(
          'div',
          { class: 'lk-roc-sim' },
          make('p', { class: 'lk-roc-sim-title', text: t('run_order_calc_sim_title') }),
          make('p', { class: 'lk-roc-hint', text: t('run_order_calc_sim_help') }),
          simForm,
          simOut
        )
      )
    );

    let file = null;
    let view = 'removed';
    let request = 0;
    const setStatus = (text, kind = '') => {
      status.textContent = text;
      status.className = `lk-roc-status${kind ? ` is-${kind}` : ''}`;
    };
    const chosen = () => {
      const name = providerSelect.value;
      return file?.providers?.[name] ? { name, provider: file.providers[name] } : null;
    };
    const drawViews = () => {
      for (const button of views.querySelectorAll('[data-view]'))
        button.setAttribute('aria-pressed', String(button.dataset.view === view));
    };

    function readFile(show = null) {
      const keep = show || providerSelect.value;
      file = null;
      providerSelect.replaceChildren();
      tableSlot.replaceChildren();
      after.textContent = '';
      simOut.replaceChildren();
      let data;
      try {
        data = JSON.parse(input.value);
      } catch (error) {
        setStatus(t('run_order_calc_invalid_json', error.message), 'error');
        return;
      }
      const names = Object.keys(data && typeof data === 'object' ? data.providers || {} : {});
      if (!names.length) {
        setStatus(t('run_order_calc_no_providers'), 'error');
        return;
      }
      try {
        const { sourceKeyProblems } = root.LinkumoriRuleFormat;
        const { updateOldFile, writeOutSource } = root.LinkumoriRuleValues;
        const [sourceProblem] = sourceKeyProblems(data);
        if (sourceProblem) throw new Error(sourceProblem);
        data = writeOutSource(updateOldFile(data));
      } catch (error) {
        setStatus(t('run_order_calc_failed', error.message), 'error');
        return;
      }
      file = data;
      for (const name of names) providerSelect.append(make('option', { value: name, text: name }));
      if (names.includes(keep)) providerSelect.value = keep;
      setStatus('');
      drawOrder();
    }

    async function drawOrder() {
      const target = chosen();
      tableSlot.replaceChildren();
      after.textContent = '';
      if (!target) return;
      const ticket = ++request;
      let result;
      try {
        result = await call('providerOrder', target.name, target.provider);
      } catch (error) {
        if (ticket === request) setStatus(t('run_order_calc_failed', error.message), 'error');
        return;
      }
      if (ticket !== request) return;
      if (!result) {
        setStatus(t('run_order_calc_failed', ''), 'error');
        return;
      }
      const steps = (view === 'allowed' ? result.withoutReferral : result.withReferral) || [];
      setStatus(result.block ? t('run_order_calc_block') : t('run_order_calc_summary', num(steps.length)));
      tableSlot.replaceChildren(orderTable(steps));
      const shown = filter => view === 'removed' || !filter.referral;
      const filters = (result.removeParam || []).filter(shown);
      const guards = (result.removeParamExceptions || []).filter(shown);
      if (filters.length)
        after.replaceChildren(
          t('run_order_calc_filters_after', num(filters.length), num(guards.length)),
          ' ',
          ...filters.map(filter => code(filter.text)).flatMap((c, i) => (i ? [', ', c] : [c]))
        );
      if (urlInput.value.trim()) simulate();
    }

    async function simulate() {
      simOut.replaceChildren();
      const target = chosen();
      const url = urlInput.value.trim();
      if (!target || !url) return;
      const ticket = request;
      let result;
      try {
        result = await call('rehearseProviderOrder', target.name, target.provider, url, view === 'allowed');
      } catch (error) {
        result = { error: 'failed', message: error.message };
      }
      if (ticket !== request) return;
      const say = (key, ...values) =>
        simOut.replaceChildren(make('p', { class: 'lk-roc-hint', text: t(key, ...values) }));
      if (!result || result.error === 'invalidUrl') return say('run_order_calc_sim_invalid');
      if (result.error) return say('run_order_calc_failed', result.message || '');
      if (!result.matched)
        return say(result.reason === 'exception' ? 'run_order_calc_sim_excepted' : 'run_order_calc_sim_no_match');
      const list = make('ol', { class: 'lk-roc-steps' });
      result.passes.forEach((pass, index) => {
        const cycle = num(index + 1);
        if (pass.redirect || pass.cancel) {
          list.append(
            make(
              'li',
              { class: 'is-changed' },
              t(pass.redirect ? 'run_order_calc_sim_redirect' : 'run_order_calc_sim_blocked', cycle),
              pass.redirect ? make('span', { class: 'lk-roc-result', text: pass.after }) : null
            )
          );
          return;
        }
        if (!pass.steps.length) list.append(make('li', {}, t('run_order_calc_sim_nothing', cycle)));
        pass.steps.forEach((step, stepIndex) => {
          const changed = step.before !== step.after;
          list.append(
            make(
              'li',
              { class: changed ? 'is-changed' : null },
              t('run_order_calc_sim_step', cycle, num(stepIndex + 1)),
              ' ',
              code(step.id || step.matchPattern),
              changed
                ? make('span', { class: 'lk-roc-result', text: step.after })
                : ` ${t('run_order_calc_sim_unchanged')}`
            )
          );
        });
      });
      const outcome = {
        cleaned: 'run_order_calc_outcome_cleaned',
        unchanged: 'run_order_calc_outcome_unchanged',
        redirected: 'run_order_calc_outcome_redirected',
        blocked: 'run_order_calc_outcome_blocked'
      }[result.outcome];
      const last = result.passes.at(-1);
      const capped =
        result.cycleLimit &&
        result.passes.length >= result.cycleLimit &&
        last &&
        last.before !== last.after &&
        !last.redirect;
      const hints = [];
      if (outcome) hints.push(t(outcome));
      if (capped) hints.push(t('run_order_calc_sim_limit', num(result.cycleLimit)));
      simOut.replaceChildren(
        list,
        make('p', { class: 'lk-roc-final' }, t('run_order_calc_sim_result'), ' ', code(result.result)),
        ...hints.map(text => make('p', { class: 'lk-roc-hint', text }))
      );
    }

    function loadExample(link = '') {
      input.value = JSON.stringify(EXAMPLE.file, null, 2);
      urlInput.value = link || EXAMPLE.url;
      readFile();
    }

    async function loadMine({ quiet = false, show = null, link = '' } = {}) {
      let rules = null;
      try {
        rules = await readMine();
      } catch (_) {}
      if (!rules || !Object.keys(rules.providers || {}).length) {
        if (quiet) return false;
        setStatus(t('run_order_calc_no_custom_rules'), 'error');
        return false;
      }
      input.value = JSON.stringify({ cln: '1.0', ...rules }, null, 2);
      urlInput.value = link;
      readFile(show);
      return true;
    }

    let typing = null;
    input.addEventListener('input', () => {
      clearTimeout(typing);
      typing = setTimeout(() => readFile(), 250);
    });
    providerSelect.addEventListener('change', () => {
      urlInput.value = '';
      drawOrder();
    });
    views.addEventListener('click', event => {
      const button = event.target.closest('[data-view]');
      if (!button) return;
      view = button.dataset.view;
      drawViews();
      drawOrder();
    });
    exampleButton.addEventListener('click', () => loadExample());
    mineButton.addEventListener('click', () => loadMine());
    simForm.addEventListener('submit', event => {
      event.preventDefault();
      simulate();
    });
    generateButton.addEventListener('click', async () => {
      const target = chosen();
      if (!target) return;
      let generated = null;
      try {
        generated = await call('sampleUrlForProvider', target.name, target.provider, view === 'allowed');
      } catch (_) {}
      if (generated?.url) {
        urlInput.value = generated.url;
        simulate();
      } else simOut.replaceChildren(make('p', { class: 'lk-roc-hint', text: t('run_order_calc_generate_none') }));
    });

    drawViews();
    (async () => {
      if (start !== 'mine' || !(await loadMine({ quiet: true, show: provider, link: url }))) loadExample(url);
    })();
    return {
      async reload(show = null, link = '') {
        if (start !== 'mine' || (await loadMine({ quiet: true, show, link })) || !link) return;
        // No custom rules to read: keep the rules shown, but try the new link on them.
        urlInput.value = link;
        readFile();
      }
    };
  }

  root.LinkumoriRunOrderCalculator = Object.freeze({ mount, EXAMPLE });
})(typeof globalThis !== 'undefined' ? globalThis : this);
