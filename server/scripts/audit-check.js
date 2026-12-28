#!/usr/bin/env node
/**
 * `npm audit --omit=dev` with a short, reasoned list of exceptions.
 *
 * Fails on any advisory of high or critical severity that is not listed in
 * ACCEPTED. Advisories are matched by id, so a new one on the same package
 * still fails. Remove an entry as soon as a fixed version exists.
 */
const { spawnSync } = require('node:child_process');

/**
 * domutils <= 4.0.2 (reached through cheerio): denial of service with deeply
 * nested HTML. The only fix is domutils 4.x, which cheerio 1.x cannot use
 * (tested 2026-12-28: css-select and cheerio-select break). The ERP only
 * parses the supplier's own site, read-only. Accepted by Daniel, 2026-12-28.
 */
const ACCEPTED = new Set([
  'GHSA-42h4-gpjh-8xhf',
  'GHSA-qx47-vpjg-465w',
  'GHSA-f3vc-4w2g-4762',
  'GHSA-5pwf-qwq7-cwxj',
  'GHSA-pvqx-4ghw-x6gp',
  'GHSA-67qx-9g9r-35qr',
]);

const run = spawnSync('npm', ['audit', '--omit=dev', '--json'], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
  shell: process.platform === 'win32',
});
let report;
try {
  report = JSON.parse(run.stdout);
} catch {
  console.error('npm audit did not return JSON:\n' + (run.stderr || run.stdout));
  process.exit(1);
}
if (report.error) {
  console.error('npm audit failed: ' + (report.error.summary || 'unknown error'));
  process.exit(1);
}

const found = new Map();
for (const [name, vuln] of Object.entries(report.vulnerabilities ?? {})) {
  for (const via of vuln.via) {
    if (typeof via === 'string') continue;
    if (via.severity !== 'high' && via.severity !== 'critical') continue;
    const id = via.url.split('/').pop();
    if (!ACCEPTED.has(id)) found.set(id, `${name}: ${via.title} (${via.url})`);
  }
}

if (found.size > 0) {
  console.error('Unaccepted high or critical advisories:');
  for (const line of found.values()) console.error(' - ' + line);
  process.exit(1);
}
console.log(`npm audit: no high or critical advisories beyond the ${ACCEPTED.size} accepted.`);
