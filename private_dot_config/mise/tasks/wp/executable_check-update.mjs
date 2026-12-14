#!/usr/bin/env node

//MISE description="Report everything that can be updated on a Lando WordPress project (read-only)"
//MISE dir="{{cwd}}"
//MISE tools.node = "26"
//MISE output="interleave"
//MISE quiet=true

import { getOutdatedPackages, hasComposer } from '../../lib/composer.mjs';
import { warnIfWrongBranch } from '../../lib/git.mjs';
import { chalk, fail, info, spinner, step, success, warn } from '../../lib/ui.mjs';
import { core as wpCore, list as wpList, MANAGED_BY, requireProject, requireRunningProject } from '../../lib/wp.mjs';

const sections = [];

function section(title, lines) {
  if (lines.length === 0) return;
  sections.push({ title, lines });
}

try {
  await requireRunningProject();
  await requireProject();
  await warnIfWrongBranch();

  const composer = await hasComposer();

  // WordPress checks (core + WP-managed plugins/themes), always available.
  const sWp = step('Checking WordPress core, plugins and themes');
  const wpSpin = spinner('Running "wp core/plugin/theme list"...');
  
  const [core, plugins, themes] = await Promise.all([
    wpCore(),
    wpList('plugin'),
    wpList('theme'),
  ]);

  wpSpin.done();
  sWp.done('WordPress checks done.');

  // Composer checks, only when composer.json is present.
  let packages = [];
  if (composer) {
    const sComposer = step('Checking outdated packages');
    const composerSpin = spinner('Running "composer outdated"...');

    const wpPackageNames = [core, ...plugins, ...themes].filter((item) => item.composer).map((item) => item.composer.name);
    const outdatedPackages = await getOutdatedPackages();

    packages = outdatedPackages
      .filter((pkg) => !wpPackageNames.some((name) => name === pkg.name)) 
      .map((pkg) => ({
        name: pkg.name,
        status: 'package',
        update: true,
        version: pkg.version,
        update_version: pkg.update_version,
        composer: pkg,
        managed_by: MANAGED_BY.COMPOSER,
      }));

    composerSpin.done();
    sComposer.done('Composer checks done.');
  }

  const updatePlugins = plugins.filter((p) => p.update);
  const updateThemes = themes.filter((t) => t.update);

  const formatPkg = (pkg) => {
    const managerMsg = pkg.managed_by;
    const privateMsg = pkg.composer?.private ? ', private repo' : '';

    const msg = `  - ${pkg.name} ${pkg.version || '?'} -> ${pkg.update_version || '?'}  (${managerMsg}${privateMsg})`;

    if(pkg.composer?.pinned) {
      return chalk.dim(msg + ' [locked]');
    } else if (pkg.composer && pkg.update_version !== pkg.composer.update_version) {
      return chalk.red(msg + ` [update repo: ${pkg.composer.update_version ?? pkg.update_version}${pkg.composer.homepage ? ` - ${pkg.composer.homepage}` : ''}]`);
    }

    return msg;
  }
  
  // 1. Core
  if (core.update) {
    section('Core', [`  - WordPress ${core.version || '?'} -> ${core.update_version || '?'}`]);
  }

  // 2. Plugins (Composer + WP), with a source tag
  if (updatePlugins.length > 0) {
    section('Plugins', updatePlugins.map(formatPkg));
  }

  // 3. Themes (Composer + WP), same logic as plugins
  if (updateThemes.length > 0) {
    section('Themes', updateThemes.map(formatPkg));
  }

  // 4. All the other Composer packages (not a WP plugin/theme, not the core)
  if (composer && packages.length > 0) {
    section('Other packages', packages.map(formatPkg));
  }

  // Summary
  console.log('');
  if (sections.length === 0) {
    success('Everything is up to date. Nothing to update on this site.');
    process.exit(0);
  }

  console.log(chalk.bold('Updates available on this site:'));
  for (const { title, lines } of sections) {
    console.log('');
    console.log(chalk.bold.cyan(`### ${title}`));
    for (const line of lines) console.log(line);
  }
  console.log('');
  warn(`${sections.reduce((n, s) => n + s.lines.length, 0)} update(s) available across ${sections.length} section(s).`);
  info('Run "mise run wp:update" to apply them.');
} catch (error) {
  fail(error.message);
  process.exit(1);
}
