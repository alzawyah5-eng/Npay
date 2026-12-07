$ErrorActionPreference = 'Stop'
$backend = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).ProviderPath
$folder = Get-Item -LiteralPath (Join-Path $backend 'private') -Force
if ($folder.LinkType) { throw 'Unexpected private directory.' }
$file = Join-Path $folder.FullName 'payout-wallet-hmac-v1.key'
$operator = [Security.Principal.WindowsIdentity]::GetCurrent().User
$sid = [Security.Principal.SecurityIdentifier]
if ($operator.Value -ne (Get-Acl -LiteralPath $folder.FullName).GetOwner($sid).Value) {
  throw 'Run this command as the Npay directory owner.'
}
function Test-WalletKeyAcl($acl) {
  $rules = @($acl.GetAccessRules($true,$true,$sid))
  if (!$acl.AreAccessRulesProtected -or $acl.GetOwner($sid).Value -ne $operator.Value -or
      $rules.Count -ne 1 -or $rules[0].IdentityReference.Value -ne $operator.Value -or
      $rules[0].IsInherited -or $rules[0].AccessControlType -ne 'Allow') {throw 'Wallet key ACL mismatch.'}
}
if (Test-Path -LiteralPath $file) {
  $item=Get-Item -LiteralPath $file -Force
  if ($item.LinkType -or $item.Length -ne 32) {throw 'Unexpected existing wallet key. Restore from a protected backup.'}
  Test-WalletKeyAcl (Get-Acl -LiteralPath $file)
  Write-Output 'Existing wallet HMAC key has the expected length and owner-only access.'
  return
}
Push-Location -LiteralPath $backend
try {
  @'
import {accountPool} from './database/accounts.mjs';
const pool=accountPool(process.env);
try {
  const {rows:[r]}=await pool.query("SELECT current_database() AS db,current_user AS role,EXISTS(SELECT FROM npay_app.payout_checks) AS has_orders");
  if(r.db!=='npay_local'||r.role!=='npay_accounts'||r.has_orders)throw Error();
} catch {console.error('Cannot initialize a missing key. Confirm the database or restore the original key for enrolled orders.');process.exitCode=1;}
finally {await pool.end();}
'@ | node --env-file=.env --input-type=module
  if ($LASTEXITCODE -ne 0) {throw 'Wallet key setup stopped.'}
} finally {Pop-Location}
$acl=[Security.AccessControl.FileSecurity]::new()
$acl.SetOwner($operator)
$acl.SetAccessRuleProtection($true,$false)
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($operator,'FullControl','Allow'))
$stream=[IO.FileStream]::new($file,[IO.FileMode]::CreateNew,[Security.AccessControl.FileSystemRights]::FullControl,
  [IO.FileShare]::None,4096,[IO.FileOptions]::None,$acl)
$bytes=New-Object byte[] 32
$rng=[Security.Cryptography.RandomNumberGenerator]::Create()
try {
  Test-WalletKeyAcl ($stream.GetAccessControl())
  $rng.GetBytes($bytes)
  $stream.Write($bytes,0,$bytes.Length)
  $stream.Flush($true)
} finally {[Array]::Clear($bytes,0,$bytes.Length);$rng.Dispose();$stream.Dispose()}
Write-Output 'Created the dedicated owner-only Npay payout wallet HMAC key.'
