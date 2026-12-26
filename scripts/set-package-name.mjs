#!/usr/bin/env node
/* Set PlayFlimer's package/app name in every place at once.
 * Usage: node scripts/set-package-name.mjs com.yourcompany.playflimer [AppDisplayName]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const pkgName = process.argv[2];
if (!pkgName) {
  console.error('Usage: node scripts/set-package-name.mjs <packageName> [appName]');
  process.exit(1);
}
const appName = process.argv[3];

const cfgPath = join(root, 'config.json');
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
cfg.packageName = pkgName;
if (appName) cfg.appName = appName;
writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');

const pkgPath = join(root, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
pkg.name = pkgName.toLowerCase();
if (appName) pkg.description = `${appName} — streaming web app powered by the MovieBox REST API`;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

console.log(`Package name set to ${pkgName}${appName ? ` (display name ${appName})` : ''}`);
