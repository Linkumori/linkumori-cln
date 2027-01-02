#!/usr/bin/env bun
/*
 * Linkumori — scripts/amo-upload.js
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
 * Sends the already-built package in web-ext-artifacts/ to addons.mozilla.org
 * through the AMO v5 API, then attaches a source archive to the new version.
 *
 * `web-ext sign` is not used because it always builds its own package from the
 * source folder. That package skipped the build's ignore list, so docs, scripts
 * and tests ended up inside it, and the source archive it attached duplicated
 * them. Talking to the API directly lets the tested zip be submitted unchanged.
 *
 * Steps:
 *   1. POST  addons/upload/                       the zip; poll until processed
 *   2. POST  addons/addon/<id>/versions/          a version from that upload,
 *                                                 with this version's notes
 *      or, when AMO does not have the add-on yet,
 *      PUT   addons/addon/<id>/                   the add-on with its first
 *                                                 version, name, summary,
 *                                                 category and licence
 *   3. PATCH addons/addon/<id>/versions/<number>/ the source zip (`source`)
 *
 * `--check` uploads nothing: it makes sure AMO accepts the key and that the
 * key may submit this add-on, so a release can stop before changing anything.
 *
 * Every request carries a fresh one-minute HS256 JWT made from
 * WEB_EXT_API_KEY (issuer) and WEB_EXT_API_SECRET (signing key), the same
 * scheme web-ext uses.
 */
import { readFileSync, existsSync, unlinkSync, readdirSync } from 'fs';
import { execSync } from 'child_process';
import { createHmac, randomBytes } from 'crypto';
import path from 'path';

const API = 'https://addons.mozilla.org/api/v5';
const POLL_EVERY_MS = 5_000;
const POLL_LIMIT = 36;
const OUTPUT_DIR = 'web-ext-artifacts';
const SOURCE_ARCHIVE = 'source-code.zip';

const CHANNELS = ['listed', 'unlisted'];
// What a new add-on starts with. Later changes are made on its AMO page.
const NEW_ADDON = { slug: 'linkumori-cln', categories: { firefox: ['privacy-security'] } };
const LICENSE = {
  name: 'Logical Short License',
  file: 'LICENSE'
};

// A pasted secret can bring a line break along.
const [issuer, secret, channel] = ['WEB_EXT_API_KEY', 'WEB_EXT_API_SECRET', 'WEB_EXT_CHANNEL'].map(name =>
  (process.env[name] || '').trim()
);

function stop(...lines) {
  lines.forEach(line => console.error(line));
  process.exit(1);
}

if (!issuer || !secret || !channel)
  stop('ERROR: WEB_EXT_API_KEY, WEB_EXT_API_SECRET, and WEB_EXT_CHANNEL must be set.');
if (!CHANNELS.includes(channel)) stop(`ERROR: WEB_EXT_CHANNEL must be ${CHANNELS.join(' or ')}.`);

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
const { version, browser_specific_settings: settings, applications } = manifest;
const addonId = settings?.gecko?.id ?? applications?.gecko?.id;
if (!addonId) stop('ERROR: Could not read gecko.id from manifest.json.');

console.log(`Addon : ${addonId}`);
console.log(`Version: ${version}`);
console.log(`Channel: ${channel}`);

function packageFile() {
  const zips = existsSync(OUTPUT_DIR)
    ? readdirSync(OUTPUT_DIR, { withFileTypes: true })
        .filter(item => item.isFile() && item.name.endsWith('.zip'))
        .map(item => path.join(OUTPUT_DIR, item.name))
    : [];
  if (!zips.length)
    stop(
      'ERROR: No .zip artifact found in web-ext-artifacts/.',
      '       Run `npm run package` or `bun run package` first.'
    );
  const match = zips.find(file => file.endsWith(`-${version}.zip`));
  if (!match) stop(`ERROR: No .zip artifact found for manifest version ${version}.`);
  return match;
}

// The CHANGELOG.md text between this version's heading and the next one.
function notesFor(release) {
  const heading = `## [v${release}]`;
  const lines = readFileSync('CHANGELOG.md', 'utf8').split('\n');
  const from = lines.findIndex(line => line.startsWith(heading));
  if (from === -1) stop(`ERROR: No changelog section found for ${heading}`);
  const next = lines.findIndex((line, index) => index > from && line.startsWith('## ['));
  return lines
    .slice(from + 1, next === -1 ? lines.length : next)
    .join('\n')
    .trim();
}

const base64url = value => Buffer.from(JSON.stringify(value)).toString('base64url');

function signedToken() {
  const issuedAt = Math.floor(Date.now() / 1000);
  const unsigned = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({
    iss: issuer,
    jti: randomBytes(8).toString('hex'),
    iat: issuedAt,
    exp: issuedAt + 60
  })}`;
  return `${unsigned}.${createHmac('sha256', secret).update(unsigned).digest('base64url')}`;
}

const auth = (extra = {}) => ({ Authorization: `JWT ${signedToken()}`, ...extra });

function zipForm(field, file, name, extra = {}) {
  const form = new FormData();
  form.append(field, new Blob([readFileSync(file)], { type: 'application/zip' }), name);
  for (const [key, value] of Object.entries(extra)) form.append(key, value);
  return form;
}

async function mustSucceed(response, what) {
  if (!response.ok) stop(`ERROR: ${what} failed (${response.status}): ${await response.text()}`);
  return response.json();
}

const addonUrl = `${API}/addons/addon/${encodeURIComponent(addonId)}/`;

// Whether AMO has the add-on. Stops when the key cannot submit it.
async function addonExists() {
  const profile = await fetch(`${API}/accounts/profile/`, { headers: auth() });
  if (profile.status === 401 || profile.status === 403)
    stop(
      `ERROR: AMO does not accept WEB_EXT_API_KEY and WEB_EXT_API_SECRET (${profile.status}): ${await profile.text()}`,
      '       Create a new pair at https://addons.mozilla.org/developers/addon/api/key/ and save both.'
    );
  const { id: userId } = await mustSucceed(profile, 'Reading the AMO account');
  const response = await fetch(addonUrl, { headers: auth() });
  if (response.status === 404) return false;
  const { authors } = await mustSucceed(response, `Reading ${addonId} on AMO`);
  if (Array.isArray(authors) && !authors.some(author => author.id === userId))
    console.warn(`WARN: The account of this key is not a listed author of ${addonId}.`);
  return true;
}

// A manifest text, with a __MSG_…__ name looked up in the default language.
function manifestText(text) {
  const key = String(text || '').match(/^__MSG_(\w+)__$/)?.[1];
  if (!key) return text;
  return JSON.parse(readFileSync(`_locales/${manifest.default_locale}/messages.json`, 'utf8'))[key].message;
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitUntilValid(uuid) {
  for (let attempt = 1; attempt <= POLL_LIMIT; attempt++) {
    await pause(POLL_EVERY_MS);
    const state = await (await fetch(`${API}/addons/upload/${uuid}/`, { headers: auth() })).json();
    if (state.processed) {
      if (!state.valid)
        stop('ERROR: AMO validation failed:', JSON.stringify(state.validation?.messages ?? state, null, 2));
      console.log('       Validation passed.');
      return;
    }
    process.stdout.write(`       Polling... (${attempt}/${POLL_LIMIT})\r`);
  }
  stop(`\nERROR: Timed out waiting for AMO validation after ${POLL_LIMIT} attempts.`);
}

if (process.argv.includes('--check')) {
  const exists = await addonExists();
  console.log('\nAMO accepts the key.');
  console.log(exists ? 'The release will add a version to the add-on.' : 'The release will create the add-on on AMO.');
  process.exit(0);
}

const zip = packageFile();
console.log(`\nArtifact: ${zip}`);
const notes = notesFor(version);
console.log(`\nRelease notes for v${version}:\n${notes}\n`);

const exists = await addonExists();

console.log('Step 1/3: Uploading extension package to AMO...');
const { uuid } = await mustSucceed(
  await fetch(`${API}/addons/upload/`, {
    method: 'POST',
    headers: auth(),
    body: zipForm('upload', zip, path.basename(zip), { channel })
  }),
  'Upload'
);
console.log(`       Upload UUID: ${uuid}`);
console.log('       Waiting for AMO validation...');
await waitUntilValid(uuid);

console.log(`\nStep 2/3: Creating ${exists ? 'version' : 'add-on'} on AMO...`);
const versionsUrl = `${addonUrl}versions/`;
const english = text => ({ 'en-US': text });
// Sent with every version: AMO would otherwise keep the licence of the one before.
const license = { name: english(LICENSE.name), text: english(readFileSync(LICENSE.file, 'utf8')) };
const newVersion = {
  upload: uuid,
  compatibility: ['firefox'],
  release_notes: english(notes),
  custom_license: license
};
const submit = (method, url, body, what) =>
  fetch(url, { method, headers: auth({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) }).then(
    response => mustSucceed(response, what)
  );

async function addVersion() {
  const { id } = await submit('POST', versionsUrl, newVersion, 'Version creation');
  return id;
}
async function createAddon() {
  const addon = {
    ...NEW_ADDON,
    name: english(manifestText(manifest.name)),
    summary: english(manifestText(manifest.description)),
    version: newVersion
  };
  const created = await submit('PUT', addonUrl, addon, 'Add-on creation');
  // AMO also finds a version by its number, written with a "v".
  return created.version?.id ?? `v${version}`;
}
const versionNumber = await (exists ? addVersion() : createAddon());
console.log(`       Version ${version} created (AMO id: ${versionNumber})`);

console.log('\nStep 3/3: Uploading source code archive...');
execSync(`git archive --format=zip HEAD -o ${SOURCE_ARCHIVE}`, { stdio: 'inherit' });
try {
  const response = await fetch(`${versionsUrl}${versionNumber}/`, {
    method: 'PATCH',
    headers: auth(),
    body: zipForm('source', SOURCE_ARCHIVE, SOURCE_ARCHIVE)
  });
  if (response.ok) console.log('       Source code uploaded successfully.');
  else console.warn(`WARN: Source code upload failed (${response.status}): ${await response.text()}`);
} finally {
  if (existsSync(SOURCE_ARCHIVE)) unlinkSync(SOURCE_ARCHIVE);
}

console.log(`\nDone. Extension v${version} submitted to AMO (${channel} channel).`);
console.log(
  channel === 'listed'
    ? '      The extension will be signed once AMO review is complete.'
    : '      The extension will be auto-signed by AMO shortly.'
);
