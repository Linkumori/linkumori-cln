#!/usr/bin/env node
/*
 * Linkumori — scripts/update-changelog-from-commits.js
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
 * Updates CHANGELOG.md from the commit log, and writes COMMIT_HISTORY.md
 * (--commit-history, or option 3 of --interactive).
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const RELEASE_TAG = 'linkumori-v';
const UNRELEASED = '## [Unreleased]';

// A commit touching one of these always gets its own line.
const DATA_FILES = {
  'third-party/public_suffix_list.dat': 'Downloaded latest public suffix list from upstream',
  'data/linkumori-rules.yaml': 'Updated canonical URL cleaning rules source',
  'data/linkumori-rules.json': 'Generated JSON URL cleaning rules export',
  'data/linkumori-rules-min.json.lz4': 'Generated compressed URL cleaning rules bundle'
};

// Section headings in the order they are written, with the commit types under each.
// Types not listed go under "Changed".
const SECTIONS = {
  'Breaking Changes': [],
  Added: ['feat'],
  Changed: [],
  Fixed: ['fix'],
  Performance: ['perf'],
  Removed: ['remove'],
  Reverted: ['revert'],
  Documentation: ['docs']
};

const SWITCHES = {
  '--help': 'help',
  '-h': 'help',
  '--dry-run': 'preview',
  '-d': 'preview',
  '--interactive': 'menu',
  '-i': 'menu',
  '--commit-history': 'historyOnly',
  '--verbose': 'chatty',
  '-v': 'chatty',
  '--no-color': 'plain'
};
const VALUES = { '--changelog': 'file', '-c': 'file', '--repo-url': 'site', '-r': 'site' };

function readArguments(words) {
  const found = { depth: 0, file: null, site: null };
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (Object.hasOwn(SWITCHES, word)) found[SWITCHES[word]] = true;
    else if (Object.hasOwn(VALUES, word)) found[VALUES[word]] = words[++i] || null;
    else if (/^\d+$/.test(word)) found.depth = Number.parseInt(word, 10);
  }
  return found;
}
const options = readArguments(process.argv.slice(2));

const ANSI = { reset: 0, bold: 1, dim: 2, red: 31, green: 32, yellow: 33, blue: 34, cyan: 36, magenta: 35 };
const C = Object.fromEntries(Object.entries(ANSI).map(([name, code]) => [name, options.plain ? '' : `\x1b[${code}m`]));

const say = line => process.stdout.write(`${line}\n`);
const note = text => say(`${C.cyan}ℹ${C.reset}  ${text}`);
const done = text => say(`${C.green}✔${C.reset}  ${text}`);
const caution = text => say(`${C.yellow}⚠${C.reset}  ${text}`);
const detail = text => {
  if (options.chatty) say(`${C.dim}  ${text}${C.reset}`);
};

if (options.help) {
  say(`
${C.bold}linkumori-cli-tool${C.reset} — Intelligent CHANGELOG.md updater

${C.bold}USAGE${C.reset}
  node linkumori.js [options] [maxCommits]

${C.bold}OPTIONS${C.reset}
  -h, --help              Show this help message and exit
  -d, --dry-run           Preview changes without writing CHANGELOG.md
  -i, --interactive       Launch interactive menu (Generate Commit History, etc.)
      --commit-history    Only write COMMIT_HISTORY.md (no CHANGELOG changes)
  -v, --verbose           Print extra debug information
      --no-color          Disable ANSI colour output
  -c, --changelog <path>  Path to changelog file (default: CHANGELOG.md)
  -r, --repo-url  <url>   Repository base URL for commit/compare hyperlinks
                          e.g. https://github.com/owner/repo

  [maxCommits]            Positional integer — how many recent commits to scan
                          (default: full history)

${C.bold}TAG FORMAT${C.reset}
  All Linkumori release tags must use the prefix: ${C.cyan}${RELEASE_TAG}${C.reset}
    e.g.  linkumori-v1.0   linkumori-v2.0   linkumori-v4.0
  Compare URLs are automatically built using this prefix:
    https://github.com/…/compare/linkumori-v3.0...linkumori-v4.0

${C.bold}DATA FILE AUTO-DETECTION${C.reset}
  When any of these files change, a human-readable entry is always
  added to the changelog regardless of the commit subject:
    • third-party/public_suffix_list.dat → "Updated public suffix list"
    • data/linkumori-rules.yaml → "Updated URL cleaning rules source"
    • data/linkumori-rules.json → "Generated JSON URL cleaning rules export"
    • data/linkumori-rules-min.json.lz4 → "Generated compressed URL cleaning rules bundle"

${C.bold}CONVENTIONAL COMMITS SUPPORT${C.reset}
  The tool fully parses the Conventional Commits spec:
    feat:, fix:, docs:, style:, refactor:, perf:, test:, build:, ci:, chore:, revert:
  Breaking changes (feat!, fix!, or "BREAKING CHANGE:" footer) are highlighted
  under a dedicated "Breaking Changes" section.

${C.bold}NOISE FILTERING${C.reset}
  The following commits are always excluded from user-facing entries:
    • github-actions[bot], dependabot, renovate (CI bots)
    • chore: update changelog / chore: update commit history
    • release X.Y / version bump commits (used as boundaries only)

${C.bold}CONFIG FILE${C.reset}
  Create a ${C.cyan}.changelogrc.json${C.reset} in your project root to set defaults:
    {
      "maxCommits": 120,
      "repoUrl":    "https://github.com/owner/repo",
      "changelogPath": "CHANGELOG.md"
    }

${C.bold}EXAMPLES${C.reset}
  node linkumori.js                  # fully automatic (zero config)
  node linkumori.js --dry-run        # preview only, nothing written
  node linkumori.js 120              # override scan depth to 120 commits
  node linkumori.js -i               # interactive menu
  node linkumori.js -r https://github.com/foo/bar  # override repo URL

${C.bold}AUTO-INTELLIGENCE (zero-config defaults)${C.reset}
  • Repo URL    — parsed from ${C.cyan}git remote get-url origin${C.reset} (GitHub/GitLab/Bitbucket)
  • Changelog   — searched as CHANGELOG.md › CHANGES.md › HISTORY.md › changelog.md
                  created automatically with a proper header if none exists
  • Scan depth  — set to total commit count so no commit is ever missed
  • Dedup       — short + full hashes both tracked; re-runs never duplicate entries
  • Release IDs — detected via ${C.cyan}${RELEASE_TAG}X.Y${C.reset} git tags AND commit messages
  • Noise       — bot commits and release/version-bump commits excluded
  • Ordering    — release sections sorted by semver, newest first
`);
  process.exit(0);
}

const shell = command => execSync(command, { encoding: 'utf8' }).trim();

// The command's output, or `fallback` when it fails.
function shellOr(fallback, command) {
  try {
    return shell(command);
  } catch {
    return fallback;
  }
}

// https://host/owner/repo from an ssh, http(s) or bare remote address.
function webAddress(remote) {
  if (!remote) return null;
  const shapes = [
    /^git@([^:]+):([^/]+\/[^.]+?)(?:\.git)?$/,
    /^https?:\/\/([^/]+)\/([^/]+\/[^/.]+?)(?:\.git)?$/,
    /([a-z0-9.-]+\.[a-z]{2,})\/([^/]+\/[^/.]+?)(?:\.git)?$/i
  ];
  for (const shape of shapes) {
    const parts = remote.match(shape);
    if (parts) return `https://${parts[1]}/${parts[2]}`;
  }
  return null;
}

function siteFromRemotes() {
  for (const name of ['origin', 'upstream', 'github', 'gitlab']) {
    const site = webAddress(shellOr('', `git remote get-url ${name} 2>/dev/null`));
    if (!site) continue;
    detail(`Auto-detected repoUrl from remote "${name}": ${site}`);
    return site;
  }
  return null;
}

function findChangelog() {
  const stems = ['CHANGELOG', 'CHANGES', 'HISTORY'];
  const names = [...stems.map(stem => `${stem}.md`), ...stems.map(stem => `${stem.toLowerCase()}.md`), ...stems];
  const name = names.find(candidate => existsSync(resolve(candidate)));
  if (name) detail(`Found existing changelog: ${name}`);
  return name || null;
}

function projectName() {
  try {
    const { name } = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
    if (name) return name;
  } catch {}
  return basename(resolve('.'));
}

function startChangelog(file) {
  const site = options.site ? `\nProject: ${options.site}\n` : '';
  writeFileSync(
    file,
    `# Changelog

All notable changes to ${projectName()} will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).${site}

${UNRELEASED}

### Changed

- No unreleased commit entries.
`
  );
  note(`Created ${file} with Keep a Changelog header`);
}

// Fills in whatever the command line left open.
function useDefaults({ maxCommits, repoUrl, changelogPath }) {
  if (maxCommits && options.depth === 0) options.depth = maxCommits;
  if (repoUrl && !options.site) options.site = repoUrl;
  if (changelogPath && !options.file) options.file = changelogPath;
}

function settle() {
  const settings = resolve('.changelogrc.json');
  if (existsSync(settings)) {
    try {
      useDefaults(JSON.parse(readFileSync(settings, 'utf8')));
      detail(`Loaded config from ${settings}`);
    } catch {
      caution(`Failed to parse .changelogrc.json — using auto-defaults.`);
    }
  }
  if (existsSync(resolve('package.json'))) {
    try {
      const { changelog, repository } = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
      if (changelog) {
        useDefaults(changelog);
        detail(`Loaded changelog config from package.json`);
      }
      if (!options.site && repository) {
        options.site = webAddress(typeof repository === 'string' ? repository : repository.url || '');
        if (options.site) detail(`Repo URL from package.json: ${options.site}`);
      }
    } catch {}
  }
  if (!options.site) options.site = siteFromRemotes();
  if (!options.file) options.file = findChangelog() || 'CHANGELOG.md';
  if (!existsSync(options.file)) startChangelog(options.file);
  if (options.depth === 0) {
    options.depth = Number.parseInt(shellOr('', 'git rev-list --count HEAD'), 10) || 500;
    detail(`Auto scan depth: ${options.depth} commits (full history)`);
  }
  if (options.site) detail(`Repo URL: ${options.site}`);
  detail(`Changelog: ${options.file}`);
  detail(`Scan depth: ${options.depth}`);
}

const short = hash => (hash || '').trim().toLowerCase().slice(0, 7);
const byRobot = commit => /\[bot\]|github-actions|dependabot|renovate|semantic-release/i.test(commit.author);

// Subjects that only mark a release or a generated-file update.
const HOUSEKEEPING = [
  /^push$/i,
  /^(release|version bump|bump version|bump to|prepare release|cut release)\b/i,
  /^chore(\([^)]*\))?!?\s*:\s*(release|bump|version)\b/i,
  /^chore\s*(\([^)]*\))?\s*:\s*update (changelog|commit history)/i,
  /^updated?\s+changelog/i
];
const isNoise = commit =>
  byRobot(commit) ||
  (commit.type === 'chore' && commit.scope === 'release') ||
  HOUSEKEEPING.some(pattern => pattern.test(commit.subject));

// The type of a commit without a "type:" prefix, from its first word.
const FIRST_WORDS = [
  ['feat', /^(feat|feature|add|introduce|implement|new)\b/i],
  ['fix', /^(fix|bug|hotfix|patch|resolve|correct|repair)\b/i],
  ['remove', /^(remove|delete|drop|deprecate)\b/i],
  ['docs', /^(docs?|document|readme|comment|jsdoc)\b/i],
  ['refactor', /^(refactor|rework|reorganize|restructure|cleanup|clean up)\b/i],
  ['perf', /^(perf|performance|optim|speed|faster)\b/i],
  ['test', /^(test|spec|coverage)\b/i],
  ['build', /^(build|bundle|webpack|rollup|compile)\b/i],
  ['ci', /^(ci|pipeline|workflow|action|github action)\b/i],
  ['style', /^(style|format|lint|prettier|eslint)\b/i],
  ['revert', /^revert\b/i],
  ['release', /^(release|version|bump|tag)\b/i]
];

function readSubject(subject) {
  const prefixed = subject.match(/^([a-z]+)(?:\(([^)]*)\))?!?\s*:\s*(.+)$/i);
  if (prefixed) {
    const [, type, scope, description] = prefixed;
    return { type: type.toLowerCase(), scope: scope ?? null, description: description.trim() };
  }
  const guess = FIRST_WORDS.find(([, pattern]) => pattern.test(subject));
  return { type: guess ? guess[0] : 'chore', scope: null, description: subject };
}

function readCommit(record) {
  const [hash, author = '', rawSubject, rawBody = '', date = ''] = record.trim().split('\x1f');
  if (!hash || !rawSubject) return null;
  const subject = rawSubject.trim();
  const parsed = readSubject(subject);
  const text = `${rawSubject}\n${rawBody}`;
  const isRevert = parsed.type === 'revert' || /^Revert "/i.test(subject);
  const undone = isRevert && rawBody.match(/This reverts commit ([0-9a-f]{7,40})/i);
  return {
    ...parsed,
    hash: hash.trim(),
    author: author.trim(),
    date: date.trim(),
    subject,
    issues: [...new Set([...text.matchAll(/#(\d+)/g), ...text.matchAll(/GH-(\d+)/gi)].map(match => match[1]))],
    breaking: /^[a-z]+(\([^)]*\))?!\s*:/i.test(subject) || /^BREAKING[- ]CHANGE\s*:/m.test(rawBody),
    isMerge: /^Merge (pull request|branch|remote|tag)/i.test(subject),
    undone: undone ? undone[1].slice(0, 7) : null
  };
}

// Commits from `git log`; `before` and `after` are the arguments around the format.
function commitLog(before, after = '') {
  const layout = JSON.stringify('%h%x1f%ae%x1f%s%x1f%b%x1f%ad%x1e');
  const output = shell(`git log ${before} --date=short --pretty=format:${layout} ${after}`.trimEnd());
  return output ? output.split('\x1e').map(readCommit).filter(Boolean) : [];
}
const latestCommits = limit => commitLog(`-n ${limit}`);
const commitsBetween = (older, newer) => commitLog('--reverse', older ? `${older}..${newer}` : newer);

const filesByCommit = new Map();
function filesIn(hash) {
  const key = short(hash);
  if (!filesByCommit.has(key)) {
    const names = shellOr('', `git show --name-only --pretty=format: ${hash}`).split('\n');
    filesByCommit.set(key, names.map(name => name.trim()).filter(Boolean));
  }
  return filesByCommit.get(key);
}

const commitLink = hash => (options.site ? `[\`${hash}\`](${options.site}/commit/${hash})` : `\`${hash}\``);
const stamp = commit => `(\`${commit.date}\`, hash: ${commitLink(commit.hash)})`;

function dataFileEntries(commit) {
  const touched = filesIn(commit.hash);
  return Object.keys(DATA_FILES)
    .filter(file => touched.includes(file))
    .map(file => {
      detail(`Data-file entry: "${DATA_FILES[file]}" from commit ${commit.hash}`);
      return `- ${DATA_FILES[file]} ${stamp(commit)}`;
    });
}

// Release tags, newest version first.
function releaseTags() {
  const names = shellOr('', `git tag -l "${RELEASE_TAG}*" --sort=-version:refname`).split('\n');
  const tags = [];
  for (const tag of names) {
    if (!tag.startsWith(RELEASE_TAG) || !/^\d+\.\d+/.test(tag.slice(RELEASE_TAG.length))) continue;
    try {
      const hash = shell(`git rev-list -n 1 ${tag}`).slice(0, 7);
      const version = `v${tag.slice(RELEASE_TAG.length)}`;
      tags.push({ hash, version });
      detail(`Tag: ${tag} → version ${version} @ ${hash}`);
    } catch {}
  }
  return tags;
}

const VERSION_IN_SUBJECT = [
  /(?:release|bump(?:\s+(?:to|version)?)?|version(?:\s+to)?)\s+(?:linkumori-)?v?(\d+\.\d+(?:\.\d+)?)/i,
  /^chore(?:\([^)]*\))?!?\s*:\s*(?:release|bump|version[^:]*)\s+(?:linkumori-)?v?(\d+\.\d+(?:\.\d+)?)/i,
  /(?:linkumori-)?v(\d+\.\d+\.\d+)/
];
function versionNamedIn(subject) {
  for (const pattern of VERSION_IN_SUBJECT) {
    const named = subject.match(pattern);
    if (named) return `v${named[1]}`;
  }
  return null;
}

const versionNumbers = version =>
  version
    .replace(/^v/i, '')
    .split('.')
    .map(part => Number.parseInt(part, 10) || 0);
function newestFirst(a, b) {
  const [left, right] = [versionNumbers(a.version), versionNumbers(b.version)];
  return right[0] - left[0] || right[1] - left[1] || (right[2] || 0) - (left[2] || 0);
}

// Commits that are releases (tagged, or naming a version), one per version.
function findReleases(commits) {
  const tagged = new Map(releaseTags().map(tag => [short(tag.hash), tag.version]));
  const releases = new Map();
  for (const commit of commits) {
    const version = tagged.get(short(commit.hash)) || versionNamedIn(commit.subject);
    if (!version || releases.has(version.toLowerCase())) continue;
    releases.set(version.toLowerCase(), { ...commit, version });
  }
  return [...releases.values()].sort(newestFirst);
}

const LONG_WORDS = {
  cfg: 'configuration',
  config: 'configuration',
  impl: 'implementation',
  init: 'initialization',
  deps: 'dependencies',
  dep: 'dependency',
  env: 'environment',
  pkg: 'package',
  auth: 'authentication',
  btn: 'button',
  msg: 'message',
  err: 'error',
  param: 'parameter',
  params: 'parameters',
  fn: 'function',
  func: 'function',
  util: 'utility',
  utils: 'utilities',
  ref: 'reference',
  refs: 'references',
  repo: 'repository',
  dir: 'directory',
  tmp: 'temporary',
  num: 'number',
  str: 'string',
  obj: 'object',
  arr: 'array',
  idx: 'index',
  cb: 'callback',
  ctx: 'context',
  req: 'request',
  res: 'response',
  db: 'database',
  regex: 'regular expression',
  regexp: 'regular expression'
};
const SHORT_WORD = new RegExp(`\\b(?:${Object.keys(LONG_WORDS).join('|')})\\b`, 'gi');

// How an entry of each type should open. A trailing * also matches longer words.
const OPENINGS = {
  feat: {
    Add: 'Introduce',
    Implement: 'Implement',
    Create: 'Create',
    New: 'Introduce new',
    Support: 'Add support for'
  },
  fix: {
    Fix: 'Resolve',
    Bug: 'Fix bug in',
    Hotfix: 'Apply hotfix for',
    Patch: 'Patch',
    Correct: 'Correct',
    Broken: 'Repair broken'
  },
  refactor: {
    Refactor: 'Restructure',
    Cleanup: 'Clean up',
    'Clean up': 'Clean up',
    Reorganize: 'Reorganize',
    Rework: 'Overhaul'
  },
  perf: { 'Optim*': 'Optimize', 'Speed*': 'Speed up', 'Improve perf*': 'Improve performance of' },
  docs: { 'Add docs': 'Document', 'Update docs': 'Refresh documentation for', Document: 'Document' },
  chore: { Update: 'Update', Bump: 'Bump', Upgrade: 'Upgrade' }
};
const PRESENT_TENSE = {
  Fixed: 'Resolve',
  Added: 'Add',
  Updated: 'Update',
  Removed: 'Remove',
  Deleted: 'Remove',
  Changed: 'Adjust',
  Rewrote: 'Rewrite',
  Rewrites: 'Rewrite'
};

const capitalized = text => text.charAt(0).toUpperCase() + text.slice(1);

// "add cfg for utils." -> "Introduce configuration for utilities"
function readable(description, type) {
  let text = capitalized(description.trim()).replace(SHORT_WORD, word => {
    const long = LONG_WORDS[word.toLowerCase()];
    return word[0] === word[0].toUpperCase() ? capitalized(long) : long;
  });
  for (const [opening, better] of Object.entries(OPENINGS[type] || {})) {
    const pattern = new RegExp(opening.endsWith('*') ? `^${opening.slice(0, -1)}` : `^${opening}\\b`, 'i');
    if (!pattern.test(text)) continue;
    text = text.replace(pattern, better);
    break;
  }
  return text.replace(/^[A-Z][a-z]+\b/, word => PRESENT_TENSE[word] || word).replace(/\.$/, '');
}

function entryFor(commit) {
  const scope = commit.scope ? `**${commit.scope}**: ` : '';
  const reverts = commit.undone ? ` (reverts \`${commit.undone}\`)` : '';
  const issues = commit.issues.map(
    number => ` [#${number}]${options.site ? `(${options.site}/issues/${number})` : ''}`
  );
  return `- ${scope}${readable(commit.description, commit.type)}${reverts} ${stamp(commit)}${issues.join('')}`;
}

function sectionFor(commit) {
  if (commit.breaking) return 'Breaking Changes';
  return Object.keys(SECTIONS).find(heading => SECTIONS[heading].includes(commit.type)) || 'Changed';
}

// The "### …" blocks for these commits, as lines; empty when nothing is worth listing.
function entryLines(commits) {
  const entries = Object.fromEntries(Object.keys(SECTIONS).map(heading => [heading, []]));
  const withData = new Set();
  for (const commit of commits) {
    if (commit.isMerge) detail(`Skipping merge commit ${commit.hash}`);
    else if (isNoise(commit)) detail(`Noise commit ${commit.hash}: ${commit.subject}`);
    else entries[sectionFor(commit)].push(entryFor(commit));
    const key = short(commit.hash);
    if (withData.has(key)) continue;
    const data = dataFileEntries(commit);
    if (!data.length) continue;
    entries.Changed.push(...data);
    withData.add(key);
  }
  return Object.entries(entries).flatMap(([heading, lines]) =>
    lines.length ? [`### ${heading}`, ...lines.sort(), ''] : []
  );
}

function unreleasedText(commits) {
  const lines = entryLines(commits);
  if (!lines.length) lines.push('### Changed', '- No unreleased commit entries.');
  return [UNRELEASED, ...lines].join('\n').trimEnd();
}

function releaseText(release, previous) {
  const lines = entryLines(commitsBetween(previous?.hash, release.hash));
  if (!lines.length) {
    lines.push('### Changed', `- Release ${release.version} (hash: \`${release.hash}\`).`);
    const files = filesIn(release.hash);
    if (files.length) lines.push('- Updated files:', ...files.map(file => `  - \`${file}\``));
  }
  const tag = ({ version }) => RELEASE_TAG + version.replace(/^v/i, '');
  const compare =
    options.site && previous ? ` ([compare](${options.site}/compare/${tag(previous)}...${tag(release)}))` : '';
  return [`## [${release.version}] - ${release.date}${compare}`, ...lines].join('\n').trimEnd();
}

// Puts `text` between the parts of `changelog` before `start` and from `end` on.
const splice = (changelog, start, end, text) =>
  `${changelog.slice(0, start).trimEnd()}\n\n${text}\n\n${changelog.slice(end).trimStart()}`;

function withUnreleased(changelog, text) {
  const start = changelog.indexOf(UNRELEASED);
  if (start >= 0) {
    const from = start + UNRELEASED.length;
    const next = changelog.slice(from).search(/\n## \[(?!Unreleased\])/);
    return splice(changelog, start, next < 0 ? changelog.length : from + next + 1, text);
  }
  const first = changelog.search(/^## \[/m);
  return first < 0 ? `${changelog.trimEnd()}\n\n${text}\n` : splice(changelog, first, first, text);
}

function withReleases(changelog, texts) {
  if (!texts.length) return changelog;
  const text = texts.join('\n\n');
  const first = changelog.search(/^## \[(?!Unreleased\]).+\]/m);
  return first < 0 ? `${changelog.trimEnd()}\n\n${text}\n` : splice(changelog, first, first, text);
}

const hashesIn = changelog =>
  new Set(
    [...changelog.matchAll(/hash:\s*\[?`?([0-9a-f]{7,40})`?\]?/gi)].flatMap(([, hash]) => [
      hash.toLowerCase(),
      short(hash)
    ])
  );
const versionsIn = changelog =>
  new Set([...changelog.matchAll(/^## \[(v[\d.]+)\]/gm)].map(([, version]) => version.toLowerCase()));

function updateChangelog(preview) {
  if (!existsSync(options.file)) throw new Error(`${options.file} not found`);
  const original = readFileSync(options.file, 'utf8');
  const commits = latestCommits(options.depth);
  if (!commits.length) {
    caution('No commits found. Is this a git repository with commits?');
    return;
  }
  detail(`Scanned ${commits.length} commits`);

  const releases = findReleases(commits);
  const known = versionsIn(original);
  const missing = releases.filter(release => !known.has(release.version.toLowerCase()));
  detail(`Found ${releases.length} release(s), ${missing.length} new`);

  const texts = missing.map(release => {
    const position = releases.findIndex(other => short(other.hash) === short(release.hash));
    return releaseText(release, releases[position + 1]);
  });
  const changelog = withReleases(original, texts);

  // Everything newer than the latest release that isn't in the file yet.
  const releaseHashes = new Set(releases.map(release => short(release.hash)));
  const latest = commits.findIndex(commit => releaseHashes.has(short(commit.hash)));
  const listed = hashesIn(changelog);
  const fresh = (latest < 0 ? commits : commits.slice(0, latest)).filter(
    commit => !listed.has(short(commit.hash)) && !listed.has(commit.hash.toLowerCase())
  );
  const updated = withUnreleased(changelog, unreleasedText(fresh));

  if (preview) {
    say(`\n${C.bold}--- DRY RUN: CHANGELOG preview ---${C.reset}\n`);
    say(updated);
    say(`\n${C.dim}--- end of preview ---${C.reset}`);
  } else {
    writeFileSync(options.file, updated);
    done(`${options.file} updated`);
  }

  const tally = test => commits.filter(test).length;
  const robots = tally(byRobot);
  const breaking = fresh.filter(commit => commit.breaking).length;
  say('');
  note(`Commits scanned:             ${commits.length}  (full history)`);
  note(`Bot commits filtered:        ${robots}`);
  note(`Merge/noise commits skipped: ${tally(commit => commit.isMerge) + tally(isNoise) - robots}`);
  note(`Release sections added:      ${texts.length}`);
  note(`Unreleased commits added:    ${fresh.length}`);
  if (releases.length) note(`Latest release:              ${releases[0].version} (${releases[0].date})`);
  if (breaking) say(`${C.red}${C.bold}⚠  Breaking changes:         ${breaking}${C.reset}`);
  if (preview) say(`\n${C.yellow}Dry-run mode — ${options.file} was NOT modified.${C.reset}`);
}

// COMMIT_HISTORY.md: one table per file, listing the commits that touched it.
function writeHistory() {
  note('Generating COMMIT_HISTORY.md …');
  const layout = JSON.stringify('%x1e%h%x1f%an%x1f%ad%x1f%s');
  const records = shell(`git log --date=short --pretty=format:${layout} --name-only`).split('\x1e');
  const rows = new Map();
  for (const record of records) {
    const [heading, ...names] = record.trim().split('\n');
    const [hash, author, date, subject] = heading.split('\x1f');
    if (!hash) continue;
    const row = `| ${date} | ${commitLink(hash.slice(0, 7))} | ${author} | ${subject || ''} |`;
    for (const name of names.map(line => line.trim())) {
      if (!name || name.includes('\x1f')) continue;
      if (!rows.has(name)) rows.set(name, []);
      rows.get(name).push(row);
    }
  }
  const tables = [...rows.keys()]
    .sort()
    .map(file =>
      [
        `## \`${file}\``,
        '',
        '| Date | Hash | Author | Description |',
        '|------|------|--------|-------------|',
        ...rows.get(file),
        ''
      ].join('\n')
    );
  const heading = `# Commit History\n\n_Generated on ${new Date().toISOString().slice(0, 10)}_\n`;
  writeFileSync('COMMIT_HISTORY.md', [heading, ...tables].join('\n'));
  done(`Commit history written to COMMIT_HISTORY.md (${rows.size} files)`);
}

function listRecent() {
  const commits = latestCommits(20);
  say(`\n${C.bold}Last ${commits.length} commits:${C.reset}\n`);
  for (const commit of commits) {
    const labels = [`${C.cyan}[${commit.type}]${C.reset}`];
    if (commit.scope) labels.push(`${C.magenta}(${commit.scope})${C.reset}`);
    if (commit.breaking) labels.push(`${C.red}BREAKING${C.reset}`);
    if (byRobot(commit)) labels.push(`${C.dim}[bot]${C.reset}`);
    say(`  ${C.dim}${commit.hash}${C.reset} ${labels.join(' ')} ${commit.description}`);
  }
  say('');
}

const MENU = [
  ['Update CHANGELOG.md (default)', () => updateChangelog(false)],
  ['Preview CHANGELOG changes (dry run)', () => updateChangelog(true)],
  ['Generate Commit History (COMMIT_HISTORY.md)', writeHistory],
  ['Show recent commits', listRecent],
  ['Exit', () => say('Bye!')]
];

async function showMenu() {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  say(`\n${C.bold}linkumori-cli-tool — Interactive Mode${C.reset}\n`);
  MENU.forEach(([label], index) => say(`  ${index + 1}) ${label}`));
  say('');
  const answer = await new Promise(reply => terminal.question(`Select an option [1-${MENU.length}]: `, reply));
  terminal.close();
  const choice = answer.trim();
  const picked = /^[1-5]$/.test(choice) && MENU[choice - 1];
  if (picked) {
    picked[1]();
    return;
  }
  caution(`Unknown choice "${choice}", running default update.`);
  updateChangelog(false);
}

try {
  settle();
  if (shellOr(null, 'git rev-parse --is-inside-work-tree') === null) {
    process.stderr.write(
      `${C.red}Error:${C.reset} Not inside a git repository.\nRun ${C.cyan}git clone${C.reset} first, then try again.\n`
    );
    process.exit(1);
  }
  if (options.historyOnly) writeHistory();
  else if (options.menu) await showMenu();
  else updateChangelog(options.preview);
} catch (error) {
  process.stderr.write(`${C.red}Fatal:${C.reset} ${error.message}\n`);
  if (options.chatty) process.stderr.write(`${error.stack}\n`);
  process.exit(1);
}
