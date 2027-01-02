#!/usr/bin/env bun
/*
 * Linkumori — scripts/git-workflow.js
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
 * Interactive git helper for maintainers (npm run gh): branches, stashes,
 * commits and pushes from one menu.
 */
import { execSync } from 'node:child_process';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output, argv } from 'node:process';

const capture = command => execSync(command, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const show = command => execSync(command, { stdio: 'inherit' });
const lines = text =>
  text
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
const yes = answer => ['y', 'yes'].includes(answer.toLowerCase());

const currentBranch = () => capture('git rev-parse --abbrev-ref HEAD');
const isDirty = () => capture('git status --porcelain').length > 0;

function stashExists() {
  try {
    return capture('git stash list -n 1').length > 0;
  } catch {
    return false;
  }
}

const localBranches = () => lines(capture("git for-each-ref refs/heads --format='%(refname:short)'"));

function remoteBranches() {
  try {
    return lines(capture("git for-each-ref refs/remotes --format='%(refname:short)'")).filter(
      name => !name.endsWith('/HEAD')
    );
  } catch {
    return [];
  }
}

// Local branches first, then remote ones, each with the label shown in menus.
function branchChoices() {
  const locals = localBranches().map(name => ({ type: 'local', name, ref: name, display: `local: ${name}` }));
  const remotes = remoteBranches().map(ref => {
    const slash = ref.indexOf('/');
    return {
      type: 'remote',
      name: slash === -1 ? ref : ref.slice(slash + 1),
      remote: slash === -1 ? ref : ref.slice(0, slash),
      ref,
      display: `remote: ${ref}`
    };
  });
  return [...locals, ...remotes];
}

const prompt = async (rl, question) => (await rl.question(question)).trim();

// Prints a numbered menu and returns the chosen item; Enter picks the default.
async function pick(rl, title, items, fallback = 0) {
  if (!items.length) throw new Error(`No options available for: ${title}`);
  console.log(`\n${title}`);
  items.forEach((item, index) => console.log(`${index + 1}. ${item}${index === fallback ? ' (default)' : ''}`));
  for (;;) {
    const answer = await prompt(rl, `Select [1-${items.length}] (enter for ${fallback + 1}): `);
    if (!answer) return items[fallback];
    const number = Number(answer);
    if (Number.isInteger(number) && number >= 1 && number <= items.length) return items[number - 1];
    console.log('Invalid selection. Try again.');
  }
}

async function pickBranch(rl, title, choices, fallback = 0) {
  if (!choices.length) throw new Error(`No branches available for: ${title}`);
  const label = await pick(
    rl,
    title,
    choices.map(choice => choice.display),
    fallback
  );
  const chosen = choices.find(choice => choice.display === label);
  if (!chosen) throw new Error('Invalid branch selection.');
  return chosen;
}

const currentBranchIndex = (choices, current) =>
  Math.max(
    choices.findIndex(choice => choice.type === 'local' && choice.name === current),
    0
  );

async function pickRemote(rl) {
  const remotes = lines(capture('git remote'));
  if (!remotes.length) {
    console.error('No git remotes configured. Add a remote first.');
    process.exit(1);
  }
  return pick(rl, 'Choose remote:', remotes, Math.max(remotes.indexOf('origin'), 0));
}

const PUSH_MODES = [
  ['normal', 'normal', ''],
  ['set-upstream', 'set-upstream (-u)', '-u '],
  ['force-with-lease', 'force-with-lease', '--force-with-lease ']
];

async function pickPushMode(rl, preferred = 'normal') {
  const label = await pick(
    rl,
    'Choose push mode:',
    PUSH_MODES.map(([, text]) => text),
    Math.max(
      PUSH_MODES.findIndex(([mode]) => mode === preferred),
      0
    )
  );
  return PUSH_MODES.find(([, text]) => text === label)?.[0] || 'normal';
}

function push(remote, target, mode) {
  const flag = PUSH_MODES.find(([name]) => name === mode && name !== 'normal')?.[2] || '';
  show(`git push ${flag}${remote} ${target}`);
}

async function askUntil(rl, question, problem) {
  for (;;) {
    const answer = await prompt(rl, question);
    const issue = problem(answer);
    if (!issue) return answer;
    console.log(issue);
  }
}

// On a branch: pushes it. On a detached HEAD: asks which remote branch to push HEAD to.
async function pushCurrent(rl, remote, branch, mode) {
  if (branch !== 'HEAD') {
    push(remote, branch, mode);
    return;
  }
  const target = await askUntil(rl, 'Detached HEAD: push to remote branch name (e.g. main or gitea-beta): ', name =>
    !name ? 'Branch name is required.' : /\s/.test(name) ? 'Branch name cannot contain spaces.' : ''
  );
  push(remote, `HEAD:refs/heads/${target}`, mode);
}

async function commitAndPush(rl) {
  const branch = currentBranch();
  console.log(`Current branch: ${branch}`);
  const remote = await pickRemote(rl);
  console.log(`Selected remote: ${remote}`);
  if (branch === 'HEAD') console.log('Detached HEAD detected: skipping pull --rebase step.');
  else {
    // Local changes are set aside while rebasing onto the remote, then restored.
    let stashed = false;
    if (isDirty()) {
      show('git stash push --include-untracked -m "git-workflow-temp-stash"');
      stashed = stashExists();
    }
    try {
      show(`git pull --rebase ${remote} ${branch}`);
    } finally {
      if (stashed) show('git stash pop');
    }
  }
  if (!isDirty()) {
    console.log('No changes to commit.');
    return;
  }
  const message = await askUntil(rl, 'Commit message: ', text => (text ? '' : 'Commit message is required.'));
  show('git add -A');
  show(`git commit -m ${JSON.stringify(message)}`);
  await pushCurrent(rl, remote, branch, await pickPushMode(rl, 'normal'));
}

async function createBranch(rl) {
  const choices = branchChoices();
  const base = await pickBranch(
    rl,
    'Choose base branch for new branch:',
    choices,
    currentBranchIndex(choices, currentBranch())
  );
  const name = await askUntil(rl, 'New branch name: ', text => (text ? '' : 'Branch name cannot be empty.'));
  show(`git switch -c ${name} ${base.ref}`);
  console.log(`Created and switched to branch: ${name}`);
  if (!yes(await prompt(rl, 'Push this branch now? (y/N): '))) return;
  const remote = await pickRemote(rl);
  push(remote, name, await pickPushMode(rl, 'set-upstream'));
}

async function pushOnly(rl) {
  const branch = currentBranch();
  console.log(`Current branch: ${branch}`);
  const remote = await pickRemote(rl);
  await pushCurrent(rl, remote, branch, await pickPushMode(rl, 'normal'));
}

async function checkout(rl) {
  const current = currentBranch();
  const choices = branchChoices();
  const chosen = await pickBranch(rl, 'Choose branch to checkout:', choices, currentBranchIndex(choices, current));
  if (chosen.type === 'local' && chosen.name === current) console.log(`Already on branch: ${chosen.name}`);
  else if (chosen.type === 'local' || localBranches().includes(chosen.name)) show(`git switch ${chosen.name}`);
  else show(`git switch --track ${chosen.ref}`);
}

async function deleteBranch(rl) {
  const current = currentBranch();
  const choices = branchChoices().filter(choice => !(choice.type === 'local' && choice.name === current));
  if (!choices.length) {
    console.log('No branches available to delete.');
    return;
  }
  const chosen = await pickBranch(rl, 'Choose branch to delete:', choices, 0);
  if (chosen.type === 'remote') {
    if (yes(await prompt(rl, `Delete remote branch "${chosen.ref}" from remote "${chosen.remote}"? (y/N): `)))
      show(`git push ${chosen.remote} --delete ${chosen.name}`);
    else console.log('Delete cancelled.');
    return;
  }
  if ((await pick(rl, 'Delete mode:', ['safe (-d)', 'force (-D)'], 0)) !== 'safe (-d)') {
    show(`git branch -D ${chosen.name}`);
    return;
  }
  try {
    show(`git branch -d ${chosen.name}`);
  } catch {
    console.log(`Safe delete failed for "${chosen.name}" (usually because it is not fully merged).`);
    if (yes(await prompt(rl, 'Force delete with -D instead? (y/N): '))) show(`git branch -D ${chosen.name}`);
    else console.log('Delete cancelled.');
  }
}

async function menu(rl, title, entries) {
  const chosen = await pick(
    rl,
    title,
    entries.map(([label]) => label),
    0
  );
  const flow = entries.find(([label]) => label === chosen)?.[1];
  if (flow) return flow(rl);
  console.log('Exit.');
}

const mainMenu = rl =>
  menu(rl, 'Choose action:', [
    ['commit + push', commitAndPush],
    ['create branch', createBranch],
    ['push', pushOnly],
    ['checkout', checkout],
    ['delete branch', deleteBranch],
    ['exit']
  ]);
const checkoutMenu = rl =>
  menu(rl, 'Checkout manager:', [['checkout branch', checkout], ['delete branch', deleteBranch], ['back']]);

const COMMANDS = {
  '': mainMenu,
  'branch-create': createBranch,
  'commit-push': commitAndPush,
  push: pushOnly,
  checkout,
  'checkout-menu': checkoutMenu,
  delete: deleteBranch
};

const USAGE = [
  ['', 'full interactive menu'],
  ['commit-push', 'commit + push flow'],
  ['branch-create', 'create branch flow'],
  ['push', 'push flow'],
  ['checkout', 'checkout flow'],
  ['checkout-menu', 'checkout + delete flow'],
  ['delete', 'delete branch flow']
];

function usage() {
  console.log('Interactive Git Workflow CLI');
  console.log('');
  console.log('Usage:');
  for (const [command, what] of USAGE)
    console.log(`  ${`bun ./scripts/git-workflow.js ${command}`.trimEnd().padEnd(44)} # ${what}`);
}

async function main() {
  try {
    capture('git rev-parse --git-dir');
  } catch {
    console.error('Not inside a git repository.');
    process.exit(1);
  }
  const command = (argv[2] || '').trim();
  if (['--help', '-h', 'help'].includes(command)) {
    usage();
    return;
  }
  const rl = readline.createInterface({ input, output });
  try {
    if (Object.hasOwn(COMMANDS, command)) await COMMANDS[command](rl);
    else {
      console.error(`Unknown command: ${command}`);
      usage();
      process.exitCode = 1;
    }
  } finally {
    rl.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
