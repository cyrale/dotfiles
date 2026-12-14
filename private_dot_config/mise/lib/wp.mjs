// WordPress / Bedrock project detection helpers for the mise tasks.

import path from 'node:path';

import { getWpCorePackage, getWpPackages, hasComposer, hasComposerLock, readComposerJson } from './composer.mjs';
import { exists } from './file.mjs';
import {
  command as cmdLando,
  commandJson as cmdJsonLando,
  getCwd,
  isLandoAppRunning,
  isLandoProject,
  run as runLando,
} from './lando.mjs';
import { prefixedCommands, parallelize } from './proc.mjs';
import { fail, info } from './ui.mjs';

export const BEDROCK = 'bedrock';
export const WORDPRESS = 'wordpress';

export const MANAGED_BY = Object.freeze({
  COMPOSER: 'composer',
  WP_CLI: 'wp-cli',
  UNKNOWN: 'unknown',
});

// WP-CLI run through Lando (`lando wp ...`).
export const { run, command, commandJson } = prefixedCommands(
  { run: runLando, command: cmdLando, commandJson: cmdJsonLando },
  'wp',
);

export async function isInstalled() {
  const result = await command('core', 'is-installed');
  return result.code === 0;
}

export async function getOption(name) {
  const result = await command('option', 'get', name);
  return result?.stdout ?? false;
}

export async function core() {
  const currentVersion = (await command('core', 'version')).stdout.trim();
  const result = await commandJson('core', 'check-update', '--fields=version');
  const updates = Array.isArray(result) ? result : [];
  
  const pkg = (await hasComposer()) ? (await getWpCorePackage()) : null;

  return {
    name: 'wordpress',
    status: 'core',
    update: updates.length > 0,
    version: currentVersion,
    update_version: updates[0]?.version ?? null,
    composer: pkg ? pkg : false,
  };
}

export async function version(options = {}) {
  return (await command('core', 'version', options)).stdout.trim();
}

export async function list(kind, options = {}) {
  if (!['plugin', 'theme'].includes(kind)) return [];

  // Clear cache before list.
  if (kind === 'plugin') {
    await command('transient', 'delete', 'update_plugins', '--network', options);
  } else if (kind === 'theme') {
    await command('transient', 'delete', 'update_themes', '--network', options);
  }

  // List plugins or themes.
  const result = await commandJson(kind, 'list', '--fields=name,status,version,update,update_version', options);
  const packages = (await hasComposer()) ? await getWpPackages(kind) : [];

  if(!result || !Array.isArray(result)) return [];

  const parallel = parallelize();

  const items = await Promise.all(result.map(async (item) => {
    if (item.update === 'available' && item.update_version === '') {
      const dryUpdate = await parallel(() => commandJson(kind, 'update', item.name, '--dry-run', options));

      if (Array.isArray(dryUpdate) && dryUpdate.length === 1) {
        return { ...item, update_version: dryUpdate[0].update_version };
      }
    }

    return item;
  }));

  return items
    .filter((item) => !['must-use', 'dropin'].includes(item.status))
    .map((item) => {
      const pkg = packages.find((p) => p.slug === item.name);
      const managedBy = pkg
        ? MANAGED_BY.COMPOSER
        : item.update === 'available'
          ? MANAGED_BY.WP_CLI
          : MANAGED_BY.UNKNOWN;

      return {
        name: item.name,
        status: (item.status === 'active' || item.status === 'inactive') ? kind : item.status,
        update: item.update === 'available' || (pkg?.update ?? false),
        version: item.version,
        update_version: item.update_version !== '' ? item.update_version : (pkg?.update_version ?? null),
        composer: pkg ? pkg : false,
        managed_by: managedBy,
      };
    });
}

/**
 * Detect the type of the current project.
 *
 * - Bedrock: WordPress core is managed by Composer (roots/wordpress) and lives in web/wp.
 * - WordPress: classic install, core files live directly in the webroot (web/ or the repo root).
 *
 * Returns { type } where type is BEDROCK or WORDPRESS, or null when the current
 * directory is not a supported Lando WordPress project.
 */
export async function detectProject() {
  // Must be a Lando project
  if (!(await isLandoProject())) return null;

  const composer = await readComposerJson();
  // getCwd() reads the Lando project root (via `lando config`), so the project
  // is detected correctly even when the task is run from a sub-directory.
  const projectRoot = await getCwd();

  // Bedrock: core managed by Composer, located in web/wp
  if (composer?.require?.['roots/wordpress'] || (await exists(path.resolve(projectRoot, 'web/wp/wp-load.php')))) {
    return { type: BEDROCK };
  }

  // Classic WordPress: core files directly in the webroot
  for (const root of ['web', '.']) {
    if (await exists(path.resolve(projectRoot, root, 'wp-load.php'))) {
      return { type: WORDPRESS };
    }
  }

  return null;
}

/**
 * Detect the current project and abort when it is not a supported Lando
 * WordPress project. Prints the detected type on success.
 *
 * Returns the detected project ({ type }), so the caller can branch on it.
 */
export async function requireProject() {
  const project = await detectProject();
  if (!project) {
    fail('Not a supported Lando WordPress project (no Lando project or WordPress core detected).');
    process.exit(2);
  }

  if ((await hasComposer()) && !(await hasComposerLock())) {
    fail('composer.lock is missing - the Composer dependencies are not installed.');
    info('Run "lando composer install" first, then re-run this task.');
    process.exit(2);
  }

  const installed = await isInstalled();
  if (!installed) {
    fail('WordPress is not installed.');
    process.exit(2);
  }

  info(`Detected project type: ${project.type}`);
  return project;
}

/**
 * Ensure the Lando app of the current project is running before a command that
 * talks to WordPress through `lando wp`.
 *
 * When the app is stopped, print the command to start it and exit, so the caller
 * never runs a `lando wp` command against a dead container.
 */
export async function requireRunningProject() {
  if (await isLandoAppRunning()) return;

  fail('The Lando project is not running.');
  info('Start it first with: mise run lando:start');
  process.exit(2);
}