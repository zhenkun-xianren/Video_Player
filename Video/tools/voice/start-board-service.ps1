param(
    [string]$VoiceRoot = 'D:/desktop/Qwen 3B Q4/voice-local',
    [string]$RawRecordDir = 'D:/desktop/视频播放器/语音存储文件/原声'
)

$ErrorActionPreference = 'Stop'
$service = Join-Path $PSScriptRoot 'voice_service.py'
$python = Join-Path $VoiceRoot '.venv/Scripts/python.exe'
$address = (Get-NetIPConfiguration -InterfaceAlias 'WLAN').IPv4Address.IPAddress |
    Select-Object -First 1
if (-not $address) {
    throw 'WLAN IPv4 is unavailable. Connect the computer to the board LAN.'
}

$listener = Get-NetTCPConnection -LocalAddress $address -LocalPort 8767 -State Listen -ErrorAction SilentlyContinue |
    Select-Object -First 1
if ($listener) {
    $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
    if ($owner.CommandLine -and
        $owner.CommandLine.Replace('/', '\').IndexOf($service.Replace('/', '\'), [StringComparison]::OrdinalIgnoreCase) -ge 0) {
        Write-Output "Programs 3 and 5 voice service is already running on ${address}:8767."
        return
    }
    throw "TCP 8767 on $address is in use."
}

$env:PYTHONUTF8 = '1'
& $python -B -u $service --voice-root $VoiceRoot --lan-ip $address --record-dir $RawRecordDir
exit $LASTEXITCODE
