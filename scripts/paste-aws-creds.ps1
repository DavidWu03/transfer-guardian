# Reads AWS CLI credentials from the clipboard (copied from Workshop Studio
# "Get AWS CLI credentials") and writes them into .env.
# Prints only variable names and lengths, never the values. Clears the clipboard afterwards.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/paste-aws-creds.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $root '.env'

$clip = Get-Clipboard -Raw
if (-not $clip) {
  Write-Host 'Clipboard is empty. On the "Get AWS CLI credentials" page, click the copy button first, then run this again.'
  exit 1
}

$keys = @('AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_DEFAULT_REGION', 'AWS_REGION')
$found = [ordered]@{}
foreach ($line in ($clip -split "`r?`n")) {
  foreach ($k in $keys) {
    # Accepts bash (export K=v), PowerShell ($Env:K="v"), cmd (set K=v) and credentials-file (k = v) formats
    $pattern = '^\s*(?:export\s+|\$Env:|set\s+)?' + $k + '\s*=\s*["'']?([^"''\s]+)["'']?\s*$'
    $m = [regex]::Match($line, $pattern, 'IgnoreCase')
    if ($m.Success) { $found[$k] = $m.Groups[1].Value }
  }
}

$required = @('AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN')
$missing = $required | Where-Object { -not $found.Contains($_) }
if ($missing) {
  Write-Host ('Not found in clipboard: ' + ($missing -join ', '))
  Write-Host 'Nothing was changed. Copy the whole credentials block (all three values) and try again.'
  exit 1
}

# Drop any earlier lines for these keys (commented or not), then append the new block
$existing = @()
if (Test-Path $envPath) { $existing = [IO.File]::ReadAllLines($envPath) }
# Only replace keys present in the clipboard (so an AWS_REGION already in .env is kept)
$keyAlt = (@($found.Keys) -join '|')
$kept = $existing | Where-Object { $_ -notmatch ('^\s*#?\s*(export\s+)?(' + $keyAlt + ')\s*=') }
$block = @('', ('# ---- AWS credentials pasted ' + (Get-Date -Format 'yyyy-MM-dd HH:mm') + ' (temporary, will expire) ----'))
foreach ($k in $found.Keys) { $block += ($k + '=' + $found[$k]) }
[IO.File]::WriteAllText($envPath, ((@($kept) + $block) -join "`n") + "`n", (New-Object Text.UTF8Encoding $false))

Write-Host 'Written to .env:'
foreach ($k in $found.Keys) { Write-Host ('  ' + $k.PadRight(22) + ' (' + $found[$k].Length + ' chars)') }
if ($found['AWS_ACCESS_KEY_ID'] -notmatch '^A[SK]IA[A-Z0-9]{16}$') {
  Write-Host 'Warning: AWS_ACCESS_KEY_ID does not look like an AWS key (expected 20 chars starting with ASIA or AKIA).'
}
if (-not ($found.Contains('AWS_DEFAULT_REGION') -or $found.Contains('AWS_REGION'))) {
  Write-Host 'Note: no region in clipboard. Add AWS_REGION=<region shown on the Workshop Studio page> to .env if it is not us-east-1.'
}
Set-Clipboard -Value ' '
Write-Host 'Clipboard cleared. Now tell Claude it is done.'
