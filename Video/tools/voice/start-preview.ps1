param(
    [Parameter(Mandatory = $true)]
    [string]$PreviewExe,
    [string]$VoiceRoot = 'D:/desktop/Qwen 3B Q4/voice-local'
)

$ErrorActionPreference = 'Stop'
$PreviewExe = (Resolve-Path -LiteralPath $PreviewExe).Path
$python = Join-Path $VoiceRoot '.venv/Scripts/python.exe'
$service = Join-Path $PSScriptRoot 'voice_service.py'

function Test-VoiceService {
    $client = [System.Net.Sockets.TcpClient]::new()
    try {
        $connect = $client.ConnectAsync('127.0.0.1', 8767)
        return $connect.Wait(200) -and $client.Connected
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}

if (!(Test-VoiceService)) {
    $env:PYTHONUTF8 = '1'
    $dir = Split-Path -Parent $PreviewExe
    $job = Start-Process -FilePath $python -ArgumentList "`"$service`" --voice-root `"$VoiceRoot`"" `
        -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $dir 'voice-service.log') `
        -RedirectStandardError (Join-Path $dir 'voice-service-errors.log')
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    do {
        Start-Sleep -Milliseconds 200
        $ready = Test-VoiceService
        $job.Refresh()
    } until ($ready -or $job.HasExited -or [DateTime]::UtcNow -ge $deadline)
    if (!$ready) {
        throw "本地识别服务未启动。请查看 $dir\voice-service-errors.log"
    }
}

Start-Process -FilePath $PreviewExe -WorkingDirectory (Split-Path -Parent $PreviewExe) -WindowStyle Normal
