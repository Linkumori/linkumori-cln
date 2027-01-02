/*
 * Linkumori — scripts/build-license.js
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
 * Builds COPYRIGHT.txt from Template.txt: {{LICENSE:NAME}} inserts the licence
 * text listed in LICENSE_FILES, exactly as it is in its file.
 *
 *   node scripts/build-license.js
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LICENSE_FILES = {
  ISC: 'licenses/ISC.txt',
  // Next to the files they cover.
  'MPL-2.0': 'third-party/MPL-2.0.txt',
  'CC0-1.0': 'third-party/fonts/MFB-Oldstyle/COPYING',
  // Linkumori's own licence is at the root, where every file's notice says it is.
  'Logical-Short-License': 'LICENSE'
};

const template = fs.readFileSync(path.join(root, 'Template.txt'), 'utf8');
const output = template.replace(/\{\{LICENSE:([A-Za-z0-9.-]+)\}\}/g, (match, name) => {
  const file = LICENSE_FILES[name];
  if (!file) throw new Error(`Unknown licence placeholder ${match}`);
  return fs.readFileSync(path.join(root, file), 'utf8');
});
fs.writeFileSync(path.join(root, 'COPYRIGHT.txt'), output);
console.log(`Wrote COPYRIGHT.txt (${output.split('\n').length} lines)`);
