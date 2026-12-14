#!/usr/bin/env node

//MISE description="Start OrbStack (if needed) and the Lando app"
//MISE dir="{{cwd}}"
//MISE tools.node = "26"
//MISE output="interleave"
//MISE quiet=true

import { isDockerRunning, run as runDocker, start, waitForDocker } from '../../lib/docker.mjs';
import { isLandoAppRunning, isLandoProject, run as runLando } from '../../lib/lando.mjs';
import { output } from '../../lib/proc.mjs';
import { fail, info, spinner, step, success } from '../../lib/ui.mjs';

const startedAt = Date.now();
const elapsed = () => `${((Date.now() - startedAt) / 1000).toFixed(1)}s`;

try {
  const s1 = step('Checking the Lando project');
  const check = spinner('Reading the Lando configuration...');
  const isProject = await isLandoProject();
  check.done();
  if (!isProject) {
    fail('Not a Lando project, nothing to start.');
    process.exit(2);
  }
  s1.done('Lando project detected.');

  const s2 = step('Making sure Docker is running');
  if (await isDockerRunning()) {
    s2.done('Docker is already running.');
  } else {
    info('Starting OrbStack...');
    await start();
    const wait = spinner('Waiting for the Docker daemon...');
    await waitForDocker();
    wait.done();
    s2.done('OrbStack is ready.');
  }

  const s3 = step('Selecting the OrbStack Docker context');
  const currentContext = (await output('docker', ['context', 'show'])).trim();
  if (currentContext === 'orbstack') {
    s3.done('Already using the "orbstack" context.');
  } else {
    info(`Switching the Docker context from "${currentContext}" to "orbstack".`);
    await runDocker('context', 'use', 'orbstack');
    s3.done('Docker context switched to "orbstack".');
  }

  const s4 = step('Starting the Lando app');
  const status = spinner('Checking the Lando app status...');
  const running = await isLandoAppRunning();
  status.done();
  if (running) {
    s4.done('Lando app already running.');
  } else {
    await runLando('start');
    s4.done('Lando app started.');
  }

  success(`\nProject is up in ${elapsed()}.`);
} catch (error) {
  fail(error.message);
  process.exit(1);
}
