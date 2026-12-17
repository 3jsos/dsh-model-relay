# check-desktop.ps1 - Windows wrapper for the offline native DSH Desktop check.
# Recommended: pwsh -NoProfile -File tools\check-desktop.ps1 [-Config <file>] [-Json]
# Runs tools\check-desktop.cjs inside the running Desktop DSH Electron executable
# with ELECTRON_RUN_AS_NODE=1. Never falls back to a Node from PATH.
# No profile changes, no network, no Host activation. The check may create and
# remove an isolated temporary storage root; see tools\check-desktop.cjs.
[CmdletBinding()]
param(
  [Parameter(Position = 0)][string]$Config,
  [switch]$Json,
  [switch]$Help
)
$ErrorActionPreference = 'Stop'

$exe = $env:DSH_NODE_EXECUTABLE
if (-not $exe) {
  [Console]::Error.WriteLine('check-desktop: DSH_NODE_EXECUTABLE is not set. Run this inside the Desktop DSH environment or from a DSH-spawned shell.')
  exit 2
}
if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) {
  [Console]::Error.WriteLine("check-desktop: DSH_NODE_EXECUTABLE does not exist: $exe")
  exit 2
}
if (-not $env:DSH_INSTALL_DIR) {
  [Console]::Error.WriteLine('check-desktop: DSH_INSTALL_DIR is not set; cannot anchor the running DSH installation.')
  exit 2
}

function ConvertTo-WinArgument([string]$arg) {
  if ($null -eq $arg -or $arg.Length -eq 0) { return '""' }
  if ($arg -notmatch '[\s"]') { return $arg }
  $escaped = [regex]::Replace($arg, '(\\*)"', '$1$1\"')
  $escaped = [regex]::Replace($escaped, '(\\+)$', '$1$1')
  return '"' + $escaped + '"'
}

$tool = Join-Path $PSScriptRoot 'check-desktop.cjs'
if (-not (Test-Path -LiteralPath $tool -PathType Leaf)) {
  [Console]::Error.WriteLine("check-desktop: helper script is missing: $tool")
  exit 2
}
$argList = @($tool)
if ($Config) { $argList += @('--config', $Config) }
if ($Json) { $argList += '--json' }
if ($Help) { $argList += '--help' }
$argumentString = ($argList | ForEach-Object { ConvertTo-WinArgument ([string]$_) }) -join ' '

$start = New-Object System.Diagnostics.ProcessStartInfo
$start.FileName = $exe
$start.Arguments = $argumentString
$start.UseShellExecute = $false
$start.RedirectStandardOutput = $true
$start.RedirectStandardError = $true
$start.CreateNoWindow = $true
$start.StandardOutputEncoding = [System.Text.Encoding]::UTF8
$start.StandardErrorEncoding = [System.Text.Encoding]::UTF8
$start.EnvironmentVariables['ELECTRON_RUN_AS_NODE'] = '1'
try {
  $process = [System.Diagnostics.Process]::Start($start)
} catch {
  [Console]::Error.WriteLine("check-desktop: failed to start DSH Electron as Node: $($_.Exception.Message)")
  exit 2
}
$stderrTask = $process.StandardError.ReadToEndAsync()
$stdout = $process.StandardOutput.ReadToEnd()
$process.WaitForExit()
$stderr = $stderrTask.Result
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::Out.Write($stdout)
[Console]::Error.Write($stderr)
exit $process.ExitCode
