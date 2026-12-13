import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const output = 'dist/pages';
mkdirSync(output, { recursive: true });

for (const entry of readdirSync('public', { withFileTypes: true })) {
  if (entry.isFile() && /^admin(?:\.|-)/.test(entry.name)) continue;
  cpSync(join('public', entry.name), join(output, entry.name), { recursive: true });
}

const catalog = JSON.parse(readFileSync('server/catalog.json', 'utf8'));
const registrationSections = JSON.parse(readFileSync('server/registration.json', 'utf8'));
writeFileSync(
  join(output, 'catalog.js'),
  'window.castingCatalog = ' + JSON.stringify({ ...catalog, registrationSections, canManage: false }) + ';\n'
);
writeFileSync(join(output, '.nojekyll'), '');
