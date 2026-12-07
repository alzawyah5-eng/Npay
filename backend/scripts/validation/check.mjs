import {readdir,readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {resolve,sep} from 'node:path';
const root=resolve('.'),files=[];
async function visit(path){for(const entry of await readdir(path,{withFileTypes:true})){if(['node_modules','.npm-cache','.next','dist','private','.dart_tool','.gradle','.kotlin','build','.git'].includes(entry.name))continue;const full=resolve(path,entry.name);if(entry.isDirectory())await visit(full);else files.push(full);}}
await visit(root);let checked=0;
for(const file of files){if(file.endsWith('.mjs')){const result=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});if(result.status)throw new Error(result.stderr);checked++;}if(['master-admin','agent-mobile'].some(dir=>file.startsWith(resolve(dir)+sep))&&/\.(tsx?|dart)$/.test(file)){const source=await readFile(file,'utf8');if(/from\s+['"].*backend\/(api|database|packages\/(?!contracts))/.test(source))throw new Error(`Private backend import: ${file}`);}}
console.log(`Syntax and frontend boundary checks passed (${checked} JavaScript modules). This custom check is not a full ESLint/Dart analysis.`);
