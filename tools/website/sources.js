/*
 * Linkumori — tools/website/sources.js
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
 * The "Which sources load" explorer on the website's How rules work page.
 * LinkumoriSources.path() follows buildRules() in
 * src/background/linkumori_rule_sources.js branch by branch; the tests
 * compare the two. Change one and the other must follow.
 */
(function (root) {
  'use strict';

  /**
   * The steps a rule load takes for one combination of settings.
   * Returns { steps: [{ text, kind }], state } where state is the add-on's rulesLoadState.
   */
  function path(s) {
    const steps = [];
    const add = (text, kind) => steps.push({ text, kind });
    const builtInLoaded = s.builtIn === 'on' && s.builtInFile === 'readable';
    if (s.builtIn === 'on' && !builtInLoaded) add("The built-in rules file can't be read.", 'warn');

    // Which remote files load: fresh ones, and verified copies for the ones that failed.
    let fresh = 0,
      cached = 0;
    if (s.remote === 'on') {
      if (s.files === 'verified') fresh = 2;
      else if (s.files === 'some') {
        fresh = 1;
        cached = s.cache === 'yes' ? 1 : 0;
      } else cached = s.cache === 'yes' ? 2 : 0;
      if (s.files === 'verified') add('Every remote file and its hash match: the files load.');
      else if (s.files === 'some')
        add(
          s.cache === 'yes'
            ? 'One remote file fails: its last verified copy loads instead, next to the file that passed.'
            : 'One remote file fails and has no verified copy: only the file that passed loads.',
          'warn'
        );
      else
        add(
          s.cache === 'yes'
            ? 'Every remote file fails: their last verified copies load instead.'
            : 'Every remote file fails and none has a verified copy: no remote rules load.',
          'warn'
        );
    }
    const loaded = fresh + cached;
    const patchOnly = loaded > 0 && s.kind === 'patches';
    const overload = s.overload;
    let state;

    if (s.remote === 'on' && loaded > 0) {
      if (patchOnly) {
        add(
          builtInLoaded
            ? 'Every loaded remote file holds only patches: they apply to the built-in rules.'
            : 'Every loaded remote file holds only patches, and no built-in rules loaded for them to patch.',
          builtInLoaded ? '' : 'warn'
        );
        state = builtInLoaded ? 'remote_patch_only_built_in' : 'remote_patch_only_no_built_in';
      } else if (overload === 'off') {
        add(
          'Overload mode is off: the remote providers replace the built-in rules' +
            (builtInLoaded ? ', which are not used.' : '.')
        );
        add('Remote patches apply to the remote rules.');
        state = fresh > 0 ? 'remote_verified' : 'cache_remote_rules_after_remote_failure';
      } else if (overload === 'patch-only') {
        add(
          builtInLoaded
            ? 'Patch mode only: the built-in rules are kept and the remote provider rules are left out.'
            : 'Patch mode only: the remote provider rules are left out, and there are no built-in rules to keep.',
          builtInLoaded ? '' : 'warn'
        );
        add('Remote patches apply to the built-in rules.');
        state = 'remote_built_in_patched';
      } else if (overload === 'merge-only') {
        add(
          builtInLoaded
            ? 'No patch mode + merge: built-in and remote providers merge, built-in first.'
            : 'No patch mode + merge: the remote providers merge with each other; no built-in rules loaded.'
        );
        add('Remote patches are checked but not applied.');
        state = 'remote_built_in_merged';
      } else {
        add(
          builtInLoaded
            ? 'Patch mode + merge: built-in and remote providers merge, built-in first.'
            : 'Patch mode + merge: the remote providers merge with each other; no built-in rules loaded.'
        );
        add('Remote patches apply to the merged rules.');
        state = 'remote_built_in_merged';
      }
    } else if (builtInLoaded) {
      add(s.remote === 'on' ? 'No remote rules loaded, so the built-in rules are used.' : 'The built-in rules load.');
      state = s.remote === 'on' ? 'remote_failed' : 'bundled_rules_loaded';
    } else if (s.builtIn === 'on') {
      add('Nothing else loaded: a small fallback list keeps the most common trackers out.', 'warn');
      state = 'fallback_rules_used';
    } else {
      add('Built-in rules are off and no remote rules loaded.', s.custom === 'yes' ? '' : 'warn');
      state = 'custom_only_no_rules';
    }

    if (s.custom === 'yes') {
      add('Your custom rules go on top: each replaces the provider of the same name, the rest are added.');
      if (state === 'custom_only_no_rules') state = 'custom_only_loaded';
    }
    const runs =
      state === 'custom_only_no_rules'
        ? 'No rules run until you add custom rules.'
        : 'Switched-off rules are left out, and the result cleans every request.';
    add(runs, 'result');
    return { steps, state };
  }

  root.LinkumoriSources = Object.freeze({ path });
  if (typeof document === 'undefined') return;

  document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('sources-explorer');
    if (!form) return;
    const list = document.getElementById('sources-path');
    const value = name => form.querySelector(`input[name="${name}"]:checked`)?.value;
    const enable = (name, on) =>
      form.querySelectorAll(`input[name="${name}"]`).forEach(input => {
        input.disabled = !on;
      });
    const draw = () => {
      const settings = {
        builtIn: value('builtIn'),
        builtInFile: value('builtInFile'),
        remote: value('remote'),
        files: value('files'),
        cache: value('cache'),
        kind: value('kind'),
        overload: value('overload'),
        custom: value('custom')
      };
      enable('builtInFile', settings.builtIn === 'on');
      for (const name of ['files', 'cache', 'kind', 'overload']) enable(name, settings.remote === 'on');
      enable('cache', settings.remote === 'on' && settings.files !== 'verified');
      const { steps } = path(settings);
      list.textContent = '';
      for (const step of steps) {
        const li = document.createElement('li');
        li.textContent = step.text;
        if (step.kind) li.className = step.kind;
        list.append(li);
      }
    };
    form.addEventListener('change', draw);
    form.addEventListener('submit', event => event.preventDefault());
    form.hidden = false;
    draw();
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
