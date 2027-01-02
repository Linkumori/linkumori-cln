/*
 * Linkumori — src/pages/custom-rules/run-order.js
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
 * The run-order panel under the JSON editor: the provider's rawRules, rules
 * and referral entries in the order the engine runs them (CLN 1.0
 * §Processing order), worked out by the engine itself from the unsaved
 * editor text. Shown with referral-marketing rules or without, starting
 * from the person's setting. Steps can be moved within their list (arrows or
 * drag and drop), which moves the entry in the editor; the move can be undone.
 */

import { recheckEditor } from './json-fields.js';
import { recolorEditor } from './json-highlight.js';
import { patternsFromJson } from './pattern-editor.js';
import { drawRuleIds } from './rule-ids.js';
import {
  handleSimulationClick,
  handleSimulationInput,
  handleSimulationSubmit,
  drawSimulation,
  rerunRunOrderSimulation,
  resetRunOrderSimulation,
  simulationKey
} from './run-order-sim.js';
import { state } from './state.js';
import {
  RUN_ORDER_FOLDED_KEY,
  askBackground,
  byId,
  escapeHtml,
  numberForReader,
  i18n,
  isRecordObject,
  storedFlag,
  setHTMLContent,
  storeFlag
} from './utils.js';

let panelCollapsed = storedFlag(RUN_ORDER_FOLDED_KEY);
let referralView = null;
let lastOrder = null;
// The editor text lastOrder was worked out from.
let orderText = null;
let requestCounter = 0;
let refreshTimer = null;
let undoText = null;
let pendingFocus = null;
let dragIndex = null;

export const currentReferralView = () => referralView || (lastOrder?.referralAllowed ? 'allowed' : 'removed');

export function readEditorProvider() {
  let provider;
  try {
    provider = JSON.parse(byId('lk-code-editor').value);
  } catch (_) {
    return null;
  }
  return isRecordObject(provider) ? provider : null;
}

export function openRunOrderForProvider() {
  referralView = null;
  undoText = null;
  resetRunOrderSimulation();
  refreshRunOrder();
}

export function forgetRunOrderUndo() {
  undoText = null;
}

export function refreshRunOrderSoon() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refreshRunOrder, 250);
}

function bindPanel(container) {
  container.addEventListener('click', onRunOrderClick);
  container.addEventListener('submit', handleSimulationSubmit);
  container.addEventListener('input', handleSimulationInput);
  bindDragging(container);
  container.dataset.runOrderBound = 'true';
}

async function refreshRunOrder() {
  const container = byId('code-run-order');
  const jsonEditor = byId('lk-code-editor');
  if (!container || !jsonEditor) return;
  if (!container.dataset.runOrderBound) bindPanel(container);

  const text = jsonEditor.value;
  let provider;
  try {
    provider = JSON.parse(text);
  } catch (_) {
    provider = null;
  }
  if (!isRecordObject(provider)) {
    lastOrder = null;
    container.hidden = true;
    return;
  }
  const request = ++requestCounter;
  let result = null;
  try {
    result = (await askBackground('providerOrder', state.currentProvider || '', provider)) || null;
  } catch (_) {}
  if (request !== requestCounter) return;
  lastOrder = result;
  orderText = text;
  drawRunOrder();
  rerunRunOrderSimulation();
}

// Steps move among the ones that run right after each other from the same list.
const moveGroup = step => (step && step.source ? `${step.source.list} ${step.referral}` : null);

const stageClass = step => (step.stage === 'raw' ? 'raw' : step.referral ? 'referral' : 'field');
const stageLabel = step =>
  i18n(
    {
      raw: 'editor_run_order_stage_raw',
      referral: 'editor_run_order_stage_referral',
      field: 'editor_run_order_stage_field'
    }[stageClass(step)]
  );

function renderMoveControls(step, index, steps, movable) {
  const group = moveGroup(step);
  if (!movable || group === null) return '';
  const canUp = index > 0 && moveGroup(steps[index - 1]) === group;
  const canDown = index < steps.length - 1 && moveGroup(steps[index + 1]) === group;
  const label = key => escapeHtml(i18n(key, step.matchPattern));
  const button = (direction, key, enabled, arrow) =>
    `<button type="button" class="run-order-move-btn" data-run-order-move="${direction}" data-step-index="${index}" aria-label="${label(key)}" title="${label(key)}"${enabled ? '' : ' disabled'}>${arrow}</button>`;
  return `
                <span class="sequence-move">
                    <span class="sequence-handle" aria-hidden="true" title="${escapeHtml(i18n('editor_run_order_drag'))}">⠿</span>
                    ${button('up', 'editor_run_order_move_up', canUp, '↑')}
                    ${button('down', 'editor_run_order_move_down', canDown, '↓')}
                </span>`;
}

function renderStepMeta(step) {
  const meta = [];
  if (step.list === null) {
    meta.push(i18n('editor_run_order_block'));
  } else if (step.id) {
    const generated = step.idGenerated ? ` ${i18n('editor_run_order_id_generated')}` : '';
    meta.push(`${i18n('editor_run_order_id')} <code>${escapeHtml(step.id)}</code>${generated}`);
  }
  if (step.rewrite) meta.push(i18n('editor_run_order_rewrite'));
  if (step.replacedIds.length > 0) {
    meta.push(i18n('editor_run_order_replaces', numberForReader(step.replacedIds.length)));
  }
  return meta.length ? `<span class="sequence-facts">${meta.join(' · ')}</span>` : '';
}

function renderStep(step, index, steps, movable) {
  const controls = renderMoveControls(step, index, steps, movable);
  const offKey = {
    all: 'editor_run_order_off',
    some: 'editor_run_order_off_some'
  }[step.off];
  const off = offKey ? `<span class="sequence-off">${i18n(offKey)}</span>` : '';
  return `
            <li class="sequence-step${step.off === 'all' ? ' is-off' : ''}${controls ? ' is-movable' : ''}" data-step-index="${index}" data-sim-key="${escapeHtml(simulationKey(step.stage, step.matchPattern))}"${controls ? ' draggable="true"' : ''}>
                <span class="sequence-pos">${numberForReader(index + 1)}</span>
                <span class="sequence-stage run-order-stage-${stageClass(step)}">${stageLabel(step)}</span>
                <span class="run-order-body">
                    <code class="sequence-pattern">${escapeHtml(step.matchPattern)}</code>${off}
                    ${renderStepMeta(step)}
                </span>${controls}
            </li>`;
}

function renderNotes(filters, filterExceptions, rawRuleExceptions) {
  const notes = [];
  if (filters.length + filterExceptions.length > 0) {
    const list = filters
      .concat(filterExceptions)
      .map(
        filter => `
        <li><code>${escapeHtml(filter.text)}</code>${filter.referral ? ` <span class="sequence-facts">${i18n('editor_run_order_stage_referral')}</span>` : ''}</li>`
      )
      .join('');
    notes.push(`
            <details class="sequence-filters">
                <summary>${i18n('editor_run_order_filters', numberForReader(filters.length), numberForReader(filterExceptions.length))}</summary>
                <ul>${list}</ul>
            </details>`);
  }
  if (rawRuleExceptions > 0) {
    notes.push(
      `<p class="sequence-remark">${i18n('editor_run_order_raw_exceptions', numberForReader(rawRuleExceptions))}</p>`
    );
  }
  return notes.join('');
}

function drawRunOrder() {
  const container = byId('code-run-order');
  if (!container) return;
  const result = lastOrder;
  if (!result) {
    container.hidden = true;
    setHTMLContent(container, '');
    return;
  }
  const view = currentReferralView();
  const steps = (view === 'allowed' ? result.withoutReferral : result.withReferral) || [];
  const shown = filter => view === 'removed' || !filter.referral;
  const filters = (result.removeParam || []).filter(shown);
  const filterExceptions = (result.removeParamExceptions || []).filter(shown);
  const movable = view === 'removed';
  const items = steps.map((step, index) => renderStep(step, index, steps, movable)).join('');
  const summary =
    steps.length > 0 ? i18n('editor_run_order_summary', numberForReader(steps.length)) : i18n('editor_run_order_empty');
  const viewButton = (value, labelKey) =>
    `<button type="button" class="json-lint-action" data-run-order-view="${value}" aria-pressed="${view === value}">${i18n(labelKey)}</button>`;
  const undoButton =
    undoText !== null
      ? `<button type="button" class="json-lint-action" data-run-order-action="undo">${i18n('editor_run_order_undo')}</button>`
      : '';
  const helpKey = movable ? 'editor_run_order_rearrange_help' : 'editor_run_order_rearrange_other_view';

  container.hidden = false;
  container.dataset.collapsed = panelCollapsed ? 'true' : 'false';
  setHTMLContent(
    container,
    `
        <div class="json-lint-header">
            <span class="json-lint-title">${i18n('editor_run_order_title')}</span>
            <span class="json-lint-summary">${escapeHtml(summary)}</span>
            <span class="json-lint-actions">
                <span class="sequence-views" role="group" aria-label="${escapeHtml(i18n('editor_run_order_view_label'))}">
                    ${viewButton('removed', 'editor_run_order_view_removed')}${viewButton('allowed', 'editor_run_order_view_allowed')}
                </span>
                ${undoButton}
                <button type="button" class="json-lint-action" data-run-order-action="toggle" aria-expanded="${panelCollapsed ? 'false' : 'true'}" aria-controls="json-run-order-body">${i18n(panelCollapsed ? 'editor_lint_show' : 'editor_lint_hide')}</button>
            </span>
        </div>
        <div id="json-run-order-body"${panelCollapsed ? ' hidden' : ''}>
            <p class="sequence-hint">${i18n('editor_run_order_help')}</p>
            ${steps.length > 1 ? `<p class="sequence-hint">${i18n(helpKey)}</p>` : ''}
            ${items ? `<ol class="sequence-items">${items}</ol>` : ''}
            ${renderNotes(filters, filterExceptions, result.rawRuleExceptions)}
            <div class="run-order-sim" id="code-run-order-sim"></div>
        </div>
        <span class="lk-assist-visually-hidden" id="code-run-order-state" aria-live="polite"></span>
    `
  );
  drawSimulation();
  restoreFocus(container);
}

export function runOrderRows() {
  return [...(byId('code-run-order')?.querySelectorAll('.sequence-step') || [])];
}

function restoreFocus(container) {
  const pending = pendingFocus;
  pendingFocus = null;
  if (!pending) return;
  const status = container.querySelector('#code-run-order-state');
  if (status) status.textContent = pending.announce;
  const row = container.querySelector(`.sequence-step[data-step-index="${pending.index}"]`);
  if (!row) {
    container.querySelector('[data-run-order-action="toggle"]')?.focus();
    return;
  }
  (
    row.querySelector(`[data-run-order-move="${pending.direction}"]:not([disabled])`) ||
    row.querySelector('[data-run-order-move]:not([disabled])') ||
    row
  ).focus();
}

function mayMove(from, to) {
  const steps = lastOrder?.withReferral || [];
  const group = moveGroup(steps[from]);
  return group !== null && from !== to && moveGroup(steps[to]) === group;
}

function applyEditorText(text, focus) {
  const jsonEditor = byId('lk-code-editor');
  undoText = focus.undo;
  jsonEditor.value = text;
  pendingFocus = focus.pending;
  recolorEditor();
  recheckEditor();
  patternsFromJson();
  drawRuleIds();
  clearTimeout(refreshTimer);
  refreshRunOrder();
}

function moveStep(from, to, direction) {
  const jsonEditor = byId('lk-code-editor');
  // Edited a moment ago: the steps on screen are not the ones in the text yet.
  if (jsonEditor.value !== orderText) {
    clearTimeout(refreshTimer);
    refreshRunOrder();
    return;
  }
  if (!mayMove(from, to)) return;
  const moving = lastOrder.withReferral[from];
  let provider;
  try {
    provider = JSON.parse(jsonEditor.value);
  } catch (_) {
    return;
  }
  const list = provider[moving.source.list];
  if (!Array.isArray(list) || list[moving.source.index] === undefined) return;
  // Copies of an entry run once, in the first one's place: they move together.
  const isActive = step => entry =>
    entry === step.matchPattern || (entry?.matchPattern === step.matchPattern && entry.active !== false);
  const [isMoving, isTarget] = [isActive(moving), isActive(lastOrder.withReferral[to])];
  const rest = list.filter(entry => !isMoving(entry));
  const place = rest.findIndex(isTarget) + (to > from ? 1 : 0);
  provider[moving.source.list] = [...rest.slice(0, place), ...list.filter(isMoving), ...rest.slice(place)];
  applyEditorText(JSON.stringify(provider, null, 2), {
    undo: jsonEditor.value,
    pending: {
      index: to,
      direction,
      announce: i18n('editor_run_order_moved', moving.matchPattern, numberForReader(to + 1))
    }
  });
}

function undoMove() {
  if (undoText === null) return;
  applyEditorText(undoText, {
    undo: null,
    pending: { index: -1, direction: 'up', announce: i18n('editor_run_order_undone') }
  });
}

function bindDragging(container) {
  const movableRow = event => event.target.closest?.('.sequence-step.is-movable');
  const dropRow = event => {
    const row = movableRow(event);
    if (!row || dragIndex === null) return null;
    const steps = lastOrder?.withReferral || [];
    return moveGroup(steps[Number(row.dataset.stepIndex)]) === moveGroup(steps[dragIndex]) ? row : null;
  };
  const clearMarks = () => {
    for (const row of container.querySelectorAll('.drop-before, .drop-after'))
      row.classList.remove('drop-before', 'drop-after');
  };
  const endDrag = () => {
    dragIndex = null;
  };

  container.addEventListener('dragstart', event => {
    const row = movableRow(event);
    if (!row) return;
    dragIndex = Number(row.dataset.stepIndex);
    row.classList.add('is-dragging');
    event.dataTransfer.effectAllowed = 'move';
    try {
      event.dataTransfer.setData('text/plain', row.dataset.stepIndex);
    } catch (_) {}
  });
  container.addEventListener('dragover', event => {
    const row = dropRow(event);
    clearMarks();
    if (!row) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const index = Number(row.dataset.stepIndex);
    if (index !== dragIndex) row.classList.add(index < dragIndex ? 'drop-before' : 'drop-after');
  });
  container.addEventListener('drop', event => {
    const row = dropRow(event);
    clearMarks();
    if (!row) return;
    event.preventDefault();
    const from = dragIndex;
    const to = Number(row.dataset.stepIndex);
    endDrag();
    moveStep(from, to, to < from ? 'up' : 'down');
  });
  container.addEventListener('dragend', () => {
    endDrag();
    clearMarks();
    for (const row of container.querySelectorAll('.is-dragging')) row.classList.remove('is-dragging');
  });
}

function onRunOrderClick(event) {
  const target = event.target;
  if (target.closest('#code-run-order-sim') && handleSimulationClick(event)) return;
  const moveButton = target.closest('[data-run-order-move]');
  if (moveButton && !moveButton.disabled) {
    const from = Number(moveButton.dataset.stepIndex);
    const direction = moveButton.dataset.runOrderMove;
    moveStep(from, direction === 'up' ? from - 1 : from + 1, direction);
  } else if (target.closest('[data-run-order-action="undo"]')) {
    undoMove();
  } else if (target.closest('[data-run-order-view]')) {
    referralView = target.closest('[data-run-order-view]').dataset.runOrderView;
    drawRunOrder();
    rerunRunOrderSimulation();
  } else if (target.closest('[data-run-order-action="toggle"]')) {
    panelCollapsed = !panelCollapsed;
    storeFlag(RUN_ORDER_FOLDED_KEY, panelCollapsed);
    drawRunOrder();
  }
}
