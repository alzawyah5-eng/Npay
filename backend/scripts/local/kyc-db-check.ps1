$ErrorActionPreference = 'Stop'
$envPath = Join-Path $PSScriptRoot '..\..\.env'
if (-not (Test-Path -LiteralPath $envPath -PathType Leaf)) {
  throw 'Create backend/.env with the existing local database configuration before running this check.'
}

$settings = @{}
foreach ($line in [System.IO.File]::ReadAllLines((Resolve-Path -LiteralPath $envPath))) {
  if ($line -match '^\s*(N_PAY_DB_URL|NPAY_ENV|NPAY_DISPOSABLE_DATABASE)\s*=\s*(.*?)\s*$') {
    $value = $Matches[2]
    if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) {
      $value = $value.Substring(1, $value.Length - 2)
    }
    $settings[$Matches[1]] = $value
  }
}

if ($settings.NPAY_ENV -ne 'local' -or $settings.NPAY_DISPOSABLE_DATABASE) {
  throw 'KYC database check is permitted only for the configured local Npay database.'
}
try { $target = [Uri]$settings.N_PAY_DB_URL } catch { throw 'N_PAY_DB_URL is missing or invalid.' }
if ($target.Scheme -notin @('postgres', 'postgresql') -or
    $target.Host -notin @('localhost', '127.0.0.1') -or
    $target.Port -ne 5433 -or $target.AbsolutePath -ne '/npay_local' -or
    $target.UserInfo.Split(':')[0] -ne 'npay_accounts' -or
    $target.Query -or $target.Fragment) {
  throw 'KYC database check refused a target other than npay_accounts@127.0.0.1:5433/npay_local.'
}

$env:NPAY_ENV = $settings.NPAY_ENV
$env:N_PAY_DB_URL = $settings.N_PAY_DB_URL
Remove-Item Env:\NPAY_DISPOSABLE_DATABASE -ErrorAction SilentlyContinue
if (Get-Command node -ErrorAction SilentlyContinue) {
  & node (Join-Path $PSScriptRoot 'kyc-db-check.mjs')
} else {
  throw 'Node.js is unavailable.'
}
exit $LASTEXITCODE
