# Runs an out-of-context RTL synthesis only. No JTAG, no device writes.
[CmdletBinding()]
param(
    [ValidateSet('kv260','pynq-z2')][string]$Board = 'kv260',
    [string]$Vivado,
    [ValidateSet('auto','b32','current','legacy')][string]$Core = 'auto'
)
$ErrorActionPreference = 'Stop'
if (-not $Vivado) {
    $cmdInfo = Get-Command -Name vivado.bat -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmdInfo) { $Vivado = $cmdInfo.Source }
    elseif ($env:XILINX_VIVADO) { $Vivado = Join-Path $env:XILINX_VIVADO 'bin\vivado.bat' }
}
if (-not $Vivado -or -not (Test-Path -LiteralPath $Vivado -PathType Leaf)) {
    Write-Output 'NOT RUN: no vivado.bat. Use the Vivado command shell or supply -Vivado <absolute path to vivado.bat>.'
    exit 4
}
$tool = (Get-Item -LiteralPath $Vivado).FullName
$scriptPath = Join-Path $PSScriptRoot 'check.tcl'
$runName = '{0}-{1}-{2}' -f $Board,(Get-Date -Format 'yyyyMMdd-HHmmss'),([guid]::NewGuid().ToString('N').Substring(0,6))
$folder = Join-Path $PSScriptRoot "runs\$runName"
New-Item -ItemType Directory -Path $folder | Out-Null
Push-Location -LiteralPath $folder
try {
    Write-Output "Tool: $tool"
    Write-Output "Output: $folder"
    & $tool -mode batch -source $scriptPath -tclargs $Board $Core
    if ($LASTEXITCODE -ne 0) { throw "Vivado batch exited with code $LASTEXITCODE. Check $folder." }
    $top = if ($Core -eq 'b32') { 'bitfox32' } else { 'bitfox8' }
    foreach ($file in 'utilization.rpt',"${top}_ooc.dcp",'vivado.log') {
        if ((Get-Item -LiteralPath $file).Length -lt 1) { throw "Empty output: $file" }
    }
    if (-not (Select-String -LiteralPath 'vivado.log' -Pattern "BITFOX_OOC_OK target=\S+ top=$top primitives=[1-9]" -Quiet)) {
        throw 'Vivado did not confirm completion. Check vivado.log.'
    }
    Write-Output "Verified Vivado out-of-context synthesis: $Board, $top."
} finally {
    Pop-Location
}
