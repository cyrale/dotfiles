// Shared text parsing helpers for the mise tasks.

/**
 * Drop PHP notice/deprecation lines that some commands (via Lando / WP-CLI)
 * print to stdout before their actual output.
 */
function stripPhpNotices(text) {
  return text
    .split('\n')
    .filter((line) => !/^(Deprecated|Warning|Notice|Strict Standards|Fatal error|Parse error):/.test(line.trimStart()))
    .join('\n');
}

/**
 * Parse JSON from an output that may contain leading/trailing noise
 * (e.g. Lando / WP-CLI printing extra lines around the JSON).
 * Handles both objects ({...}) and arrays ([...]).
 * Returns null when no valid JSON is found.
 */
export function parseJsonLoose(text) {
  if (typeof text !== 'string') return null;

  const cleaned = stripPhpNotices(text).trim();
  if (cleaned === '') return null;

  try {
    return JSON.parse(cleaned);
  } catch {
    // Fall back to the first {...} or [...] block below.
  }

  for (const [open, close] of [['{', '}'], ['[', ']']]) {
    const start = cleaned.indexOf(open);
    const end = cleaned.lastIndexOf(close);
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        // try the next delimiter pair
      }
    }
  }

  return null;
}

/**
 * Extract the first http(s) URL found in a string, or null.
 */
export function extractUrl(text) {
  const match = text.match(/https?:\/\/[^\s'"]+/);
  return match ? match[0] : null;
}
