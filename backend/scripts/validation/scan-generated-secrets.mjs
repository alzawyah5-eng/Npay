import {readFile,readdir} from 'node:fs/promises';
import {extname,join} from 'node:path';

process.loadEnvFile('backend/.env');
const secrets=new Set();
for(const [key,value] of Object.entries(process.env)){
  if(!value)continue;
  if(/^PHOTONPAY_(?:PRODUCTION_)?(APP_SECRET|RSA_PRIVATE_KEY|(?:SANDBOX_)?RELAY_SECRET|TOKEN_ENCRYPTION_KEY)$/.test(key))secrets.add(value);
  if(!key.startsWith('NPAY_')&&key!=='N_PAY_DB_URL')continue;
  if(/_(?:KEY|PASSWORD)$/.test(key))secrets.add(value);
  if(key==='N_PAY_DB_URL'||/_(?:DATABASE|MIGRATION)_URL$/.test(key)){
    const url=new URL(value);
    secrets.add(value);
    if(url.password)secrets.add(decodeURIComponent(url.password));
  }
}
const skip=new Set(['.git','.dart_tool','.gradle','.kotlin','.next','build','dist','node_modules','private','test-results','playwright-report','.npm-cache']);
const textFiles=new Set(['.md','.txt','.sql','.ts','.tsx','.mjs','.js','.json','.dart','.ps1','.yml','.yaml','.map','.css','.html','.example','.log']);
let checked=0;
async function visit(directory){
  for(const entry of await readdir(directory,{withFileTypes:true})){
    if(skip.has(entry.name)||entry.isSymbolicLink()||entry.name.startsWith('.env')&&entry.name!=='.env.example')continue;
    const path=join(directory,entry.name);
    if(entry.isDirectory()){await visit(path);continue;}
    if(!entry.isFile()||!textFiles.has(extname(entry.name)))continue;
    const source=await readFile(path,'utf8');checked++;
    if(/-----BEGIN (?:RSA |EC |ENCRYPTED )?PRIVATE KEY-----\s+[A-Za-z0-9+/=]{40,}/.test(source))throw new Error('Private PEM material in '+path);
    for(const secret of secrets)if(source.includes(secret))throw new Error('Private local value in '+path);
  }
}
await visit('.');
try{await visit('master-admin/.next/static');}catch(error){if(error.code!=='ENOENT')throw error;}
console.log('Checked '+checked+' project text files and available dashboard static assets for configured local secret values.');
