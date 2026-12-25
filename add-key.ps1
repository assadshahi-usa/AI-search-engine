# Asks for a Groq API key, checks it with Groq, and saves it in .env.
# Run it by double-clicking "Add Groq key.cmd".
$ErrorActionPreference = 'Stop'
$envFile = Join-Path $PSScriptRoot '.env'
$checkUrl = 'https://api.groq.com/openai/v1/models'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Write-Host 'Create a key at https://console.groq.com/keys and copy it.'
Write-Host 'Then right-click in this window (or press Ctrl+V) to paste it, and press Enter.'
Write-Host ''

while ($true) {
    $key = "$(Read-Host 'Groq key')".Trim().Trim('"', "'")
    if (-not $key) { Write-Host 'Nothing was entered, so nothing was saved.'; exit 1 }
    if ($key -notmatch '^gsk_[A-Za-z0-9_]+$') {
        Write-Host 'That does not look like a Groq key. It should start with gsk_ and have no spaces. Try again.'
        continue
    }

    Write-Host 'Checking the key with Groq...'
    try {
        $null = Invoke-WebRequest -Uri $checkUrl -Headers @{ Authorization = "Bearer $key" } -UseBasicParsing -TimeoutSec 20
        $result = 'Groq accepted the key.'
    } catch {
        $status = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 0 }
        if ($status -eq 401) {
            Write-Host 'Groq did not accept that key. It may be incomplete or deleted. Try again.'
            continue
        }
        $result = "The key could not be checked (code $status), but it will be saved anyway."
    }
    break
}

$lines = @()
if (Test-Path -LiteralPath $envFile) { $lines = @([IO.File]::ReadAllLines($envFile)) }
$others = @($lines | Where-Object { $_ -notmatch '^\s*GROQ_API_KEY\s*=' })
[IO.File]::WriteAllLines($envFile, [string[]](@("GROQ_API_KEY=$key") + $others))

try { Clear-Host } catch { } # take the key off the screen
Write-Host $result
Write-Host 'Saved. You can close this window and start searching.'
