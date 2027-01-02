/*
 * Linkumori — src/background/linkumori_consent_gate.js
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
 * Linkumori consent gate.
 *
 * Keeps cleaning and its request listeners behind the
 * current policy and adult-confirmation choices. Version values are
 * supplied by linkumori_consent_config.js after the startup storage read.
 */
'use strict';

const {
  accepted: ACCEPTED_KEY,
  policyVersion: ACCEPTED_VERSION_KEY,
  adult: ADULT_KEY
} = LinkumoriConsentState.STORAGE_KEYS;
function policyVersionInForce() {
  return LinkumoriConsentState.currentVersions().policyVersion;
}

// Keeps the saved "accepted" flag in step with mayStartCleaning. Only the
// background corrects it: if a page did so too, the two could undo each
// other's change forever.
function rememberAcceptance(consentAccepted) {
  if ((liveSettings[ACCEPTED_KEY] === true) === consentAccepted) return;
  liveSettings[ACCEPTED_KEY] = consentAccepted;
  browser.storage.local.set({ [ACCEPTED_KEY]: consentAccepted }).catch(() => {});
}

function mayStartCleaning() {
  const consentAccepted = LinkumoriConsentState.isCurrentAcceptance({
    policyVersion: policyVersionInForce(),
    acceptedPolicyVersion: liveSettings[ACCEPTED_VERSION_KEY],
    adultAccepted: liveSettings[ADULT_KEY] === true
  });
  rememberAcceptance(consentAccepted);
  return consentAccepted;
}

// Opens the Legal tab when an update changed the policy that was accepted.
// Called once per start, after the settings are read; the flag it clears
// keeps the next start from asking again. Never call it for a storage
// change: each new tab can cause another one.
function askForConsentAgain() {
  if (liveSettings[ACCEPTED_KEY] !== true || mayStartCleaning()) return;
  Promise.resolve(browser.tabs.create({ url: 'ui/html/settings.html?source=consent_update#legal' })).catch(() => {});
}

function cleaningIsOn() {
  return globalThis.linkumoriStarted === true;
}

Object.assign(globalThis, {
  policyVersionInForce,
  mayStartCleaning,
  askForConsentAgain,
  cleaningIsOn
});
