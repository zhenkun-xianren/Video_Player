
param(
    [Parameter(Mandatory = $true)]
    [string] $Output,
    [string] $Keil = 'D:\Keil\V5.4',
    [uint32] $Version = 1,
    [switch] $Rebuild
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$mdk = Join-Path $root 'MDK-ARM'
$uv4 = Join-Path $Keil 'UV4\UV4.exe'
$fromelf = Join-Path $Keil 'ARM\ARMCLANG\Bin\fromelf.exe'
$pack = Join-Path $PSScriptRoot 'boot_package.py'
New-Item -ItemType Directory -Path $Output -Force | Out-Null
$Output = (Resolve-Path -LiteralPath $Output).ProviderPath
python $pack projects
if ($LASTEXITCODE -ne 0) { throw 'Keil project generation failed' }

foreach ($target in @('Bootloader', 'Video_BootApp', 'LVGL_BootApp', 'Voice_BootApp')) {
    $project = Join-Path $mdk ($target + '.uvprojx')
    $localLog = Join-Path $mdk ($target + '_build.log')
    $verb = if ($Rebuild) { '-r' } else { '-b' }
    Write-Output "Building $target"
    $process = Start-Process -FilePath $uv4 -ArgumentList "$verb ""$project"" -t ""$target"" -o ""$localLog""" -WorkingDirectory $mdk -WindowStyle Hidden -Wait -PassThru
    if (!(Test-Path -LiteralPath $localLog)) { throw "Keil did not produce a log for $target ($($process.ExitCode))" }
    Copy-Item -LiteralPath $localLog -Destination $Output -Force
    $summary = Select-String -LiteralPath $localLog -Pattern '\d+ Error\(s\), \d+ Warning\(s\)' | Select-Object -Last 1
    if (!$summary -or $summary.Line -notmatch '\b0 Error\(s\)') {
        Get-Content -LiteralPath $localLog -Tail 25
        throw "Build failed for $target"
    }
    Write-Output $summary.Line
    $targetDir = Join-Path $mdk $target
    $binary = Join-Path $targetDir ($target + '.bin')
    & $fromelf --bin --output $binary (Join-Path $targetDir ($target + '.axf'))
    if ($LASTEXITCODE -ne 0) { throw "fromelf failed for $target" }
    foreach ($extension in @('hex', 'bin', 'map')) {
        Copy-Item -LiteralPath (Join-Path $targetDir ($target + '.' + $extension)) -Destination $Output -Force
    }
}

python $pack stock $Output --version $Version
if ($LASTEXITCODE -ne 0) { throw 'Application package generation failed' }
