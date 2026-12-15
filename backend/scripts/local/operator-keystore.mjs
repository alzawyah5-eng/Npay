import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';

const directory=new URL('../../private/local-issuer/',import.meta.url);
const path=new URL('authority.dpapi',directory);
function dpapi(data,protect){
  if(process.platform!=='win32')throw Error('The local issuer requires the Npay Windows account.');
  const method=protect?'Protect':'Unprotect';
  const script="$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); "+
    "$value=[System.Security.Cryptography.ProtectedData]::"+method+"($bytes,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser); "+
    "[Console]::Out.Write([Convert]::ToBase64String($value))";
  try{
    const result=Buffer.from(execFileSync('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',script],
      {input:data.toString('base64'),encoding:'utf8',windowsHide:true,stdio:['pipe','pipe','pipe'],timeout:15000}),'base64');
    if(protect?result.length<=32:result.length!==32)throw Error();
    return result;
  }
  catch{throw Error('Unable to access the Windows user-protected issuer key.');}
}
export async function operatorKey(create=false,keyFile=path){
  if(keyFile===path)await mkdir(directory,{recursive:true});
  let encrypted;
  try{encrypted=await readFile(keyFile);}catch(e){
    if(e.code!=='ENOENT'||!create)throw Error('Local issuer key unavailable. Use auth:init under its Windows account.');
    const secret=randomBytes(32);
    try{await writeFile(keyFile,dpapi(secret,true),{flag:'wx',mode:0o600});return secret;}
    catch(err){if(err.code!=='EEXIST')throw err;encrypted=await readFile(keyFile);}
  }
  const secret=dpapi(encrypted,false);
  if(secret.length!==32)throw Error('Invalid local issuer key.');
  return secret;
}

function invitationPath(id){
  if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))throw Error('Invalid enrollment identifier.');
  return new URL('invite-'+id+'.dpapi',directory);
}
export async function saveInvitation(id,invitation){
  const sealed=dpapi(Buffer.from(invitation,'base64url'),true);
  await writeFile(invitationPath(id),sealed,{flag:'wx',mode:0o600});
}
export async function readInvitation(id){
  let sealed;
  try{sealed=await readFile(invitationPath(id));}catch(e){if(e.code==='ENOENT')return null;throw e;}
  return dpapi(sealed,false).toString('base64url');
}
