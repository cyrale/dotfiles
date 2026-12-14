#!/usr/bin/env node

//MISE description="Update a Lando WordPress project (core, plugins, themes, translations)"
//MISE dir="{{cwd}}"
//MISE tools.node = "26"
//MISE output="interleave"
//MISE quiet=true

import { buildEntry, diffState, prependChangelog, wpSnapshotState } from '../../lib/changelog.mjs';
import { getPackages, IGNORED_MAJORS, run as runComposer } from '../../lib/composer.mjs';
import { warnIfWrongBranch } from '../../lib/git.mjs';
import { confirm, fail, info, spinner, step, success, warn } from '../../lib/ui.mjs';
import { BEDROCK, list, MANAGED_BY, requireProject, requireRunningProject, run as runWp } from '../../lib/wp.mjs';

const CHANGELOG_FILE = process.env.WP_CHANGELOG_FILE ?? 'MAINTENANCE.md';
const today = () => new Date().toISOString().slice(0, 10);

async function preflightWpCliUpdates() {
  const [plugins, themes] = await Promise.all([
    list('plugin', { fresh: true }),
    list('theme', { fresh: true }),
  ]);
  const wpPlugins = plugins
    .filter((plugin) => plugin.update && plugin.managed_by === MANAGED_BY.WP_CLI)
    .map((plugin) => plugin.name);
  const wpThemes = themes
    .filter((theme) => theme.update && theme.managed_by === MANAGED_BY.WP_CLI)
    .map((theme) => theme.name);

  if (wpPlugins.length > 0) await runWp('plugin', 'update', ...wpPlugins, '--dry-run');
  if (wpThemes.length > 0) await runWp('theme', 'update', ...wpThemes, '--dry-run');
  await runWp('core', 'update-db', '--dry-run');
  await runWp('language', 'core', 'update', '--dry-run');
  await runWp('language', 'plugin', 'update', '--all', '--dry-run');
  await runWp('language', 'theme', 'update', '--all', '--dry-run');
}

let before;
let updateStarted = false;
let updateCompleted = false;
let changelogHandled = false;

try {
  await requireRunningProject();
  const project = await requireProject();
  await warnIfWrongBranch();

  // Capture the state before the updates (used for the maintenance changelog)
  const sBefore = step('Capturing the current versions...');
  const beforeSpin = spinner('Reading core, plugins and themes...');
  before = await wpSnapshotState();
  beforeSpin.done();
  sBefore.done('Current versions captured.');

  // Check for major version bumps BEFORE any update, so we do not end up with
  // half-applied updates (core updated but composer.json still pinned).
  if (project.type === BEDROCK) {
    const s = step('Checking for major version bumps...');
    const spin = spinner('Running composer outdated...');
    const majors = (await getPackages()).filter((pkg) => pkg.major && !IGNORED_MAJORS.includes(pkg.name));
    spin.done();

    if (majors.length > 0) {
      const majorUpdates = majors.map((pkg) => `  - ${pkg.name}: ${pkg.version} -> ${pkg.update_version}`).join('\n');
      warn(`Major upgrades available - composer.json may need to be adjusted:\n${majorUpdates}`);
      if (!(await confirm('Continue the update anyway (ignoring these major upgrades)?', { defaultValue: false }))) {
        warn('Edit the version constraints in composer.json, then re-run: mise run wp:update');
        process.exit(1);
      }
      info('Continuing without these major upgrades.');
    }
    s.done('No blocking major version bump.');
  }

  const sPreflight = step('Preflighting update commands...');
  const preflightSpin = spinner('Checking Composer and WP-CLI update plans...');
  try {
    if (project.type === BEDROCK) await runComposer('update', '--dry-run');
    await preflightWpCliUpdates();
  } catch (error) {
    preflightSpin.error('Preflight failed; no updates have been applied.');
    throw error;
  }
  preflightSpin.done();
  sPreflight.done('Available dry-runs passed.');
  if (project.type !== BEDROCK) {
    warn('WP-CLI cannot dry-run the WordPress core file update; it will still run for real.');
  }
  warn('Dry-runs are previews, not guarantees; the database preview cannot validate a schema change from core files that have not yet been updated.');

  updateStarted = true;
  if (project.type === BEDROCK) {
    const s = step('Updating Composer dependencies (core, plugins, themes)...');
    await runComposer('update');
    s.done('Composer dependencies updated.');
  } else {
    const s = step('Updating WordPress core...');
    await runWp('core', 'update');
    s.done('WordPress core updated.');
  }

  const sDb = step('Updating the WordPress database...');
  await runWp('core', 'update-db');
  sDb.done('Database is up to date.');

  // Update only extensions with an update available from WP-CLI.
  const sPlugins = step('Updating WP-CLI-managed plugins...');
  const plugins = await list('plugin', { fresh: true });
  const wpPlugins = plugins.filter((plugin) => plugin.managed_by === MANAGED_BY.WP_CLI).map((plugin) => plugin.name);
  const composerPlugins = plugins.filter((plugin) => plugin.managed_by === MANAGED_BY.COMPOSER);
  const unknownPlugins = plugins.filter((plugin) => plugin.managed_by === MANAGED_BY.UNKNOWN);
  if (wpPlugins.length > 0) {
    await runWp('plugin', 'update', ...wpPlugins);
  }
  sPlugins.done(
    wpPlugins.length > 0
      ? `${wpPlugins.length} plugin(s) updated${composerPlugins.length ? `, ${composerPlugins.length} managed by Composer skipped` : ''}${unknownPlugins.length ? `, ${unknownPlugins.length} with no detected manager skipped` : ''}.`
      : `No WP-CLI plugin updates available (${composerPlugins.length} managed by Composer, ${unknownPlugins.length} with no detected manager).`,
  );

  const sThemes = step('Updating WP-CLI-managed themes...');
  const themes = await list('theme', { fresh: true });
  const wpThemes = themes.filter((theme) => theme.managed_by === MANAGED_BY.WP_CLI).map((theme) => theme.name);
  const composerThemes = themes.filter((theme) => theme.managed_by === MANAGED_BY.COMPOSER);
  const unknownThemes = themes.filter((theme) => theme.managed_by === MANAGED_BY.UNKNOWN);
  if (wpThemes.length > 0) {
    await runWp('theme', 'update', ...wpThemes);
  }
  sThemes.done(
    wpThemes.length > 0
      ? `${wpThemes.length} theme(s) updated${composerThemes.length ? `, ${composerThemes.length} managed by Composer skipped` : ''}${unknownThemes.length ? `, ${unknownThemes.length} with no detected manager skipped` : ''}.`
      : `No WP-CLI theme updates available (${composerThemes.length} managed by Composer, ${unknownThemes.length} with no detected manager).`,
  );

  const sLangCore = step('Updating core translations...');
  await runWp('language', 'core', 'update');
  sLangCore.done('Core translations updated.');

  const sLangPT = step('Updating plugin and theme translations...');
  await runWp('language', 'plugin', 'update', '--all');
  await runWp('language', 'theme', 'update', '--all');
  sLangPT.done('Plugin and theme translations updated.');
  updateCompleted = true;

  // Write the maintenance changelog
  const sLog = step('Updating the maintenance log...');
  const afterSpin = spinner('Reading the new versions...');
  let after;
  try {
    after = await wpSnapshotState();
  } catch (error) {
    afterSpin.error('Could not read the new versions.');
    throw error;
  }
  afterSpin.done();
  const changes = diffState(before, after);

  if (changes.length === 0) {
    changelogHandled = true;
    sLog.skip('Nothing changed - changelog left untouched.');
  } else {
    const entry = buildEntry(changes, today());
    console.log(`\n${entry}\n`);
    if (await confirm(`Append this entry to ${CHANGELOG_FILE}?`, { defaultValue: true })) {
      changelogHandled = true;
      await prependChangelog(CHANGELOG_FILE, entry);
      sLog.done(`Changelog entry added to ${CHANGELOG_FILE}.`);
    } else {
      changelogHandled = true;
      sLog.skip('Changelog entry skipped.');
    }
  }

  success('\nUpdates done. Run "mise run wp:verify" to smoke-test the site.');
} catch (error) {
  if (updateStarted && !changelogHandled && before) {
    try {
      warn('The update did not complete. Checking which version changes were applied...');
      const after = await wpSnapshotState();
      const changes = diffState(before, after);

      if (changes.length === 0) {
        changelogHandled = true;
        info('No version changes detected; no partial changelog entry is needed.');
      } else {
        const label = updateCompleted ? today() : `${today()} (partial update - failed)`;
        const entry = buildEntry(changes, label);
        console.log(`\n${entry}\n`);
        if (await confirm(`Append the changes applied before the failure to ${CHANGELOG_FILE}?`, { defaultValue: true })) {
          changelogHandled = true;
          await prependChangelog(CHANGELOG_FILE, entry);
          warn(`Partial changelog entry added to ${CHANGELOG_FILE}.`);
        } else {
          changelogHandled = true;
          warn('Partial changelog entry skipped.');
        }
      }
    } catch (changelogError) {
      warn(`Could not record the partial update in the changelog: ${changelogError.message}`);
    }
  }

  fail(error.message);
  process.exit(1);
}
