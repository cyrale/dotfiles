#!/usr/bin/env node

//MISE description="Stop the Lando app, and OrbStack when nothing else is running"
//MISE dir="{{cwd}}"
//MISE tools.node = "26"
//MISE output="interleave"
//MISE quiet=true

import { countRunningContainers, isDockerRunning, stop } from '../../lib/docker.mjs';
import {
  hasRunningLandoApps,
  isLandoAppRunning,
  isLandoProject,
  run as runLando,
} from '../../lib/lando.mjs';
import { fail, info, spinner, step, success } from '../../lib/ui.mjs';

const startedAt = Date.now();
const elapsed = () => `${((Date.now() - startedAt) / 1000).toFixed(1)}s`;

try {
  const s1 = step('Checking the environment');
  if (!(await isDockerRunning())) {
    fail('Docker is not running, nothing to stop.');
    process.exit(1);
  }
  const env = spinner('Reading the Lando configuration...');
  const isProject = await isLandoProject();
  env.done();
  if (!isProject) {
    fail('Not a Lando project, nothing to stop.');
    process.exit(1);
  }
  s1.done('Environment is ready.');

  const s2 = step('Stopping the Lando app');
  const status = spinner('Checking the Lando app status...');
  const running = await isLandoAppRunning();
  status.done();
  if (!running) {
    s2.warn('Lando app not running.');
  } else {
    await runLando('stop');
    s2.done('Lando app stopped.');
  }

  const s3 = step('Cleaning up the Lando proxy');
  const proxy = spinner('Checking for other Lando apps...');
  // fresh: the app was just stopped, so bypass the cached `lando list`.
  const others = await hasRunningLandoApps({ fresh: true });
  proxy.done();
  if (others) {
    s3.warn('Other Lando apps are still running - keeping the proxy.');
  } else {
    info('No Lando app left - powering off the proxy.');
    await runLando('poweroff');
    s3.done('Proxy powered off.');
  }

  const s4 = step('Releasing Docker');
  const remaining = await countRunningContainers();
  if (remaining > 0) {
    s4.warn(`Docker kept alive: ${remaining} other container(s) still running.`);
  } else {
    info('No container left - stopping OrbStack.');
    await stop();
    s4.done('OrbStack stopped.');
  }

  success(`\nDone in ${elapsed()}.`);
} catch (error) {
  fail(error.message);
  process.exit(1);
}
