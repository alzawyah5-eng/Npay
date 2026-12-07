import {readdir,writeFile} from 'node:fs/promises';
import {relative,resolve} from 'node:path';
const excluded=new Set(['node_modules','.npm-cache','.next','dist','private','build','.dart_tool','.gradle','.kotlin','test-results','previous-results','playwright-report','.git']),files=[];
async function visit(path){for(const e of await readdir(path,{withFileTypes:true})){if(excluded.has(e.name)||e.name==='.env'||e.name.endsWith('.tsbuildinfo'))continue;const full=resolve(path,e.name);if(e.isDirectory())await visit(full);else files.push(relative('.',full).replaceAll('\\','/'));}}
await visit('.');if(!files.includes('backend/docs/changed-files.txt'))files.push('backend/docs/changed-files.txt');files.sort();await writeFile('FILE-TREE.txt',`Npay/\n${files.map(f=>`  ${f}`).join('\n')}\n`);
const originals=new Set(['.gitignore','README.md','FILE-TREE.txt','backend/.env.example','backend/README.md','backend/api/README.md','agent-mobile/README.md','master-admin/README.md']);
const changed=files.filter(f=>originals.has(f)||(!f.endsWith('/README.md')&&!/^backend\/docs\/(0[1-9]-|10-|11-|decisions\/0001-)/.test(f)));
await writeFile('backend/docs/changed-files.txt',`Actual source/document changes relative to the initial scaffold (no Git checkout).\nIgnored generated runtime data excluded.\n\n${changed.map(f=>`${originals.has(f)?'modified':'added'}  ${f}`).join('\n')}\n`);console.log(`Inventory: ${files.length} source/documentation files; ${changed.length} additions/modifications; runtime data excluded.`);
