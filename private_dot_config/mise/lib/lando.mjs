// Lando / Docker / OrbStack helpers for the mise tasks.

import { isDockerRunning } from './docker.mjs';
import { binCommands, splitOptions } from './proc.mjs';

// The global proxy service, as reported by `lando list`.
const LANDO_PROXY_SERVICE = 'proxy';
const LANDO_GLOBAL_APP = '_global_';
const LANDO_SERVICE_KIND = 'service';

export const { run, command, commandJson } = binCommands('lando');

/**
 * Return true when a `lando list` entry is the global proxy service.
 *
 * The proxy is identified by three keys: `service === 'proxy'`,
 * `app === '_global_'` and `kind === 'service'`.
 */
export function isLandoProxy(service) {
  return service?.service === LANDO_PROXY_SERVICE
    && service?.app === LANDO_GLOBAL_APP
    && service?.kind === LANDO_SERVICE_KIND;
}

export async function getCwd() {
  const config = await commandJson('config');
  if (!config) return null;

  return config?.landoFileConfig?.root ?? '';
}

/**
 * Return true if the current directory is a Lando project.
 * `lando info` is avoided here since it fails when the app is stopped too.
 */
export async function isLandoProject() {
  const config = await commandJson('config');
  return config !== false && config.landoFileConfig?.project !== undefined;
}

/**
 * Return true if the app of the current project is running.
 * `lando info` fails when the app is not started.
 *
 * Accepts an optional trailing `{ fresh: true }` to bypass the exec cache.
 */
export async function isLandoAppRunning(...args) {
  const [, options] = splitOptions(args);
  if (!(await isDockerRunning())) return false;

  const config = await commandJson('config', options);
  if (!config) return false;

  const project = config.landoFileConfig?.project;
  if (!project) return false;

  const services = await commandJson('list', options);
  if (!services) return false;

  return services.some((s) => s.app === project && s.running);
}

/**
 * Return true if at least one Lando app (proxy excluded) is running.
 *
 * Accepts an optional trailing `{ fresh: true }` to bypass the exec cache, e.g.
 * after stopping an app so the list reflects the new state.
 */
export async function hasRunningLandoApps(...args) {
  const [, options] = splitOptions(args);
  const services = await commandJson('list', options);
  if (!services) return false;

  return services.some((c) => c.running && !isLandoProxy(c));
}
