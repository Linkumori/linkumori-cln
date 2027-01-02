/*
 * Linkumori — tools/website/run-order.js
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
 * The run-order calculator on the website's reference page. The order comes
 * from the add-on itself: LinkumoriRulePipeline.entries() is the function
 * the cleaner uses to line up a provider's rawRules, rules and referral
 * entries, including what "Same text twice" says about repeated entries.
 * The simulation underneath is a model that applies those entries to a URL
 * one at a time; the custom rules editor in the add-on runs the engine.
 */
(function () {
  'use strict';
  document.addEventListener('DOMContentLoaded', () => {
    const tool = document.getElementById('run-order-tool');
    if (!tool || !window.LinkumoriRulePipeline) return;
    const $ = id => document.getElementById(id);
    const input = $('ro-input'),
      providerSelect = $('ro-provider'),
      keepReferral = $('ro-referral'),
      message = $('ro-msg'),
      body = $('ro-out'),
      after = $('ro-after');
    const samples = JSON.parse(tool.dataset.samples || '[]');
    let file = null;

    const text = value => document.createTextNode(String(value));
    const cell = (content, className) => {
      const td = document.createElement('td');
      if (className) td.className = className;
      if (content instanceof Node) td.append(content);
      else td.textContent = content;
      return td;
    };
    const code = value => {
      const c = document.createElement('code');
      c.textContent = value;
      return c;
    };

    function setMessage(textContent, kind) {
      message.textContent = textContent;
      message.className = `tool-msg${kind ? ` is-${kind}` : ''}`;
    }

    function parse() {
      file = null;
      providerSelect.textContent = '';
      body.textContent = '';
      after.textContent = '';
      let data;
      try {
        data = JSON.parse(input.value);
      } catch (error) {
        setMessage(`The rule file isn't valid JSON: ${error.message}`, 'err');
        return;
      }
      const keys = Object.keys(data?.providers || {});
      if (!keys.length) {
        setMessage('The file has no providers.', 'err');
        return;
      }
      file = window.LinkumoriRuleFormat.placeByOrder(data);
      for (const key of keys) {
        const option = document.createElement('option');
        option.value = option.textContent = key;
        providerSelect.append(option);
      }
      setMessage('');
      draw();
    }

    function draw() {
      body.textContent = '';
      after.textContent = '';
      const provider = file?.providers?.[providerSelect.value];
      if (!provider) return;
      let entries;
      try {
        entries = window.LinkumoriRulePipeline.entries(provider, !keepReferral.checked);
      } catch (error) {
        setMessage(`This provider can't be read: ${error.message}`, 'err');
        return;
      }
      for (const entry of entries) {
        const tr = document.createElement('tr');
        if (entry.referral) tr.className = 'is-referral';
        const what = document.createElement('span');
        what.append(
          text(`${entry.section}[${entry.index}] `),
          code(entry.rule.id ? entry.rule.id : JSON.stringify(entry.text))
        );
        const notes = [];
        if (entry.replacedIds?.length) notes.push(`also switched by ${entry.replacedIds.join(', ')}`);
        if (entry.rule.replacePattern) notes.push(`rewrites to ${entry.rule.replacePattern}`);
        tr.append(cell(String(entry.position + 1), 'num'), cell(what, 'entry'), cell(notes.join('; '), 'ro-notes'));
        body.append(tr);
      }
      if (!entries.length) {
        const tr = document.createElement('tr');
        const td = cell('No rawRules, rules or referral entries run for this provider.');
        td.colSpan = 3;
        tr.append(td);
        body.append(tr);
      }
      const filters = window.LinkumoriRulePipeline.removeParamEntries(provider).filter(
        entry => !(entry.referral && keepReferral.checked)
      );
      if (filters.length)
        after.textContent = `Then, after all of them: ${filters.length} $removeparam filter${filters.length === 1 ? '' : 's'} (${filters
          .map(entry => entry.text)
          .join(', ')}), guarded by the provider's @@ entries.`;
      simulate();
    }

    // ---- Simulation: a model that applies the sorted entries to a URL ----
    const simForm = $('ro-sim-form'),
      simURL = $('ro-url'),
      simOut = $('ro-sim-out');
    const decode = value => {
      try {
        return decodeURIComponent(value.replace(/\+/g, ' '));
      } catch (_) {
        return value;
      }
    };
    function applyEntry(entry, url, used) {
      const rule = entry.rule;
      if (entry.stage === 0) {
        let regex;
        try {
          regex = new RegExp(entry.text, rule.flags ?? 'gi');
        } catch (_) {
          return url;
        }
        return url.replace(regex, rule.replacePattern ? rule.replacePattern.replace(/§(\d+)§/g, '$$$1') : '');
      }
      let name;
      try {
        name = new RegExp(`^(?:${entry.text})$`, rule.flags ?? 'i');
      } catch (_) {
        return url;
      }
      const hashAt = url.indexOf('#');
      const head = hashAt < 0 ? url : url.slice(0, hashAt);
      const tail = hashAt < 0 ? '' : url.slice(hashAt);
      const queryAt = head.indexOf('?');
      if (queryAt < 0) return url;
      const kept = head
        .slice(queryAt + 1)
        .split('&')
        .map(piece => {
          const equal = piece.indexOf('=');
          const key = decode(equal < 0 ? piece : piece.slice(0, equal));
          if (!piece || !name.test(key)) return piece;
          // A rewrite applies at most once per request.
          if (rule.replacePattern) {
            if (used.has(entry)) return piece;
            used.add(entry);
            return `${piece.slice(0, equal < 0 ? piece.length : equal)}=${encodeURIComponent(
              rule.replacePattern.replace(/§1§/g, decode(equal < 0 ? '' : piece.slice(equal + 1)))
            )}`;
          }
          return null;
        })
        .filter(piece => piece !== null);
      return `${head.slice(0, queryAt)}${kept.length ? `?${kept.join('&')}` : ''}${tail}`;
    }
    function simulate() {
      simOut.textContent = '';
      const provider = file?.providers?.[providerSelect.value];
      const start = simURL.value.trim();
      if (!provider || !start) return;
      if (!/^https?:\/\//i.test(start)) {
        simOut.textContent = 'Type a URL that starts with http:// or https://.';
        return;
      }
      const entries = window.LinkumoriRulePipeline.entries(provider, !keepReferral.checked);
      const list = document.createElement('ol');
      list.className = 'sim-steps';
      const used = new Set();
      let url = start;
      for (let cycle = 1; cycle <= 10; cycle++) {
        const before = url;
        for (const entry of entries) {
          const next = applyEntry(entry, url, used);
          const li = document.createElement('li');
          li.append(text(`Cycle ${cycle}, step ${entry.position + 1}: `), code(entry.rule.id || entry.text));
          if (next !== url) {
            li.className = 'changed';
            const result = document.createElement('span');
            result.className = 'result';
            result.textContent = next;
            li.append(result);
          } else li.append(text(' changes nothing'));
          list.append(li);
          url = next;
        }
        if (url === before) break;
      }
      const end = document.createElement('p');
      end.className = 'tool-msg';
      end.append(text('Result: '), code(url));
      simOut.append(list, end);
    }

    input.addEventListener('input', parse);
    providerSelect.addEventListener('change', draw);
    keepReferral.addEventListener('change', draw);
    simForm.addEventListener('submit', event => {
      event.preventDefault();
      simulate();
    });
    tool.querySelectorAll('[data-sample-index]').forEach(button =>
      button.addEventListener('click', () => {
        const sample = samples[Number(button.dataset.sampleIndex)];
        if (!sample) return;
        input.value = sample.json;
        simURL.value = sample.url || '';
        parse();
      })
    );
    if (samples[0]) {
      input.value = samples[0].json;
      simURL.value = samples[0].url || '';
    }
    parse();
  });
})();
