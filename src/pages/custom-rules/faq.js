/*
 * Linkumori — src/pages/custom-rules/faq.js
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
 * The FAQ dialog and its accordion.
 */

import { byId, editorIcon, setHTMLContent } from './utils.js';

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export function setupFAQ() {
  const modal = byId('answers-dialog');
  const button = byId('faq-btn');
  if (!button || !modal) return;

  button.addEventListener('click', showFAQModal);
  byId('faq-close-btn')?.addEventListener('click', hideFAQModal);
  byId('faq-modal-close')?.addEventListener('click', hideFAQModal);
  modal.addEventListener('click', event => {
    if (event.target === modal) hideFAQModal();
  });
  setupAccordion();
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && modal.classList.contains('show')) hideFAQModal();
  });
}

function setupAccordion() {
  for (const question of document.querySelectorAll('.answers-question')) {
    const icon = question.querySelector('.answers-question-glyph');
    if (icon) setHTMLContent(icon, editorIcon('arrow-drop', 24));

    question.addEventListener('click', () => {
      const wasOpen = question.classList.contains('active');
      question.classList.toggle('active', !wasOpen);
      question.closest('.answers-entry').querySelector('.answers-answer').classList.toggle('active', !wasOpen);
      const currentIcon = question.querySelector('.answers-question-glyph');
      if (currentIcon) currentIcon.style.transform = wasOpen ? 'rotate(0deg)' : 'rotate(180deg)';
    });
  }
}

function showFAQModal() {
  const modal = byId('answers-dialog');
  if (!modal) return;
  modal.classList.add('show');
  document.body.style.overflow = 'hidden';
  modal.querySelector(FOCUSABLE)?.focus();
}

function hideFAQModal() {
  const modal = byId('answers-dialog');
  if (!modal) return;
  modal.classList.remove('show');
  document.body.style.overflow = '';
  byId('faq-btn')?.focus();
}
