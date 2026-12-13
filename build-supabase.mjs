import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const entry = 'supabase/functions/casting-api/index.ts';
let source = readFileSync(entry, 'utf8');
const base = JSON.stringify(JSON.parse(readFileSync('supabase/functions/casting-api/catalog.json', 'utf8')));
const registration = JSON.stringify(JSON.parse(readFileSync('supabase/functions/casting-api/registration.json', 'utf8')));
source = source
  .replace("import base from './catalog.json' with { type: 'json' };", `const base = ${base};`)
  .replace("import registrationSections from './registration.json' with { type: 'json' };", `const registrationSections = ${registration};`);
const output = 'dist/supabase/casting-api.ts';
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, source);
console.log(`Built ${output}`);
