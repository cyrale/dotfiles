// Composer helpers (composer.json / composer.lock) for the mise tasks.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

import { run as runLando, command as cmdLando, commandJson as cmdJsonLando } from './lando.mjs';
import { binCommands, prefixedCommands } from './proc.mjs';

// A package is considered "private" (served by satispress) when its vendor is
// `satispress`, or when its dist/source URL points to a satispress repository
// declared in composer.json.
const SATISPRESS_VENDOR = 'satispress/';

// Composer package types that map to a WordPress plugin/theme installation.
const WORDPRESS_PLUGIN_TYPE = 'wordpress-plugin';
const WORDPRESS_THEME_TYPE = 'wordpress-theme';

// Comma-separated composer packages to ignore in the major-upgrade check,
// e.g. WP_IGNORE_MAJORS="roots/bedrock-autoloader,roots/wp-config".
export const IGNORED_MAJORS = (process.env.WP_IGNORE_MAJORS ?? '')
  .split(',')
  .map((name) => name.trim())
  .filter(Boolean);

// Composer run directly (no Lando), for host-level Composer.
export const {
  run: runDirect,
  command: commandDirect,
  commandJson: commandDirectJson,
} = binCommands('composer');

// Composer run through Lando (`lando composer ...`).
export const { run, command, commandJson } = prefixedCommands(
  { run: runLando, command: cmdLando, commandJson: cmdJsonLando },
  'composer',
);

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return null;
  }
}

export function readComposerJson() {
  return readJson(path.resolve(process.cwd(), 'composer.json'));
}

function readComposerLock() {
  return readJson(path.resolve(process.cwd(), 'composer.lock'));
}

/**
 * Return true when the current project has a composer.json (Bedrock or a
 * Composer-enabled WordPress install). Classic WordPress projects without
 * Composer return false, so callers can skip the Composer-only checks.
 */
export async function hasComposer() {
  return (await readComposerJson()) !== null;
}

/**
 * Return true when the current project has a composer.lock, i.e. the Composer
 * dependencies have been installed. Composer commands fail when it is missing,
 * so callers can bail out early with a helpful message.
 */
export async function hasComposerLock() {
  return (await readComposerLock()) !== null;
}

/**
 * Return true when a Composer version constraint pins an exact version, e.g.
 * "6.7.0", "=6.7.0" or "v6.7.0". Range constraints ("^6.7", "~6.7", ">=6.7",
 * "6.*", "*") return false.
 *
 * Pinned constraints are used to freeze a plugin (typically when the client does
 * not pay for its license), so these plugins must not be flagged as "to update".
 */
export function isPinnedConstraint(constraint) {
  const value = String(constraint ?? '').trim().replace(/^[=v\s]+/, '');
  return /^\d+(\.\d+)*$/.test(value);
}

export async function getPackages() {
  const [
    composer,
    lock,
    { installed: outdated = [] },
    { installed: majorOutdated = [] },
  ] = await Promise.all([
    readComposerJson(),
    readComposerLock(),
    commandJson('outdated', '--direct'),
    commandJson('outdated', '--direct', '--major-only'),
  ]);

  const toPackage = (options = {}) => (([name, constraint]) => ({
    ...{
      name,
      slug: name.split('/').pop(),
      constraint,
      dev: false,
      type: null,
      homepage: null,
      update: false,
      major: false,
      version: null,
      update_version: null,
      private: false,
      pinned: isPinnedConstraint(constraint),
    },
    ...options
  }));

  const packages = [
    ...Object.entries(composer.require ?? {}).map(toPackage()),
    ...Object.entries(composer['require-dev'] ?? {}).map(toPackage({ dev: true }))
  ].map((pkg) => {
    const lockPkg = (lock?.[pkg.dev ? 'packages-dev' : 'packages'] ?? []).find((p) => p.name === pkg.name);
    if(!lockPkg) return pkg;

    const outdatedPkg = outdated.find((p) => p.name === pkg.name);
    const majorPkg = majorOutdated.find((p) => p.name === pkg.name);
  
    return {
      ...pkg,
      type: lockPkg?.type ?? null,
      homepage: lockPkg?.homepage ?? null,
      version: lockPkg?.version ?? null,
      update: Boolean(outdatedPkg),
      major: Boolean(majorPkg),
      update_version: outdatedPkg?.latest ?? null,
      private: isPrivatePackage(pkg),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  return packages
}

function isPrivatePackage(pkg) {
  return pkg.name.startsWith(SATISPRESS_VENDOR);
}

export async function getWpCorePackage() {
  const packages = await getPackages();
  return packages.find((pkg) => pkg.name === 'roots/wordpress') ?? null;
}

export async function getWpPackages(kind) {
  if (['plugin', 'theme'].indexOf(kind) === -1) return [];
  
  const type = kind === 'plugin' ? WORDPRESS_PLUGIN_TYPE : WORDPRESS_THEME_TYPE;

  return (await getPackages()).filter((pkg) => pkg.type === type);
}

/**
 * Return the packages that have a newer version available in the configured
 * repositories (e.g. Satispress), via `composer outdated --format=json`.
 *
 * This looks at the remote repositories, so it tells whether a private plugin
 * was republished upstream (on the Satispress repo) but not yet pulled locally.
 *
 * Options:
 *   - majorOnly: only SemVer-major updates (`--major-only`).
 */
export async function getOutdatedPackages({ majorOnly = false } = {}) {
  return (await getPackages()).filter((p) => (p.update && (!majorOnly || p.major)));
}
