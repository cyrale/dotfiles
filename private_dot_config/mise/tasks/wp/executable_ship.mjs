#!/usr/bin/env node

//MISE description="Commit, push and deploy a Lando WordPress project (gated by confirmations)"
//MISE dir="{{cwd}}"
//MISE tools.node = "26"
//MISE output="interleave"
//MISE quiet=true

import {
  branchExists,
  currentBranch,
  getDeployConfig,
  hasChanges,
  isGitRepo,
  warnIfWrongBranch,
} from '../../lib/git.mjs';
import { run } from '../../lib/proc.mjs';
import { chalk, confirm, fail, info, step, success, warn } from '../../lib/ui.mjs';
import { requireProject } from '../../lib/wp.mjs';

const today = () => new Date().toISOString().slice(0, 10);
const CHANGELOG_FILE = process.env.WP_CHANGELOG_FILE ?? 'MAINTENANCE.md';

// Deploy runner: "composer" on the host by default (the Lando container has no
// working SSH to reach the remote host). Override with WP_DEPLOY_CMD, e.g.
// WP_DEPLOY_CMD="lando composer" to run the deployer inside the container.
function deployRunner() {
  const parts = (process.env.WP_DEPLOY_CMD ?? 'composer').trim().split(/\s+/);
  return { command: parts[0], prefix: parts.slice(1) };
}

try {
  await requireProject();
  if (!(await isGitRepo())) {
    fail('Not a git repository. Aborting.');
    process.exit(2);
  }

  const branch = await currentBranch();
  info(`Branch: ${branch}`);

  await warnIfWrongBranch();

  if (!(await hasChanges())) {
    info('Working tree is clean - nothing to commit. Aborting.');
    process.exit(0);
  }

  // 1. Build the commit message (details live in the maintenance changelog)
  const sMsg = step('Preparing the commit message...');
  const message = `chore: maintenance update ${today()}\n\nSee ${CHANGELOG_FILE} for details.`;
  sMsg.done('Commit message ready.');
  console.log(`\n${chalk.bold('Proposed commit message:')}\n`);
  console.log(message);
  console.log('');

  // 2. Commit (confirmation required)
  if (!(await confirm('Create this commit?', { defaultValue: false }))) {
    info('Aborted before committing.');
    process.exit(0);
  }
  await run('git', ['add', '-A']);
  await run('git', ['commit', '-m', message]);

  // 3. Push (confirmation required)
  if (await confirm(`Push branch "${branch}" to origin?`, { defaultValue: true })) {
    await run('git', ['push']);
  } else {
    warn('Push skipped.');
  }

  // 4. Deploy configuration
  const deploy = await getDeployConfig();
  const runner = deployRunner();

  // 5. When the deployer runs inside Lando, make sure the app is running.
  if (runner.command === 'lando' && (deploy.staging.available || deploy.production.available)) {
    const s = step('Ensuring the project is running...');
    await run('mise', ['run', 'lando:start']);
    s.done('Project is running.');
  }

  // 6. Staging deploy (only when configured AND on the staging branch)
  if (deploy.staging.available && deploy.staging.script) {
    if (branch === deploy.staging.branch) {
      if (await confirm(`Deploy to STAGING? (${runner.command} ${[...runner.prefix, deploy.staging.script].join(' ')})`, { defaultValue: true })) {
        const s = step('Deploying to staging...');
        await run(runner.command, [...runner.prefix, deploy.staging.script]);
        s.done('Staging deployed.');
      } else {
        warn('Staging deploy skipped.');
      }
    } else {
      warn(`Staging skipped: branch "${branch}" is not the staging branch "${deploy.staging.branch}".`);
    }
  } else {
    info('No staging deploy configured - skipping.');
  }

  // 7. Merge the current branch into the production branch (only if it makes sense)
  const prodBranch = deploy.production.branch;
  if (branch !== prodBranch && (await branchExists(branch)) && (await branchExists(prodBranch))) {
    if (await confirm(`Merge "${branch}" into "${prodBranch}" and push?`, { defaultValue: false })) {
      const s = step(`Merging "${branch}" into "${prodBranch}"...`);
      await run('git', ['checkout', prodBranch]);
      await run('git', ['merge', '--no-edit', branch]);
      await run('git', ['push']);
      s.done(`Merged into "${prodBranch}".`);
    } else {
      warn('Merge skipped.');
    }
  }

  // 8. Production deploy
  if (deploy.production.available && deploy.production.script) {
    if (await confirm(`Deploy to PRODUCTION? (${runner.command} ${[...runner.prefix, deploy.production.script].join(' ')})`, { defaultValue: false })) {
      const s = step('Deploying to production...');
      await run(runner.command, [...runner.prefix, deploy.production.script]);
      s.done('Production deployed.');
    } else {
      warn('Production deploy skipped.');
    }
  } else {
    info('No production deploy configured - skipping.');
  }

  // 9. Switch back to the working branch
  const back = deploy.staging.branch;
  if ((await currentBranch()) !== back && (await branchExists(back))) {
    if (await confirm(`Switch back to "${back}"?`, { defaultValue: true })) {
      await run('git', ['checkout', back]);
    }
  }

  success('\nShip complete.');
} catch (error) {
  fail(error.message);
  process.exit(1);
}
