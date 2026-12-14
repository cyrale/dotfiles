#!/usr/bin/env node

//MISE description="Smoke-test the local Lando WordPress site"
//MISE dir="{{cwd}}"
//MISE tools.node = "26"
//MISE output="interleave"
//MISE quiet=true

import { capture } from '../../lib/proc.mjs';
import { extractUrl } from '../../lib/text.mjs';
import { fail, spinner, step } from '../../lib/ui.mjs';
import { getOption, requireProject, requireRunningProject } from '../../lib/wp.mjs';

try {
  await requireRunningProject();
  await requireProject();

  const sUrl = step('Checking the WordPress installation');
  const homeSpin = spinner('Reading the site URL...');
  const home = await getOption('home');
  homeSpin.done();

  const homeUrl = extractUrl(home);
  if (!homeUrl) {
    fail('Could not read the site URL (wp option get home).');
    process.exit(1);
  }
  sUrl.done(`Site URL: ${homeUrl}`);

  const sCurl = step('Requesting the home page');
  const curlSpin = spinner('Checking website...')
  // -k: Lando serves HTTPS with a self-signed certificate
  const response = await capture('curl', ['-ksS', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', '30', homeUrl]);
  const status = response.stdout.trim();
  curlSpin.done();

  if (status !== '200') {
    fail(`KO - the site answered HTTP ${status || 'no response'} (curl exit code ${response.code}).`);
    process.exit(1);
  }

  sCurl.done(`The site answered HTTP ${status}.`);
} catch (error) {
  fail(error.message);
  process.exit(1);
}
