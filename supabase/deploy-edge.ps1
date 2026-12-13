$ErrorActionPreference = 'Stop'
$cacheRoot = Join-Path $env:LOCALAPPDATA 'npm-cache\_npx'
$cliPath = Get-ChildItem -Path $cacheRoot -Filter 'supabase.exe' -Recurse -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -match '\\@supabase\\cli-windows-x64\\bin\\supabase\.exe$' } |
  Select-Object -First 1 -ExpandProperty FullName
if (-not $cliPath) {
  throw 'Supabase CLI is missing. Reinstall it with: npx --yes supabase@latest --version'
}

$secureToken = Read-Host 'Paste your Supabase personal access token (input is hidden)' -AsSecureString
$tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
try {
  $plainToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer)
  $env:SUPABASE_ACCESS_TOKEN = $plainToken
  & $cliPath functions deploy casting-api --project-ref nrcmbxbykprjndqlqdto --workdir (Split-Path $PSScriptRoot -Parent)
  if ($LASTEXITCODE -ne 0) { throw "Supabase Edge Function deployment failed (exit code $LASTEXITCODE)." }
} finally {
  Remove-Item Env:SUPABASE_ACCESS_TOKEN -ErrorAction SilentlyContinue
  if ($tokenPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer) }
  if ($secureToken) { $secureToken.Dispose() }
  Remove-Variable plainToken -ErrorAction SilentlyContinue
}
