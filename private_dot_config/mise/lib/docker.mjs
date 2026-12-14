import { binCommands, succeeds } from './proc.mjs';

export const { run, command, commandJson } = binCommands('docker');

/**
 * Wait until the Docker daemon answers, or throw after the timeout.
 */
export async function waitForDocker(timeoutMs = 60_000) {
  const start = Date.now();

  while (Date.now() - start < timeoutMs) {
    if (await command('info')) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw new Error('Timed out waiting for the Docker daemon.');
}

/**
 * Return true if the Docker daemon is running.
 */
export async function isDockerRunning() {
  return succeeds('docker', ['info']);
}

/**
 * Return true if OrbStack is running.
 */
export function isOrbstackRunning() {
  return succeeds('orb', ['status']);
}

/**
 * Start the Docker daemon if it is not already running. Throws on failure.
 */
export async function start() {
  if (await isOrbstackRunning()) return true;
  return succeeds('orb', ['start']);
}


/**
 * Stop the Docker daemon if it is running. Throws on failure.
 */
export async function stop() {
  if (!(await isOrbstackRunning())) return true;
  return succeeds('orb', ['stop']);
}

/**
 * Return the number of running Docker containers.
 */
export async function countRunningContainers() {
  const result = await command('ps', '-q');
  if (!result) return 0;
  
  return result.stdout.split('\n').filter(Boolean).length;
}