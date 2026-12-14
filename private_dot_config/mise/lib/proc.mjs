// Shared process helpers for the mise tasks.

import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

import { parseJsonLoose } from './text.mjs';

const execFileAsync = promisify(execFile);

// Cache of in-flight and settled command executions, keyed by command + args.
// Stores promises (not results) so concurrent identical calls share one process.
const execCache = new Map();

const cacheKey = (command, args) => JSON.stringify([command, args]);

/**
 * Cached execFile. Resolves with { stdout, stderr }, rejects with the original error.
 * Failures are not kept: the entry is removed so the next identical call retries.
 */
function cachedExec(command, args, { fresh = false } = {}) {
  const key = cacheKey(command, args);

  // fresh: drop any existing entry so a new process is spawned
  // (the new result then replaces it in the cache for later calls)
  if (fresh) {
    execCache.delete(key);
  }

  if (!execCache.has(key)) {
    const promise = execFileAsync(command, args, { maxBuffer: 32 * 1024 * 1024 }).catch((error) => {
      execCache.delete(key);
      throw error;
    });

    execCache.set(key, promise);
  }

  return execCache.get(key);
}

/**
 * Run a command with inherited stdio (output visible in the terminal).
 * Rejects if the command exits with a non-zero code.
 */
export function run(command, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit' });

    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(' ')} ${signal ? `killed by signal ${signal}` : `exited with code ${code}`}`));
    });
  });
}

/**
 * Run a command and capture its output without throwing on non-zero exit codes.
 * Returns { code, stdout, stderr }.
 */
export async function capture(command, args = [], options = {}) {
  try {
    const { stdout, stderr } = await cachedExec(command, args, options);
    return { code: 0, stdout, stderr };
  } catch (error) {
    return {
      code: typeof error.code === 'number' ? error.code : 1,
      stdout: error.stdout ?? '',
      stderr: error.stderr ?? '',
    };
  }
}

/**
 * Run a command and return its stdout, throwing on a non-zero exit code.
 */
export async function output(command, args = [], options = {}) {
  const { stdout } = await cachedExec(command, args, options);
  return stdout;
}

/**
 * Return true if the given command succeeds (exit code 0), false otherwise.
 */
export async function succeeds(command, args = []) {
  try {
    await execFileAsync(command, args);
    return true;
  } catch {
    return false;
  }
}

/**
 * Split a variadic argument list into [args, options].
 *
 * A plain object (non-null, non-array) in the last position is treated as the
 * options bag and removed from the arguments. This lets every wrapper accept an
 * optional trailing `{ fresh: true }` without changing existing call sites.
 */
export function splitOptions(args) {
  const last = args[args.length - 1];
  if (last && typeof last === 'object' && !Array.isArray(last)) {
    return [args.slice(0, -1), last];
  }

  return [args, {}];
}

/**
 * Run a command and return `{ code, stdout, stderr }`, or `false` on a non-zero
 * exit code. `options` (e.g. `{ fresh: true }`) is forwarded to the exec cache.
 */
export async function command(bin, args = [], options = {}) {
  const result = await capture(bin, args, options);
  if (result.code !== 0) return false;

  return result;
}

/**
 * Run a command with `--format=json` and parse its JSON output. Returns `false`
 * when the command fails, so callers can branch on a falsy value.
 */
export async function commandJson(bin, args = [], options = {}) {
  const result = await command(bin, [...args, '--format=json'], options);
  if (!result) return false;

  // parseJsonLoose tolerates the PHP notices/deprecations that WP-CLI (via
  // Lando) may print around the JSON payload. Fall back to `false` (not `null`)
  // so callers that destructure the result keep working.
  return parseJsonLoose(result.stdout) ?? false;
}

/**
 * Build `{ run, command, commandJson }` helpers bound to a binary.
 *
 * `run` inherits stdio and rejects on failure. The captured helpers accept a
 * variadic argument list with an optional trailing options bag (see
 * `splitOptions`), so callers can pass `{ fresh: true }` to bypass the exec
 * cache.
 */
export function binCommands(bin) {
  return {
    run: (...args) => run(bin, args),
    command(...args) {
      const [cmdArgs, options] = splitOptions(args);
      return command(bin, cmdArgs, options);
    },
    commandJson(...args) {
      const [cmdArgs, options] = splitOptions(args);
      return commandJson(bin, cmdArgs, options);
    },
  };
}

/**
 * Re-bind `{ run, command, commandJson }` helpers so every call is prefixed
 * with a fixed argument, e.g. `prefixedCommands(lando, 'wp')` turns
 * `run('plugin', 'update')` into `lando wp plugin update`.
 */
export function prefixedCommands(commands, prefix) {
  return {
    run: (...args) => commands.run(prefix, ...args),
    command: (...args) => commands.command(prefix, ...args),
    commandJson: (...args) => commands.commandJson(prefix, ...args),
  };
}

/**
 * Execute tasks in parallel.
 */
export function parallelize(max = 3) {
  let active = 0;
  const queue = [];

  const next = () => {
    if (active >= max || queue.length === 0) return;

    active++;
    
    const { fn, resolve, reject } = queue.shift();
    
    fn().then(resolve, reject).finally(() => {
      active--;
      next();
    });
  };

  return (fn) =>
    new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject });
      next();
    });
}