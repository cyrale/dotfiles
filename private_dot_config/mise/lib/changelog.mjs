// Maintenance changelog helpers (snapshot, diff, write) for the mise tasks.

import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { capture } from './proc.mjs';
import { list, version as wpVersion } from './wp.mjs';

const TITLE = '# Maintenance log';

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Capture the current WordPress state: core version and plugin/theme versions.
 * Uses WP-CLI through Lando, so it covers both Composer-managed and
 * manually-installed plugins/themes.
 */
export async function wpSnapshotState() {
  const core = await wpVersion({ fresh: true });

  const plugins = await list('plugin', {fresh: true});
  const themes = await list('theme', {fresh: true});

  const toMap = (list) => Object.fromEntries(list.map((item) => [item.name, item.version]));

  return { core, plugins: toMap(plugins), themes: toMap(themes) };
}

/**
 * Compare two snapshots and return a list of { type, name, from, to } changes.
 * - type: 'core' | 'plugins' | 'themes'
 * - name: the element name (WordPress, plugin slug, theme slug)
 * - from: the starting version (null when the element is new)
 * - to: the ending version
 */
export function diffState(before, after) {
  const changes = [];

  if (before.core && after.core && before.core !== after.core) {
    changes.push({ type: 'core', name: 'WordPress', from: before.core, to: after.core });
  }

  const diffMap = (type, oldMap, newMap) => {
    for (const [name, version] of Object.entries(newMap)) {
      const old = oldMap[name];
      if (old === version) continue;
      changes.push({ type, name, from: old ?? null, to: version });
    }
  };

  diffMap('plugins', before.plugins, after.plugins);
  diffMap('themes', before.themes, after.themes);

  return changes;
}

const SECTION_TITLES = { core: 'Core', plugins: 'Plugins', themes: 'Themes' };

/**
 * Build a Markdown changelog entry with one table per category (core, plugins,
 * themes), each listing the element and its starting/ending versions.
 *
 * Example:
 *
 *   ## 2026-10-14
 *
 *   ### Core
 *
 *   | Element | From | To |
 *   | --- | --- | --- |
 *   | WordPress | 6.5.2 | 6.7.1 |
 */
export function buildEntry(changes, date) {
  const order = ['core', 'plugins', 'themes'];
  const groups = new Map();
  for (const change of changes) {
    if (!groups.has(change.type)) groups.set(change.type, []);
    groups.get(change.type).push(change);
  }

  const lines = [`## ${date}`];
  for (const type of order) {
    if (!groups.has(type)) continue;

    lines.push('');
    lines.push(`### ${SECTION_TITLES[type] ?? type}`);
    lines.push('');
    lines.push('| Element | From | To |');
    lines.push('| --- | --- | --- |');
    for (const change of groups.get(type)) {
      lines.push(`| ${change.name} | ${change.from ?? '-'} | ${change.to ?? '-'} |`);
    }
  }

  return lines.join('\n');
}

/**
 * Prepend an entry to the changelog file, creating it with a title when missing.
 */
export async function prependChangelog(file, entry) {
  let content = '';
  if (await exists(file)) content = await readFile(file, 'utf8');

  let updated;
  if (content.trim() === '') {
    updated = `${TITLE}\n\n${entry}\n`;
  } else if (content.includes(TITLE)) {
    updated = content.replace(TITLE, `${TITLE}\n\n${entry}`);
  } else {
    updated = `${TITLE}\n\n${entry}\n\n${content}`;
  }

  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, updated, 'utf8');
}
