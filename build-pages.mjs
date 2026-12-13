import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const output = 'dist/pages';
mkdirSync(output, { recursive: true });

for (const entry of readdirSync('public', { withFileTypes: true })) {
  cpSync(join('public', entry.name), join(output, entry.name), { recursive: true });
}

const catalog = JSON.parse(readFileSync('server/catalog.json', 'utf8'));
const registrationSections = JSON.parse(readFileSync('server/registration.json', 'utf8'));
writeFileSync(
  join(output, 'catalog.js'),
  'window.castingCatalog = ' + JSON.stringify({ ...catalog, registrationSections, canManage: true }) + ';\n'
);
const adminUrl = './admin-login.html';
const indexPath = join(output, 'index.html');
const index = readFileSync(indexPath, 'utf8')
  .replace(
    '<div class="cc-header-actions">',
    `<div class="cc-header-actions"><a class="cc-button cc-small" href="${adminUrl}">Admin login</a>`
  )
  .replace('href="/admin">Admin panel</a>', `href="${adminUrl}">Admin login</a>`);
writeFileSync(indexPath, index);
writeFileSync(join(output, '.nojekyll'), '');
