// Shared console UI helpers (colors via chalk, prompts, spinner) for the mise tasks.

import process from 'node:process';
import { createInterface } from 'node:readline/promises';

import chalk from 'chalk';

const ICON = { success: '✓', warn: '⚠', fail: '✗' };

let stepIndex = 0;

/**
 * Print a numbered step header and start a timer for that step.
 * Returns { done(message), skip(message) } to report the outcome, suffixed with
 * the step duration, e.g. "✓ Lando project detected. (2.1s)".
 */
export function step(title) {
  stepIndex += 1;

  const startedAt = Date.now();
  const took = () => `${((Date.now() - startedAt) / 1000).toFixed(1)}s`;
  console.log((stepIndex <= 1 ? '' : '\n') + `${chalk.blue.bold(`[${stepIndex}]`)} ${chalk.bold(title)}`);

  return {
    /** Report a successful outcome, suffixed with the step duration. */
    done(message) {
      if (message) success(`${message} (${took()})`);
    },
    /** Report a neutral outcome, suffixed with the step duration. */
    skip(message) {
      if (message) info(`${message} (${took()})`);
    },
    /** Report a warning outcome, suffixed with the step duration. */
    warn(message) {
      if (message) warn(`${message} (${took()})`);
    },
  };
}

export function info(message) {
  console.log(message);
}

// Prefix the icon on the first line, keeping any leading blank lines.
function emit(stream, color, icon, message) {
  const text = String(message);
  const leading = text.match(/^\n*/)[0];
  stream.write(`${leading}${color(`${icon} ${text.slice(leading.length)}`)}\n`);
}

export function success(message) {
  emit(process.stdout, chalk.green, ICON.success, message);
}

export function warn(message) {
  emit(process.stdout, chalk.yellow, ICON.warn, message);
}

export function fail(message) {
  emit(process.stderr, chalk.red, ICON.fail, message);
}

/**
 * Animated spinner with an elapsed-time counter, for long or silent operations.
 * Written to stderr so it never interferes with a command's stdout.
 * Degrades to a single log line when stderr is not a TTY.
 *
 * Usage:
 *   const spin = spinner('Doing something slow...');
 *   await somethingSlow();
 *   spin.done('All good.');   // or spin.error('It failed.')
 */
export function spinner(message) {
  const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  const enabled = Boolean(process.stderr.isTTY);
  const startedAt = Date.now();
  let frame = 0;
  let timer = null;

  const render = () => {
    const seconds = ((Date.now() - startedAt) / 1000).toFixed(0);
    process.stderr.write(`\r\x1b[K${chalk.cyan(frames[frame++ % frames.length])} ${message} (${seconds}s)`);
  };

  if (enabled) {
    render();
    timer = setInterval(render, 80);
  } else {
    info(message);
  }

  const clear = () => {
    if (timer) clearInterval(timer);
    if (enabled) process.stderr.write('\r\x1b[K');
  };

  return {
    /** Stop the spinner, optionally printing a success message. */
    done(okMessage) {
      clear();
      if (okMessage) success(okMessage);
    },
    /** Stop the spinner, optionally printing an error message. */
    error(errMessage) {
      clear();
      if (errMessage) fail(errMessage);
    },
  };
}

/**
 * Ask the user to confirm something.
 *
 * - Set WP_ASSUME_YES=1 to answer "yes" to every prompt (automation/CI).
 * - When stdin is not a TTY (non-interactive), the default value is returned
 *   instead of blocking.
 */
export async function confirm(question, { defaultValue = false } = {}) {
  if (process.env.WP_ASSUME_YES === '1') {
    info(`${question} -> yes (WP_ASSUME_YES=1)`);
    return true;
  }

  if (!process.stdin.isTTY) {
    warn(`${question} -> ${defaultValue ? 'yes' : 'no'} (non-interactive, using default)`);
    return defaultValue;
  }

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const hint = defaultValue ? ' [Y/n]' : ' [y/N]';
    const answer = (await rl.question(`${chalk.bold(question)}${hint} `)).trim().toLowerCase();
    if (answer === '') return defaultValue;
    return ['y', 'yes', 'o', 'oui'].includes(answer);
  } finally {
    rl.close();
  }
}

export { chalk };
