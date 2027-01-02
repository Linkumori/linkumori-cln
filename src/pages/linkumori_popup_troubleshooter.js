/*
 * Linkumori — src/pages/linkumori_popup_troubleshooter.js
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
 * The popup's tab troubleshooter: recording, findings grouped by rule,
 * failed requests, the "did Linkumori break this page?" check, the rule
 * search, and export.
 */
(function () {
  'use strict';

  const say = (key, ...values) => globalThis.LinkumoriPageUtils.translate(key, values);

  const GROUP_LIMIT = 60;
  const URLS_SHOWN_PER_GROUP = 10;
  const byId = id => document.getElementById(id);

  const isStaleBackground = error =>
    /Unsupported background operation|is not allowed|not found or not callable/.test(String(error || ''));

  // Calls the background; an error from an older background becomes one asking for a reload.
  async function backgroundCall(name, values = []) {
    try {
      return await globalThis.LinkumoriBackground.call(name, ...values);
    } catch (error) {
      if (!isStaleBackground(error?.message)) throw error;
      const stale = new Error(say('troubleshooter_diag_outdated_text'));
      stale.outdatedBackground = true;
      throw stale;
    }
  }

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  let lastPressed = null;

  function pushButton(label, className, onPress) {
    const node = make('button', className, label);
    node.type = 'button';
    if (onPress)
      node.addEventListener('click', event => {
        lastPressed = node;
        return onPress(event);
      });
    return node;
  }

  // A URL that expands to show all of itself when clicked or activated with the keyboard.
  function foldingUrl(url, className = 'diagnose-url') {
    const node = make('code', className, url);
    node.title = url;
    node.tabIndex = 0;
    node.setAttribute('role', 'button');
    node.setAttribute('aria-expanded', 'false');
    const flip = () => node.setAttribute('aria-expanded', String(node.classList.toggle('expanded')));
    node.addEventListener('click', () => {
      if (!(window.getSelection && String(window.getSelection()))) flip();
    });
    node.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      flip();
    });
    return node;
  }

  function clock(ms) {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    const two = n => String(n).padStart(2, '0');
    return `${two(Math.floor(seconds / 60))}:${two(seconds % 60)}`;
  }

  const withoutFragment = url => String(url || '').split('#')[0];

  // Short phrases saying how a rule changed a URL.
  function changeNotes(before, after) {
    if (!after || before === after) return [say('troubleshooter_change_blocked')];
    let from;
    let to;
    try {
      from = new URL(before);
      to = new URL(after);
    } catch (_) {
      return [say('troubleshooter_change_other')];
    }
    if (from.host !== to.host || from.protocol !== to.protocol) return [say('troubleshooter_change_redirect', to.host)];
    const fromNames = [...new Set(from.searchParams.keys())];
    const toNames = [...new Set(to.searchParams.keys())];
    const valuesOf = (url, name) => url.searchParams.getAll(name).join('\u0000');
    const dropped = fromNames.filter(name => !to.searchParams.has(name));
    const altered = fromNames.filter(name => to.searchParams.has(name) && valuesOf(from, name) !== valuesOf(to, name));
    const introduced = toNames.filter(name => !from.searchParams.has(name));
    const notes = [];
    if (dropped.length) notes.push(say('troubleshooter_change_removed', dropped.join(', ')));
    if (altered.length) notes.push(say('troubleshooter_change_changed', altered.join(', ')));
    if (introduced.length) notes.push(say('troubleshooter_change_added', introduced.join(', ')));
    if (from.pathname !== to.pathname) notes.push(say('troubleshooter_change_path'));
    if (from.hash !== to.hash) notes.push(say('troubleshooter_change_fragment'));
    return notes.length ? notes : [say('troubleshooter_change_other')];
  }

  let loadRound = 0;
  let ticker = null;
  let tickCount = 0;
  let recording = null;
  let shownData = null;
  let searchDelay = null;
  const PAGE_TRACE_TTL = 60000;
  let pageTrace = null;

  function stopTicker() {
    if (ticker) clearInterval(ticker);
    ticker = null;
    recording = null;
    const timer = byId('diagnose-timer');
    if (timer) timer.hidden = true;
  }

  function showTimer() {
    const timer = byId('diagnose-timer');
    if (!timer || !recording) return;
    const now = Date.now();
    timer.textContent = say('troubleshooter_timer', clock(now - recording.startedAt), clock(recording.expiresAt - now));
    timer.title = new Date(recording.startedAt).toLocaleTimeString();
    timer.hidden = false;
  }

  // Every second: update the timer; every third second: look for new captures.
  async function tick() {
    const watched = recording;
    const panel = byId('troubleshooter-panel');
    if (!watched || !panel || panel.hidden) {
      stopTicker();
      return;
    }
    showTimer();
    if (Date.now() >= watched.expiresAt) {
      stopTicker();
      reload({ quiet: true });
      return;
    }
    tickCount = (tickCount + 1) % 3;
    if (tickCount !== 0) return;
    try {
      const latest = await backgroundCall('tabRecording', [watched.tabId]);
      if (!latest || recording !== watched) return;
      const total = (latest.entries || []).length + (latest.failures || []).length;
      if (latest.active && total === watched.count) return;
      watched.count = total;
      reload({ quiet: true });
    } catch (_) {}
  }

  function startTicker(capture, tabId) {
    recording = {
      tabId,
      startedAt: capture.startedAt,
      expiresAt: capture.expiresAt,
      count: capture.entries.length + capture.failures.length
    };
    showTimer();
    if (ticker) return;
    tickCount = 0;
    ticker = setInterval(tick, 1000);
  }

  async function currentTab() {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    return tab && typeof tab.id === 'number' ? tab : null;
  }

  const isWebPage = url => /^https?:\/\//i.test(url || '');
  const REDIRECTING_LISTS = ['redirections', 'paramRedirects'];

  function kindOf(entry) {
    if (entry?.logCategory === 'feature') return 'protection';
    return REDIRECTING_LISTS.includes(entry?.matchedRuleSection) ? 'redirects' : 'url-rules';
  }

  function finding(pageUrl, from, source, fields) {
    return {
      pageUrl,
      resourceUrl: from.resourceUrl,
      after: from.after || '',
      rule: from.rule || say('troubleshooter_unknown_rule'),
      providerName: from.providerName || '',
      requestType: from.requestType,
      matchedRuleSection: from.matchedRuleSection || '',
      patternType: from.patternType || '',
      patternValue: from.patternValue || '',
      matchedRuleId: from.matchedRuleId || null,
      matchedRuleDisableId: from.matchedRuleDisableId || from.matchedRuleId || null,
      category: fields.category,
      source
    };
  }

  // One finding per URL change, from the recording and from re-checking the page URL.
  function collectFindings(tab, capture, trace) {
    const all = capture.entries.map(entry =>
      finding(
        tab.url,
        {
          ...entry,
          resourceUrl: entry.resourceURL || entry.before || entry.url || tab.url,
          requestType: entry.requestType || ''
        },
        'observed',
        { category: kindOf(entry) }
      )
    );
    if (trace?.success && Array.isArray(trace.steps))
      trace.steps.forEach(step =>
        all.push(
          finding(
            tab.url,
            { ...step, resourceUrl: step.before || tab.url, rule: step.matchedRule, requestType: 'main_frame' },
            'page',
            {
              category:
                step.action === 'redirect' || REDIRECTING_LISTS.includes(step.matchedRuleSection)
                  ? 'redirects'
                  : 'url-rules'
            }
          )
        )
      );

    const failureAt = new Map();
    for (const failure of capture.failures) {
      const url = withoutFragment(failure.url);
      if (!failureAt.has(url)) failureAt.set(url, failure);
    }
    const linked = new Set();
    const keys = new Set();
    const findings = [];
    for (const item of all) {
      const key = [item.source, item.matchedRuleId || item.rule, item.resourceUrl, item.after].join('\u0000');
      if (keys.has(key)) continue;
      keys.add(key);
      const failure = item.after && item.after !== item.resourceUrl ? failureAt.get(withoutFragment(item.after)) : null;
      if (failure) {
        item.failure = failure;
        linked.add(failure);
      }
      item.changes = changeNotes(item.resourceUrl, item.after);
      findings.push(item);
    }
    return { findings, linkedFailures: linked.size };
  }

  const failedFirstThenBusiest = (a, b) => (b.failed > 0) - (a.failed > 0) || b.hits.length - a.hits.length;

  function newGroup(key, item) {
    return {
      key,
      rule: item.rule,
      providerName: item.providerName,
      category: item.category,
      matchedRuleId: item.matchedRuleId,
      identity:
        item.category === 'protection'
          ? null
          : {
              runtimeRuleId: item.matchedRuleId || '',
              disableId: item.matchedRuleDisableId || '',
              ruleId: item.rule || '',
              providerName: item.providerName || '',
              section: item.matchedRuleSection || '',
              patternType: item.patternType || '',
              patternValue: item.patternValue || ''
            },
      hits: [],
      sources: new Set(),
      requestTypes: new Set(),
      changes: new Set(),
      failed: 0
    };
  }

  function groupByRule(findings) {
    const groups = new Map();
    for (const item of findings) {
      const key = [item.matchedRuleId || item.matchedRuleDisableId || item.rule, item.providerName, item.category].join(
        '\u0000'
      );
      if (!groups.has(key)) groups.set(key, newGroup(key, item));
      const group = groups.get(key);
      const identity = group.identity;
      // Prefer the id that switches off one exact pattern over the whole rule's id.
      if (
        identity &&
        item.matchedRuleDisableId &&
        item.matchedRuleDisableId !== item.matchedRuleId &&
        identity.disableId === identity.runtimeRuleId
      ) {
        identity.disableId = item.matchedRuleDisableId;
        identity.patternType = item.patternType || identity.patternType;
        identity.patternValue = item.patternValue || identity.patternValue;
      }
      group.hits.push(item);
      group.sources.add(item.source);
      if (item.requestType) group.requestTypes.add(item.requestType);
      item.changes.forEach(change => group.changes.add(change));
      if (item.failure) group.failed++;
    }
    return [...groups.values()].sort(failedFirstThenBusiest);
  }

  // Groups that turn out to be the same runtime rule are folded into the first one.
  function foldSameRule(groups) {
    const first = new Map();
    const kept = [];
    for (const group of groups) {
      const state = group.ruleState;
      const key = state?.available && state.runtimeRuleId ? `${group.category}\u0000${state.runtimeRuleId}` : null;
      const into = key ? first.get(key) : null;
      if (!into) {
        if (key) first.set(key, group);
        kept.push(group);
        continue;
      }
      group.hits.forEach(hit => into.hits.push(hit));
      group.sources.forEach(source => into.sources.add(source));
      group.requestTypes.forEach(type => into.requestTypes.add(type));
      group.changes.forEach(change => into.changes.add(change));
      into.failed += group.failed;
      if (
        into.identity &&
        group.identity &&
        into.identity.disableId === into.identity.runtimeRuleId &&
        group.identity.disableId &&
        group.identity.disableId !== group.identity.runtimeRuleId
      ) {
        into.identity = group.identity;
        into.ruleState = group.ruleState;
      }
    }
    return kept.sort(failedFirstThenBusiest);
  }

  async function fetchRuleStates(groups) {
    const asked = new Map();
    await Promise.all(
      groups.map(async group => {
        if (!group.identity) return;
        const key = JSON.stringify(group.identity);
        if (!asked.has(key))
          asked.set(
            key,
            backgroundCall('ruleSwitchState', [group.identity]).catch(() => null)
          );
        group.ruleState = (await asked.get(key)) || null;
      })
    );
  }

  // The page URL's own trace is reused for a minute unless a fresh one is asked for.
  function tracePage(tab, fresh) {
    if (!fresh && pageTrace && pageTrace.url === tab.url && Date.now() - pageTrace.at < PAGE_TRACE_TTL)
      return Promise.resolve(pageTrace.result);
    return backgroundCall('tryRulesOnUrl', [
      tab.url,
      '',
      { type: 'main_frame', method: 'GET', tabId: tab.id, frameId: 0 }
    ])
      .then(result => {
        pageTrace = { url: tab.url, at: Date.now(), result };
        return result;
      })
      .catch(() => null);
  }

  function statusFor(capture, webPage) {
    const count = capture.entries.length;
    if (capture.storedInSession === false) return say('troubleshooter_status_not_saved', count);
    if (capture.active) return say('troubleshooter_status_active', count);
    if (capture.startedAt) return say('troubleshooter_status_stopped', count);
    return say(webPage ? 'troubleshooter_status_off' : 'troubleshooter_status_not_web');
  }

  async function reload(options = {}) {
    const round = ++loadRound;
    const outdated = () => round !== loadRound;
    const status = byId('diagnose-state');
    if (!status) return;
    if (options.quiet !== true) status.textContent = say('status_loading');
    try {
      const tab = await currentTab();
      if (outdated()) return;
      if (!tab || !tab.url) {
        status.textContent = say('troubleshooter_status_no_tab');
        byId('diagnose-page').replaceChildren();
        stopTicker();
        shownData = null;
        draw();
        return;
      }
      const webPage = isWebPage(tab.url);
      const [recorded, trace, diagnosis] = await Promise.all([
        backgroundCall('tabRecording', [tab.id]).catch(() => null),
        webPage ? tracePage(tab, options.fresh) : Promise.resolve(null),
        backgroundCall('diagnosisFor', [tab.id]).catch(error => (error?.outdatedBackground ? { outdated: true } : null))
      ]);
      if (outdated()) return;

      const capture = recorded || { active: false, entries: [] };
      if (!Array.isArray(capture.entries)) capture.entries = [];
      if (!Array.isArray(capture.failures)) capture.failures = [];
      const { findings, linkedFailures } = collectFindings(tab, capture, trace);
      let groups = groupByRule(findings);
      if (diagnosis?.phase === 'found' && diagnosis.culprit?.identity)
        diagnosis.culpritState =
          (await backgroundCall('ruleSwitchState', [diagnosis.culprit.identity]).catch(() => null)) || null;
      await fetchRuleStates(groups.slice(0, GROUP_LIMIT * 2));
      if (outdated()) return;
      groups = foldSameRule(groups);

      const phase = diagnosis?.phase || 'idle';
      let ruleCount = null;
      if (webPage && (phase === 'idle' || phase === 'checked')) {
        const list = suspects({ groups });
        if (!list.length) ruleCount = 0;
        else {
          const answer = await backgroundCall('countHuntableRules', [list.map(group => group.identity)]).catch(
            () => null
          );
          if (Number.isInteger(answer?.count)) ruleCount = answer.count;
        }
        if (outdated()) return;
      }
      let newSuspects = [];
      let newSuspectCount = 0;
      if (webPage && phase === 'found') {
        newSuspects = suspects({ groups }).map(group => group.identity);
        if (newSuspects.length) {
          const answer = await backgroundCall('countNewHuntRules', [tab.id, newSuspects]).catch(() => null);
          if (Number.isInteger(answer?.count)) newSuspectCount = answer.count;
        }
        if (outdated()) return;
      }

      shownData = {
        ruleCount,
        newSuspects,
        newSuspectCount,
        tab,
        webPage,
        capture,
        groups,
        findings,
        linkedFailures,
        diagnosis: diagnosis?.outdated ? { phase: 'outdated' } : diagnosis || { phase: 'idle' }
      };
      if (capture.active && Number.isFinite(capture.startedAt) && Number.isFinite(capture.expiresAt))
        startTicker(capture, tab.id);
      else stopTicker();
      status.textContent = statusFor(capture, webPage);
      draw();
    } catch (_) {
      if (!outdated()) status.textContent = say('troubleshooter_status_read_failed');
    }
  }

  function drawToolbar(data) {
    const page = byId('diagnose-page');
    if (page)
      page.replaceChildren(
        ...(data
          ? [
              make('span', 'troubleshooter-page-label', say('troubleshooter_page')),
              foldingUrl(data.tab.url, 'troubleshooter-page-url')
            ]
          : [])
      );
    const active = !!data?.capture?.active;
    const start = byId('troubleshooter-scan');
    if (start) {
      start.disabled = active || !data?.webPage;
      start.textContent = say(active ? 'troubleshooter_recording' : 'troubleshooter_start');
    }
    const stop = byId('troubleshooter-stop');
    if (stop) {
      stop.hidden = !active;
      stop.disabled = false;
    }
    const anything = !!(data && (data.findings.length || data.capture.failures.length));
    for (const id of ['troubleshooter-copy', 'troubleshooter-export']) {
      const node = byId(id);
      if (node) node.disabled = !anything;
    }
    const clear = byId('troubleshooter-clear');
    if (clear) {
      const phase = data?.diagnosis?.phase || 'idle';
      const somethingToClear =
        anything || data?.capture?.startedAt || ['found', 'not-found', 'checked'].includes(phase);
      clear.disabled = !somethingToClear || phase === 'bisect' || phase === 'paused';
    }
  }

  function drawFailures(data) {
    const box = byId('diagnose-failures');
    if (!box) return;
    const failures = data?.capture?.failures || [];
    box.hidden = !failures.length;
    if (box.hidden) return;
    const list = make('div', 'troubleshooter-failure-list');
    for (const failure of failures.slice(-20).reverse()) {
      const item = make('div', 'troubleshooter-failure');
      item.append(
        make('p', '', [failure.reason, failure.requestType].filter(Boolean).join(' · ')),
        foldingUrl(failure.url)
      );
      list.appendChild(item);
    }
    const open = box.open;
    box.replaceChildren(
      make('summary', '', say('troubleshooter_failures_summary', failures.length, data.linkedFailures)),
      list
    );
    box.open = open;
  }

  function option(value, text) {
    const node = make('option', '', text);
    node.value = value;
    return node;
  }

  function drawTypeChoices(data) {
    const select = byId('troubleshooter-type-filter');
    if (!select) return;
    const types = [...new Set((data?.findings || []).map(item => item.requestType).filter(Boolean))].sort();
    const chosen = select.value;
    select.replaceChildren(option('all', say('troubleshooter_type_all')), ...types.map(type => option(type, type)));
    select.value = types.includes(chosen) ? chosen : 'all';
  }

  function passesFilters(group, category, type, words) {
    if (category !== 'all' && group.category !== category) return false;
    if (type !== 'all' && !group.requestTypes.has(type)) return false;
    if (!words) return true;
    return [
      group.rule,
      group.providerName,
      group.matchedRuleId,
      ...group.changes,
      ...group.hits.flatMap(hit => [hit.resourceUrl, hit.after])
    ]
      .join('\n')
      .toLowerCase()
      .includes(words);
  }

  // The on/off button for a rule; every button for the same rule changes together.
  function addRuleSwitch(group, row, status) {
    const state = group.ruleState;
    const key = JSON.stringify(group.identity);
    const sameRule = () =>
      [...document.querySelectorAll('[data-rule-toggle-key]')].filter(n => n.dataset.ruleToggleKey === key);
    const control = pushButton('', 'troubleshooter-rule-action');
    control.dataset.ruleToggleKey = key;
    const show = (node, on) => {
      node.textContent = say(on ? 'logger_rule_disable' : 'logger_rule_enable');
      node.classList.toggle('troubleshooter-rule-disable', on);
      node.classList.toggle('troubleshooter-rule-enable', !on);
      node.setAttribute(
        'aria-label',
        say(on ? 'troubleshooter_disable_rule_aria' : 'troubleshooter_enable_rule_aria', group.rule)
      );
    };
    show(control, state.enabled);
    control.addEventListener('click', async () => {
      const wanted = !state.enabled;
      control.disabled = true;
      control.textContent = say('status_saving');
      try {
        const answer = await backgroundCall('setRuleSwitch', [group.identity, wanted]);
        if (!answer?.success) throw new Error(answer?.error || say('logger_rule_failed'));
        state.enabled = answer.enabled;
        state.disabled = answer.disabled;
        sameRule().forEach(node => show(node, state.enabled));
        status.textContent = say(
          state.enabled ? 'troubleshooter_status_rule_changed_on' : 'troubleshooter_status_rule_changed_off'
        );
      } catch (error) {
        show(control, !wanted);
        status.textContent = error?.message || say('logger_rule_failed');
      } finally {
        sameRule().forEach(node => (node.disabled = false));
      }
    });
    row.appendChild(control);
  }

  const CATEGORY_TEXT = {
    redirects: 'troubleshooter_category_redirects',
    protection: 'troubleshooter_category_protection'
  };

  function adviceKey(group, diagnosis) {
    const state = group.ruleState;
    const hunting = diagnosis.phase === 'bisect';
    if (hunting && state?.runtimeRuleId && (diagnosis.testingRuleIds || []).includes(state.runtimeRuleId))
      return 'troubleshooter_advice_in_search';
    if (hunting && state?.available) return 'troubleshooter_advice_search_running';
    if (state?.available) return state.enabled ? 'troubleshooter_advice_enabled' : 'troubleshooter_advice_disabled';
    return group.category === 'protection' ? 'troubleshooter_advice_protection' : 'troubleshooter_advice_review';
  }

  function groupCard(group, status) {
    const card = make('article', 'troubleshooter-card');
    card.dataset.groupKey = group.key;
    if (group.failed) card.classList.add('troubleshooter-card-failed');

    const top = make('div', 'troubleshooter-card-header');
    top.append(
      make('strong', '', group.rule),
      make('span', 'troubleshooter-badge', say('troubleshooter_hits', group.hits.length))
    );
    if (group.failed)
      top.appendChild(
        make(
          'span',
          'troubleshooter-badge troubleshooter-badge-failed',
          say('troubleshooter_failed_badge', group.failed)
        )
      );
    card.appendChild(top);

    const sources = [...group.sources].map(source =>
      say(source === 'page' ? 'troubleshooter_source_page' : 'troubleshooter_source_observed')
    );
    const facts = [
      say(CATEGORY_TEXT[group.category] || 'troubleshooter_category_url_rules'),
      group.providerName,
      ...sources,
      ...group.requestTypes
    ];
    card.appendChild(make('p', '', facts.filter(Boolean).join(' · ')));

    const ruleId = group.ruleState?.ruleId || group.matchedRuleId;
    const idText = ruleId
      ? say('troubleshooter_rule_id', ruleId)
      : say(group.category === 'protection' ? 'troubleshooter_rule_id_protection' : 'troubleshooter_rule_id_missing');
    card.appendChild(make('p', '', idText));
    if (group.changes.size)
      card.appendChild(
        make('p', 'troubleshooter-changes', say('troubleshooter_changes', [...group.changes].join('; ')))
      );

    const urls = make('details', 'troubleshooter-hits');
    urls.appendChild(make('summary', '', say('troubleshooter_affected_urls', group.hits.length)));
    for (const hit of group.hits.slice(0, URLS_SHOWN_PER_GROUP)) {
      const item = make('div', 'troubleshooter-hit');
      item.appendChild(foldingUrl(hit.resourceUrl));
      if (hit.after && hit.after !== hit.resourceUrl)
        item.append(make('p', '', say('troubleshooter_after')), foldingUrl(hit.after));
      if (hit.failure)
        item.appendChild(
          make('p', 'troubleshooter-hit-failed', say('troubleshooter_failed_after', hit.failure.reason))
        );
      urls.appendChild(item);
    }
    if (group.hits.length > URLS_SHOWN_PER_GROUP)
      urls.appendChild(make('p', '', say('troubleshooter_more_urls', group.hits.length - URLS_SHOWN_PER_GROUP)));
    urls.open = group.hits.length === 1 || group.failed > 0;
    card.appendChild(urls);

    const diagnosis = shownData?.diagnosis || {};
    card.appendChild(make('p', '', say(adviceKey(group, diagnosis))));

    const row = make('div', 'troubleshooter-card-actions');
    const example = group.hits[0];
    row.appendChild(
      pushButton(say('logger_report_rule'), '', () => {
        reportIssue(example.pageUrl, example.resourceUrl, group.rule, group.providerName, groupSummary(group)).catch(
          () => {
            status.textContent = say('troubleshooter_status_report_failed');
          }
        );
      })
    );
    if (group.ruleState?.available) {
      if (diagnosis.phase !== 'bisect') addRuleSwitch(group, row, status);
    } else if (group.category !== 'protection') {
      card.appendChild(make('p', '', say('troubleshooter_rule_unresolved')));
    }
    card.appendChild(row);
    return card;
  }

  function draw() {
    const data = shownData;
    const status = byId('diagnose-state');
    const results = byId('troubleshooter-results');
    drawToolbar(data);
    drawDiagnosis(data);
    drawFailures(data);
    drawTypeChoices(data);
    if (!results) return;
    if (!data) {
      results.replaceChildren();
      return;
    }
    const cards = document.createDocumentFragment();
    const note = text => cards.appendChild(make('p', 'troubleshooter-empty', text));
    if (!data.groups.length) note(say(data.webPage ? 'troubleshooter_empty_web' : 'troubleshooter_status_not_web'));
    else {
      const category = byId('troubleshooter-category-filter')?.value || 'all';
      const type = byId('troubleshooter-type-filter')?.value || 'all';
      const words = (byId('diagnose-find')?.value || '').trim().toLowerCase();
      const shown = data.groups.filter(group => passesFilters(group, category, type, words));
      if (!shown.length) note(say('troubleshooter_empty_filtered'));
      shown.slice(0, GROUP_LIMIT).forEach(group => cards.appendChild(groupCard(group, status)));
      if (shown.length > GROUP_LIMIT) note(say('troubleshooter_showing_first', GROUP_LIMIT));
    }
    // Cards whose URL list was open stay open.
    const open = new Set(
      [...results.querySelectorAll('.troubleshooter-card')]
        .filter(card => card.querySelector('details')?.open)
        .map(card => card.dataset.groupKey)
    );
    cards.querySelectorAll('.troubleshooter-card').forEach(card => {
      if (open.has(card.dataset.groupKey)) card.querySelector('details').open = true;
    });
    results.replaceChildren(cards);
  }

  // Rules that are on and can be switched off, one per runtime rule.
  function suspects(data) {
    const seen = new Set();
    return (data?.groups || []).filter(group => {
      const state = group.ruleState;
      if (!group.identity || !state?.available || !state.enabled) return false;
      const key = state.runtimeRuleId || state.toggleId || JSON.stringify(group.identity);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  const huntable = data => (data?.ruleCount === 0 ? [] : suspects(data));
  const huntSize = (data, list) => (Number.isInteger(data?.ruleCount) ? data.ruleCount : list.length);

  const statusLine = text => {
    byId('diagnose-state').textContent = text;
  };

  // Runs one step of the "did Linkumori break this page?" check, then reloads the
  // tab when `reloadTab` is true or returns true for the new diagnosis.
  async function diagnosisStep(name, values, reloadTab) {
    const status = byId('diagnose-state');
    const box = byId('diagnose-diagnosis');
    const setButtons = off => box?.querySelectorAll('button').forEach(node => (node.disabled = off));
    setButtons(true);
    if (lastPressed && box?.contains(lastPressed)) lastPressed.textContent = say('status_working');
    try {
      const tab = await currentTab();
      if (!tab) throw new Error(say('troubleshooter_status_no_tab'));
      const answer = await backgroundCall(name, [tab.id, ...values]);
      if (!answer?.success) throw new Error(answer?.error || say('troubleshooter_error_unknown'));
      if (reloadTab === true || (typeof reloadTab === 'function' && reloadTab(answer.diagnosis)))
        await browser.tabs.reload(tab.id);
      await reload({ quiet: true });
    } catch (error) {
      if (status)
        status.textContent = error?.outdatedBackground
          ? error.message
          : say('troubleshooter_diag_failed', error?.message || '');
      setButtons(false);
    }
  }

  function showDiagnosis(title, text, buttons, tone, extra = null) {
    const box = byId('diagnose-diagnosis');
    if (!box) return;
    box.className = tone ? `diagnose-diagnosis troubleshooter-diagnosis-${tone}` : 'diagnose-diagnosis';
    const row = make('div', 'troubleshooter-diagnosis-actions');
    row.append(...buttons.filter(Boolean));
    box.replaceChildren(...[make('strong', '', title), make('p', '', text), extra, row].filter(Boolean));
    box.hidden = false;
  }

  const RULES_LISTED = 8;

  function rulesUnderTest(rules) {
    if (!Array.isArray(rules) || !rules.length) return null;
    const wrap = make('div', 'troubleshooter-testing');
    wrap.appendChild(make('p', 'troubleshooter-testing-label', say('troubleshooter_diag_testing_rules')));
    const list = make('ul', 'troubleshooter-testing-list');
    for (const rule of rules.slice(0, RULES_LISTED)) {
      const item = make('li');
      item.appendChild(make('code', '', rule.label));
      if (rule.providerName) item.appendChild(make('span', '', ` (${rule.providerName})`));
      list.appendChild(item);
    }
    wrap.appendChild(list);
    if (rules.length > RULES_LISTED)
      wrap.appendChild(
        make('p', 'troubleshooter-testing-label', say('troubleshooter_more_urls', rules.length - RULES_LISTED))
      );
    return wrap;
  }

  function hostOf(url) {
    try {
      return new URL(url).hostname;
    } catch (_) {
      return '';
    }
  }

  // Runs a diagnosis step, then puts a message in the status line.
  const stepThenSay =
    (name, values, reloadTab, key, ...extra) =>
    async () => {
      await diagnosisStep(name, values, reloadTab);
      statusLine(say(key, ...extra));
    };

  // Switches a rule; returns false (and re-enables the button) if that failed.
  async function switchRule(identity, on, node) {
    node.disabled = true;
    try {
      const answer = await backgroundCall('setRuleSwitch', [identity, on]);
      if (!answer?.success) throw new Error(answer?.error || '');
      return true;
    } catch (error) {
      statusLine(error?.message || say('logger_rule_failed'));
      node.disabled = false;
      return false;
    }
  }

  function drawFound(data, diagnosis, finish) {
    const culprit = diagnosis.culprit || {};
    const label = culprit.label || culprit.ruleId || '';
    const provider = culprit.providerName ? say('troubleshooter_diag_found_provider', culprit.providerName) : '';
    const left = (diagnosis.remaining || 0) + (data.newSuspectCount || 0);
    const next = data.newSuspects || [];
    const question = () => (left > 0 ? make('p', '', say('troubleshooter_diag_continue_question', left)) : null);
    const report = pushButton(say('logger_report_rule'), '', () => {
      const where = culprit.providerName ? ` (${culprit.providerName})` : '';
      reportIssue(
        data.tab.url,
        '',
        label,
        culprit.providerName || '',
        `Troubleshooter: the page works with cleaning paused, and the rule search points to rule ${label}${where}.`
      ).catch(() => statusLine(say('troubleshooter_status_report_failed')));
    });
    const testNext = key =>
      pushButton(
        say(key, left),
        '',
        stepThenSay('resumeRuleHunt', [next], true, 'troubleshooter_diag_skip_next_done', label)
      );

    if (!(diagnosis.culpritState?.available && diagnosis.culpritState.enabled === false)) {
      const switchOff = pushButton(
        say('logger_rule_disable'),
        'troubleshooter-rule-action troubleshooter-rule-disable',
        async event => {
          const node = event.currentTarget;
          if (!(await switchRule(culprit.identity, false, node))) return;
          try {
            await reload({ quiet: true });
            statusLine(say('troubleshooter_diag_culprit_disabled'));
          } catch (error) {
            statusLine(error?.message || say('logger_rule_failed'));
            node.disabled = false;
          }
        }
      );
      showDiagnosis(
        say('troubleshooter_diag_off_title'),
        say('troubleshooter_diag_found_text', label, provider),
        [
          switchOff,
          left > 0 ? testNext('troubleshooter_diag_test_next') : null,
          report,
          finish,
          pushButton(say('button_clear'), 'diagnose-back', () => clearAll())
        ],
        'warning',
        question()
      );
      return;
    }

    // The culprit is already off.
    const reloadTab = pushButton(say('troubleshooter_diag_reload_tab'), 'diagnose-back', async () => {
      try {
        await browser.tabs.reload(data.tab.id);
      } catch (_) {}
    });
    const keepOff = pushButton(
      say('troubleshooter_diag_keep_off'),
      'troubleshooter-primary',
      stepThenSay('endDiagnosis', [], false, 'troubleshooter_diag_kept_off', label)
    );
    const skip =
      left > 0
        ? testNext('troubleshooter_diag_skip_next')
        : pushButton(say('troubleshooter_diag_skip_found'), '', async event => {
            if (!(await switchRule(culprit.identity, true, event.currentTarget))) return;
            await diagnosisStep('endDiagnosis', [], true);
            statusLine(say('troubleshooter_diag_skipped'));
          });
    const keepOffAndNext =
      left > 0
        ? pushButton(
            say('troubleshooter_diag_keep_off_next', left),
            '',
            stepThenSay('resumeRuleHunt', [next, true], true, 'troubleshooter_diag_kept_off_next_done', label)
          )
        : null;
    showDiagnosis(
      say('troubleshooter_diag_off_title'),
      say('troubleshooter_diag_off_text', label, provider),
      [
        keepOff,
        keepOffAndNext,
        skip,
        reloadTab,
        report,
        pushButton(say('button_clear'), 'diagnose-back', () => clearAll(label))
      ],
      'ok',
      question()
    );
  }

  function drawIdle(data, host, huntReload) {
    const startRecording = async () => {
      const answer = await backgroundCall('beginTabRecording', [data.tab.id]);
      if (!answer?.success) throw new Error(answer?.error || say('troubleshooter_status_start_failed'));
    };
    const recordingOn = async () => {
      if (data.capture?.active) return true;
      try {
        await startRecording();
        return true;
      } catch (error) {
        statusLine(error?.message || say('troubleshooter_status_start_failed'));
        return false;
      }
    };
    const recordAfresh = async event => {
      const node = event.currentTarget;
      node.disabled = true;
      try {
        await startRecording();
      } catch (error) {
        statusLine(error?.message || say('troubleshooter_status_start_failed'));
        node.disabled = false;
        return;
      }
      pageTrace = null;
      try {
        await browser.tabs.reload(data.tab.id);
      } catch (_) {}
      await reload({ quiet: true });
      statusLine(say('troubleshooter_diag_recorded_fresh'));
    };
    const list = huntable(data);
    const find = list.length
      ? pushButton(say('troubleshooter_diag_find_button', huntSize(data, list)), 'troubleshooter-primary', () =>
          diagnosisStep('beginRuleHunt', [list.map(group => group.identity)], huntReload)
        )
      : pushButton(say('troubleshooter_diag_find_record'), 'troubleshooter-primary', recordAfresh);
    const again = list.length ? pushButton(say('troubleshooter_diag_record_again'), '', recordAfresh) : null;
    const pauseTest = pushButton(say('troubleshooter_diag_idle_button'), '', async () => {
      if (await recordingOn()) await diagnosisStep('beginPauseTest', [host], true);
    });
    const waitingForRules = !list.length && data.capture?.active;
    if (waitingForRules) find.disabled = true;
    showDiagnosis(
      say('troubleshooter_diag_idle_title'),
      say(waitingForRules ? 'troubleshooter_diag_idle_recording' : 'troubleshooter_diag_idle_text'),
      [find, again, pauseTest]
    );
  }

  function notFoundText(diagnosis) {
    if (diagnosis.keptOff) return say('troubleshooter_diag_not_found_kept', diagnosis.keptOff);
    if (diagnosis.passed) return say('troubleshooter_diag_not_found_passed', diagnosis.passed);
    if (diagnosis.skipped) return say('troubleshooter_diag_not_found_skipped', diagnosis.skipped);
    return say('troubleshooter_diag_not_found_text');
  }

  function drawDiagnosis(data) {
    const box = byId('diagnose-diagnosis');
    if (!box) return;
    if (!data || !data.webPage) {
      box.hidden = true;
      return;
    }
    const diagnosis = data.diagnosis || { phase: 'idle' };
    const host = hostOf(data.tab.url);
    const huntReload = after => after?.phase === 'bisect';
    const stop = pushButton(say('button_cancel'), 'diagnose-back', () => diagnosisStep('endDiagnosis', [], true));
    const finish = pushButton(say('troubleshooter_diag_done'), 'diagnose-back', () =>
      diagnosisStep('endDiagnosis', [], false)
    );
    const answerPause = works => () => diagnosisStep('reportPauseTest', [works], true);
    const answerHunt = fixed => () => diagnosisStep('reportRuleHunt', [fixed], true);

    switch (diagnosis.phase) {
      case 'outdated':
        showDiagnosis(
          say('troubleshooter_diag_outdated_title'),
          say('troubleshooter_diag_outdated_text'),
          [],
          'warning'
        );
        return;
      case 'paused':
        showDiagnosis(
          say('troubleshooter_diag_paused_title', diagnosis.domain || host),
          say('troubleshooter_diag_paused_text'),
          [
            pushButton(say('troubleshooter_diag_yes_works'), 'troubleshooter-primary', answerPause(true)),
            pushButton(say('troubleshooter_diag_no_still'), '', answerPause(false)),
            stop
          ],
          'active'
        );
        return;
      case 'checked': {
        if (diagnosis.verdict !== 'linkumori') {
          showDiagnosis(
            say('troubleshooter_diag_not_linkumori_title'),
            say('troubleshooter_diag_not_linkumori_text'),
            [finish],
            'ok'
          );
          return;
        }
        const list = huntable(data);
        const find = list.length
          ? pushButton(say('troubleshooter_diag_find_button', huntSize(data, list)), 'troubleshooter-primary', () =>
              diagnosisStep('beginRuleHunt', [list.map(group => group.identity)], huntReload)
            )
          : null;
        showDiagnosis(
          say('troubleshooter_diag_linkumori_title'),
          say(list.length ? 'troubleshooter_diag_linkumori_text' : 'troubleshooter_diag_linkumori_no_rules'),
          [find, finish],
          'warning'
        );
        return;
      }
      case 'bisect':
        showDiagnosis(
          say('troubleshooter_diag_bisect_title_single', diagnosis.round, diagnosis.totalRules),
          say('troubleshooter_diag_single_text'),
          [
            pushButton(say('troubleshooter_diag_yes_fixed'), 'troubleshooter-primary', answerHunt(true)),
            pushButton(say('troubleshooter_diag_no_still'), '', answerHunt(false)),
            pushButton(
              say('troubleshooter_diag_skip_one'),
              '',
              stepThenSay('reportRuleHunt', [false, true], true, 'troubleshooter_diag_skipped_round')
            ),
            pushButton(
              say('troubleshooter_diag_stop_search'),
              'diagnose-back',
              stepThenSay('endDiagnosis', [], true, 'troubleshooter_diag_skipped')
            )
          ],
          'active',
          rulesUnderTest(diagnosis.testingRules)
        );
        return;
      case 'found':
        drawFound(data, diagnosis, finish);
        return;
      case 'not-found':
        showDiagnosis(say('troubleshooter_diag_not_found_title'), notFoundText(diagnosis), [finish], 'ok');
        return;
      default:
        drawIdle(data, host, huntReload);
    }
  }

  async function clearAll(keptOffLabel = '') {
    const status = byId('diagnose-state');
    try {
      const tab = await currentTab();
      if (!tab) throw new Error(say('troubleshooter_status_no_tab'));
      const phase = shownData?.diagnosis?.phase;
      if (phase && phase !== 'idle') await backgroundCall('endDiagnosis', [tab.id]).catch(() => null);
      await backgroundCall('discardTabRecording', [tab.id]);
      pageTrace = null;
      stopTicker();
      byId('troubleshooter-results')?.replaceChildren();
      await reload({ quiet: true });
      status.textContent = keptOffLabel
        ? say('troubleshooter_status_cleared_off', keptOffLabel)
        : say('troubleshooter_status_cleared');
    } catch (error) {
      status.textContent = error?.message || say('troubleshooter_status_read_failed');
    }
  }

  const inParens = name => (name ? ` (${name})` : '');

  function groupSummary(group) {
    const lines = [
      `Troubleshooter: rule ${group.rule}${inParens(group.providerName)}, ${group.hits.length} hit(s) on this page.`
    ];
    if (group.changes.size) lines.push(`What changed: ${[...group.changes].join('; ')}`);
    if (group.failed) lines.push(`${group.failed} request(s) failed right after this rule changed the URL.`);
    return lines.join('\n');
  }

  // Opens the report form, filled in with what the troubleshooter knows.
  function reportIssue(pageUrl, resourceUrl, rule, providerName, context) {
    const form = new URL(browser.runtime.getURL('ui/html/report-issue.html'));
    const fields = [
      ['url', pageUrl],
      ['affectedUrl', resourceUrl],
      ['affectedRule', rule],
      ['affectedProvider', providerName],
      ['troubleshooterContext', context && String(context).slice(0, 1500)]
    ];
    for (const [name, value] of fields) if (value) form.searchParams.set(name, value);
    return browser.tabs.create({ url: form.toString() });
  }

  function plainSummary(data) {
    const { capture } = data;
    const lines = [`Linkumori troubleshooter — ${data.tab.url}`];
    if (capture.startedAt)
      lines.push(
        `Recording: ${new Date(capture.startedAt).toISOString()}${capture.active ? ' (active)' : ''}, ${capture.entries.length} URL change(s), ${capture.failures.length} failed request(s).`
      );
    const diagnosis = data.diagnosis || {};
    if (diagnosis.verdict === 'linkumori') lines.push('Pause check: the page works with cleaning paused.');
    if (diagnosis.verdict === 'not-linkumori')
      lines.push('Pause check: the page is still broken with cleaning paused.');
    if (diagnosis.phase === 'found' && diagnosis.culprit) {
      const { culprit } = diagnosis;
      lines.push(`Rule search: ${culprit.label || culprit.ruleId}${inParens(culprit.providerName)}.`);
    }
    lines.push('');
    for (const group of data.groups) {
      const provider = group.providerName ? ` [${group.providerName}]` : '';
      const failed = group.failed ? `, ${group.failed} failed` : '';
      const changes = group.changes.size ? ` — ${[...group.changes].join('; ')}` : '';
      lines.push(`- ${group.rule}${provider}: ${group.hits.length} hit(s)${failed}${changes}`);
    }
    return lines.join('\n');
  }

  async function copyText() {
    const status = byId('diagnose-state');
    if (!shownData) return;
    try {
      await navigator.clipboard.writeText(plainSummary(shownData));
      status.textContent = say('copied');
    } catch (_) {
      status.textContent = say('copy_failed');
    }
  }

  function recordingFile(data) {
    return {
      format: 'linkumori-troubleshooter',
      version: 1,
      exportedAt: new Date().toISOString(),
      extensionVersion: browser.runtime.getManifest?.().version || '',
      pageUrl: data.tab.url,
      recording: {
        active: !!data.capture.active,
        startedAt: data.capture.startedAt || null,
        endedAt: data.capture.endedAt || null
      },
      diagnosis: data.diagnosis,
      rules: data.groups.map(group => ({
        rule: group.rule,
        ruleId: group.ruleState?.ruleId || group.matchedRuleId || null,
        provider: group.providerName,
        category: group.category,
        requestTypes: [...group.requestTypes],
        changes: [...group.changes],
        failed: group.failed,
        hits: group.hits.map(hit => ({
          before: hit.resourceUrl,
          after: hit.after,
          requestType: hit.requestType,
          source: hit.source,
          failure: hit.failure ? hit.failure.reason : null
        }))
      })),
      failedRequests: data.capture.failures
    };
  }

  async function saveRecording() {
    const status = byId('diagnose-state');
    if (!shownData) return;
    try {
      const data = shownData;
      const contents = recordingFile(data);
      const host = hostOf(data.tab.url) || 'page';
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const name = `linkumori-troubleshooter-${host}-${stamp}.json`.replace(/[^a-z0-9._-]/gi, '_');
      const result = await backgroundCall('saveDiagnosisRecording', [JSON.stringify(contents, null, 2), name]);
      if (result?.canceled) return;
      if (!result?.success) throw new Error(result?.error || say('export_failed'));
      status.textContent = say('export_done');
    } catch (error) {
      console.error('[Linkumori] Troubleshooter export failed:', error);
      status.textContent = say('export_failed') + (error?.message ? ` (${error.message})` : '');
    }
  }

  const panel = byId('troubleshooter-panel');
  const main = byId('main-content-panel');
  const launcher = byId('open-troubleshooter');

  function showPanel() {
    if (!panel || !main) return;
    main.style.display = 'none';
    const license = byId('license-content');
    if (license) license.style.display = 'none';
    document.querySelectorAll('.menu-entry').forEach(item => item.classList.toggle('active', item === launcher));
    panel.hidden = false;
    reload();
  }

  async function startRecording(button) {
    const status = byId('diagnose-state');
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = say('status_working');
    let started = false;
    try {
      const tab = await currentTab();
      if (!tab || !isWebPage(tab.url)) {
        status.textContent = say('troubleshooter_status_not_web');
        return;
      }
      const answer = await backgroundCall('beginTabRecording', [tab.id]);
      if (!answer?.success) throw new Error(answer?.error || say('troubleshooter_status_start_failed'));
      started = true;
      await browser.tabs.reload(tab.id);
      await reload({ quiet: true });
      status.textContent = say('troubleshooter_status_started');
    } catch (error) {
      status.textContent = error?.message || say('troubleshooter_status_start_failed');
      if (started) reload({ quiet: true });
    } finally {
      if (!started) {
        button.disabled = false;
        button.textContent = say('troubleshooter_start');
      }
    }
  }

  async function stopRecording(button) {
    const status = byId('diagnose-state');
    if (button.disabled) return;
    button.disabled = true;
    try {
      const tab = await currentTab();
      if (!tab) throw new Error('No active tab');
      const answer = await backgroundCall('endTabRecording', [tab.id]);
      if (!answer?.success) throw new Error('Could not stop recording');
      stopTicker();
      await reload({ quiet: true });
      status.textContent = say(
        answer.storedInSession ? 'troubleshooter_status_stopped_saved' : 'troubleshooter_status_stopped_unsaved',
        answer.entries
      );
    } catch (_) {
      status.textContent = say('troubleshooter_status_stop_failed');
      button.disabled = false;
    }
  }

  launcher?.addEventListener('click', () => showPanel());
  byId('troubleshooter-refresh')?.addEventListener('click', () => reload({ fresh: true }));
  byId('troubleshooter-copy')?.addEventListener('click', copyText);
  byId('troubleshooter-export')?.addEventListener('click', saveRecording);
  byId('troubleshooter-clear')?.addEventListener('click', () => clearAll());
  byId('troubleshooter-category-filter')?.addEventListener('change', draw);
  byId('troubleshooter-type-filter')?.addEventListener('change', draw);
  byId('diagnose-find')?.addEventListener('input', () => {
    clearTimeout(searchDelay);
    searchDelay = setTimeout(draw, 150);
  });
  const startButton = byId('troubleshooter-scan');
  startButton?.addEventListener('click', () => startRecording(startButton));
  const stopButton = byId('troubleshooter-stop');
  stopButton?.addEventListener('click', () => stopRecording(stopButton));

  // Reopen the panel if this tab is recording or in the middle of a check.
  (async () => {
    try {
      const tab = await currentTab();
      if (!tab || !panel || !panel.hidden) return;
      const [capture, diagnosis] = await Promise.all([
        backgroundCall('tabRecording', [tab.id]).catch(() => null),
        backgroundCall('diagnosisFor', [tab.id]).catch(() => null)
      ]);
      if (capture?.active || (diagnosis?.phase || 'idle') !== 'idle') showPanel();
    } catch (_) {}
  })();
})();
