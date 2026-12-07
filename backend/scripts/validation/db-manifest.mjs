import {readFile,readdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const directory=new URL('../../database/dedicated/',import.meta.url);
const files=(await readdir(directory)).filter(x=>x.endsWith('.sql')).sort();
const manifest=await Promise.all(files.map(async filename=>({sequence:parseInt(filename,10),filename,
 sha256:createHash('sha256').update(await readFile(new URL(filename,directory))).digest('hex'),mode:'transaction',postgresMajor:17})));
const path=new URL('manifest.json',directory);
const existing=JSON.parse(await readFile(path,'utf8').catch(e=>{if(e.code==='ENOENT')return '[]';throw e;}));
for(const [i,migration] of existing.entries()){
  const candidate=manifest[i];
  if(!candidate || Object.keys(candidate).some(key=>candidate[key]!==migration[key]))throw new Error('Immutable migration manifest differs at '+migration.filename);
}
for(const [i,row] of manifest.entries())if(row.sequence!==i+4)throw new Error('Missing or duplicate migration number');
if(manifest.length>existing.length)await writeFile(path,JSON.stringify(manifest,null,2)+'\n');
