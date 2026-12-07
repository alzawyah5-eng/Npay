$npayProcesses = Get-CimInstance Win32_Process
Get-NetTCPConnection -LocalPort 3000,4100,55432 -State Listen -ErrorAction SilentlyContinue | Select-Object LocalAddress,LocalPort,OwningProcess | ConvertTo-Json
$npayProcesses | Where-Object { $_.Name -eq 'node.exe' -and ($_.CommandLine -match 'dist[/\\](worker|api)[/\\]src[/\\]main.js|@npay/worker|@npay/api|next-server|next dev|next start') } | Select-Object ProcessId, ParentProcessId, CommandLine | ConvertTo-Json
