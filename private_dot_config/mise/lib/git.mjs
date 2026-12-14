// Git helpers and deploy configuration for the mise tasks.

import { readFile } from 'node:fs/promises';
import { readComposerJson } from './composer.mjs';
import { capture, output } from './proc.mjs';
import { confirm, info, warn } from './ui.mjs';

async function readTextFile(path) {
  try {
    return await readFile(path, 'utf8');
  } catch {
    return null;
  }
}

export async function isGitRepo() {
  const result = await capture('git', ['rev-parse', '--is-inside-work-tree']);
  return result.code === 0 && result.stdout.trim() === 'true';
}

export async function currentBranch() {
  return (await output('git', ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
}

export async function branchExists(name) {
  const result = await capture('git', ['show-ref', '--verify', '--quiet', `refs/heads/${name}`]);
  return result.code === 0;
}

/**
 * Return the expected working branch: `develop` when it exists, `main` otherwise.
 */
async function workingBranch() {
  return (await branchExists('develop')) ? 'develop' : 'main';
}

/**
 * Compare the current branch with the expected working branch.
 * Returns { current, expected, ok }.
 */
export async function checkWorkingBranch() {
  const expected = await workingBranch();
  const current = await currentBranch();
  return { current, expected, ok: current === expected };
}

export async function hasChanges() {
  const out = await output('git', ['status', '--porcelain', '--untracked-files=all']);
  return out.split('\n').filter(Boolean).length > 0;
}

/**
 * Warn (and ask to continue) when the current branch is not the expected working
 * branch. Does nothing outside a git repository, or when already on the expected
 * branch. Exits with code 1 when the user declines to continue.
 */
export async function warnIfWrongBranch() {
  if (!(await isGitRepo())) return;

  const branch = await checkWorkingBranch();
  if (branch.ok) return;

  warn(`You are on branch "${branch.current}" but the working branch is "${branch.expected}".`);
  if (!(await confirm(`Continue on "${branch.current}" anyway?`, { defaultValue: false }))) {
    info(`Aborted. Switch to "${branch.expected}" first.`);
    process.exit(1);
  }
}

function hostSection(yaml, stage) {
  if (!yaml) return null;
  const start = yaml.search(new RegExp(`^\\s{2}${stage}:\\s*$`, 'm'));
  if (start === -1) return null;
  const rest = yaml.slice(start + 1);
  const next = rest.search(/^\s{2}\w+:\s*$/m);
  return next === -1 ? rest : rest.slice(0, next);
}

/**
 * Read the deploy configuration (from composer.json scripts and .deploy/hosts.yml).
 * Returns { staging: {available, script, branch}, production: {...} }.
 */
export async function getDeployConfig() {
  const composer = await readComposerJson();
  const scripts = composer?.scripts ?? {};
  const yaml = await readTextFile('.deploy/hosts.yml');

  const build = (stage, scriptName, fallbackBranch) => {
    const section = hostSection(yaml, stage);
    const branch = section?.match(/^\s*branch:\s*(\S+)/m)?.[1] ?? fallbackBranch;
    return {
      available: Boolean(scripts[scriptName]) || section !== null,
      script: scripts[scriptName] ? scriptName : null,
      branch,
    };
  };

  return {
    staging: build('staging', 'deploy:staging', 'develop'),
    production: build('production', 'deploy:production', 'main'),
  };
}
