# Run from a fresh project directory on Windows with Node 24 and PostgreSQL 17 tools.
param([switch]$Verify, [int]$Port=3000, [int]$PgPort=55472)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
$bin = Join-Path $env:ProgramFiles 'PostgreSQL\17\bin'
$root = Join-Path $PSScriptRoot '.demo-pg'
$data = Join-Path $root 'data'
$secret = Join-Path $root 'password'
$started = $false
$prior = @{}
foreach ($name in @('DATABASE_URL','PORT','HOST','COOKIE_SECURE','BROWSER_CHANNEL')) {
    $prior[$name] = [Environment]::GetEnvironmentVariable($name,'Process')
}
function Invoke-CabinetNpm {
    & npm.cmd @args
    if ($LASTEXITCODE -ne 0) {throw 'npm task failed'}
}
try {
    if (!(Test-Path "$bin\initdb.exe")) {throw 'PostgreSQL 17 tools not found'}
    if ([int](& node -p "process.versions.node.split('.')[0]") -lt 24) {throw 'Node.js 24 required'}
    if (!(Test-Path node_modules/.bin/prisma.cmd)) { Invoke-CabinetNpm ci --no-fund --no-audit }
    Invoke-CabinetNpm run generate
    Invoke-CabinetNpm run build
    if (!(Test-Path $root)) {
        New-Item -ItemType Directory -Path $root | Out-Null
        [guid]::NewGuid().ToString('N') | Set-Content -LiteralPath $secret -Encoding ascii
        & "$bin\initdb.exe" -D $data -U cabinet -E UTF8 --locale=C --auth=scram-sha-256 "--pwfile=$secret"
        if ($LASTEXITCODE -ne 0) {throw 'initdb failed'}
    }
    $password = Get-Content -LiteralPath $secret
    # Uses a separate database cluster. Never stop or modify an existing service.
    & "$bin\pg_ctl.exe" -D $data -o "-h 127.0.0.1 -p $PgPort" -l "$root/server.log" -w start
    if ($LASTEXITCODE -ne 0) {throw 'Could not start local demo database'}
    $started = $true
    $env:DATABASE_URL = "postgresql://cabinet:$password@127.0.0.1:$PgPort/postgres"
    $env:HOST = '127.0.0.1'
    $env:PORT = "$Port"
    $env:COOKIE_SECURE = 'false'
    Invoke-CabinetNpm run db:setup
    if ($Verify) {
        $env:BROWSER_CHANNEL = 'chrome'
        Invoke-CabinetNpm test
        Invoke-CabinetNpm run test:api
        Invoke-CabinetNpm run test:pages
        Invoke-CabinetNpm run test:e2e
    } else {
        Write-Host "Open http://127.0.0.1:$Port in a browser. Stop with Ctrl+C."
        & node backend/server.ts
        if ($LASTEXITCODE -ne 0) {throw 'Server stopped'}
    }
} finally {
    if ($started) { & "$bin\pg_ctl.exe" -D $data -m fast -w stop }
    foreach ($name in $prior.Keys) { [Environment]::SetEnvironmentVariable($name,$prior[$name],'Process') }
    Pop-Location
}
