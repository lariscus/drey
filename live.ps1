# req-1012: the live builds launcher from any checkout -- `.\live.ps1 start`, `.\live.ps1 try latest`,
# `.\live.ps1 accept`, `.\live.ps1 status`; every argument goes to scripts/live.mjs (its head lists the commands).
& (Join-Path $PSScriptRoot '.tools\node\node.exe') (Join-Path $PSScriptRoot 'scripts\live.mjs') @args
exit $LASTEXITCODE
