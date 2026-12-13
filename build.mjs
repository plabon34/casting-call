import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, extname } from 'node:path';

const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.webp':'image/webp' };
const files = {};
function include(directory) {
  for (const entry of readdirSync(directory, {withFileTypes:true})) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) { include(path); continue; }
    const type = types[extname(path)];
    if (!type) throw new Error('Unexpected public file: ' + path);
    files['/' + relative('public',path).replaceAll('\\','/')] = [type,readFileSync(path).toString('base64')];
  }
}
include('public');
mkdirSync('dist/server',{recursive:true});
const source = 'const registrationSections='+readFileSync('server/registration.json','utf8')+';\n'+readFileSync('server/registration.js','utf8')+'\n'+readFileSync('server/worker.js','utf8');
writeFileSync('dist/server/index.js', 'const assets = '+JSON.stringify(files)+';\nconst base = '+readFileSync('server/catalog.json','utf8')+';\n'+source);
mkdirSync('dist/.openai',{recursive:true});
writeFileSync('dist/.openai/hosting.json',readFileSync('.openai/hosting.json'));
