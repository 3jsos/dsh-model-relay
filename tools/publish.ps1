#requires -Version 5.1
[CmdletBinding()]
param(
    [switch]$Publish,
    [switch]$Yes,
    [switch]$DryRun,
    [switch]$InspectRemote,
    [switch]$SelfTest,
    [switch]$SyntaxCheck,
    [switch]$Help
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$script:RepoName = 'dsh-model-relay'
$script:Version = '1.0.0-beta.1'
$script:Tag = 'v1.0.0-beta.1'
$script:MainBranch = 'main'
$script:GitHubHost = 'github.com'
$script:TargetGitUrl = ''
$script:ExpectedRepoDescription = 'Model Relay - DeepSeek Harness collaboration plugin (MIT; source-only, no npm release)'
$script:GitExe = ''
$script:NodeExe = ''
$script:SelfTestPassed = 0
$script:SelfTestFailed = 0

function Write-Section {
    param([string]$Text)
    Write-Host ''
    Write-Host ('== ' + $Text + ' ==') -ForegroundColor Cyan
}

function Write-Pass {
    param([string]$Text)
    Write-Host ('[通过] ' + $Text) -ForegroundColor Green
}

function Write-Fail {
    param([string]$Text)
    Write-Host ('[失败] ' + $Text) -ForegroundColor Red
}

function Write-Warn {
    param([string]$Text)
    Write-Host ('[提示] ' + $Text) -ForegroundColor Yellow
}

function ConvertTo-SafeDiagnostic {
    param([AllowNull()][string]$Text)
    if ([string]::IsNullOrWhiteSpace($Text)) { return '' }
    $clean = $Text
    $clean = [regex]::Replace($clean, '(?i)(gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})', '[已隐去]')
    $clean = [regex]::Replace($clean, '(?i)(https?://)[^/\s:@]+:[^/\s@]+@', '$1[已隐去]@')
    $clean = [regex]::Replace($clean, '(?i)(Authorization\s*:\s*(?:token|bearer)\s+)\S+', '$1[已隐去]')
    $clean = [regex]::Replace($clean, '(?i)((?:access_token|refresh_token|id_token|token)=)[^&\s]+', '$1[已隐去]')
    $lines = @($clean -split '\r?\n' | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne '' } | Select-Object -First 6)
    $result = $lines -join ' | '
    if ($result.Length -gt 1200) { $result = $result.Substring(0, 1200) + '...' }
    return $result
}

function Join-ProcessOutput {
    param($Result)
    return ([string]$Result.StdErr + [Environment]::NewLine + [string]$Result.StdOut)
}

function ConvertTo-WindowsArgument {
    param([AllowNull()][AllowEmptyString()][string]$Value)
    if ($null -eq $Value) { $Value = '' }
    if ($Value.Length -gt 0 -and $Value -notmatch '[\s"]') { return $Value }
    $builder = New-Object System.Text.StringBuilder
    [void]$builder.Append('"')
    $slashes = 0
    foreach ($ch in $Value.ToCharArray()) {
        if ($ch -eq '\') {
            $slashes += 1
            continue
        }
        if ($ch -eq '"') {
            [void]$builder.Append(('\' * (($slashes * 2) + 1)))
            [void]$builder.Append('"')
            $slashes = 0
            continue
        }
        if ($slashes -gt 0) {
            [void]$builder.Append(('\' * $slashes))
            $slashes = 0
        }
        [void]$builder.Append($ch)
    }
    if ($slashes -gt 0) { [void]$builder.Append(('\' * ($slashes * 2))) }
    [void]$builder.Append('"')
    return $builder.ToString()
}

function Invoke-Process {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [AllowEmptyCollection()][string[]]$Arguments = @(),
        [string]$WorkingDirectory = '',
        [hashtable]$Environment = @{}
    )
    if ($null -eq $Arguments) { $Arguments = @() }
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $FilePath
    $quoted = New-Object 'System.Collections.Generic.List[string]'
    foreach ($arg in $Arguments) { [void]$quoted.Add((ConvertTo-WindowsArgument ([string]$arg))) }
    $psi.Arguments = ($quoted -join ' ')
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $utf8 = New-Object System.Text.UTF8Encoding -ArgumentList @($false)
    $psi.StandardOutputEncoding = $utf8
    $psi.StandardErrorEncoding = $utf8
    if ($WorkingDirectory -ne '') { $psi.WorkingDirectory = $WorkingDirectory }
    foreach ($key in $Environment.Keys) {
        $psi.EnvironmentVariables[[string]$key] = [string]$Environment[$key]
    }
    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $psi
    try {
        if (-not $process.Start()) { throw ('无法启动进程：' + $FilePath) }
        $outTask = $process.StandardOutput.ReadToEndAsync()
        $errTask = $process.StandardError.ReadToEndAsync()
        $process.WaitForExit()
        $stdout = $outTask.GetAwaiter().GetResult()
        $stderr = $errTask.GetAwaiter().GetResult()
        $exitCode = $process.ExitCode
    }
    finally {
        $process.Dispose()
    }
    return [pscustomobject]@{ ExitCode = [int]$exitCode; StdOut = [string]$stdout; StdErr = [string]$stderr }
}

function Get-ObjectProperty {
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    $prop = $Object.PSObject.Properties[$Name]
    if ($null -eq $prop) { return $null }
    return $prop.Value
}

function Test-GitHubNotFoundError {
    param([AllowNull()][string]$Text)
    if ([string]::IsNullOrWhiteSpace($Text)) { return $false }
    return [bool]($Text -match '(?i)(\(HTTP 404\)|\bHTTP 404\b|\bstatus(?:\s+code)?\s*[:=]?\s*404\b|"status"\s*:\s*"?404"?|"message"\s*:\s*"Not Found")')
}

function Get-GitErrorCategory {
    param([AllowNull()][string]$Text)
    if ([string]::IsNullOrWhiteSpace($Text)) { return 'Other' }
    if ($Text -match '(?i)(certificate|CAfile|self[- ]signed|unable to get local issuer|schannel|gnutls|SSL routines|TLS handshake|certificate verify)') { return 'Tls' }
    if ($Text -match '(?i)(Authentication failed|terminal prompts disabled|could not read Username|could not read Password|HTTP 401|HTTP 403|returned error: 401|returned error: 403|not logged|gh auth login|permission to .* denied|access denied)') { return 'Auth' }
    return 'Other'
}

function Show-GitTransportGuidance {
    param([string]$Category)
    if ($Category -eq 'Tls') {
        Write-Warn 'Git 的 HTTPS 证书校验失败。脚本不会关闭 TLS 校验，也不会更改系统或全局 Git 信任设置。'
        Write-Host '        请修复操作系统 / Git 的可信 CA 证书链，或改用能正常验证 github.com 证书的网络后重试。'
    }
    elseif ($Category -eq 'Auth') {
        Write-Warn 'Git 通过 gh 凭据助手访问 github.com 失败。'
        Write-Host '        请由你本人运行： gh auth login -h github.com --web'
        Write-Host '        脚本不会读取、显示或保存令牌，也不会改用 SSH。'
    }
    else {
        Write-Host '        请根据下方诊断修复网络、权限或仓库状态后重试。'
    }
}

function Add-UniqueCandidate {
    param($List, [AllowNull()][string]$Candidate)
    if ([string]::IsNullOrWhiteSpace($Candidate)) { return }
    try {
        $full = [IO.Path]::GetFullPath($Candidate.Trim().Trim('"'))
        foreach ($existing in $List) {
            if ([string]::Equals($existing, $full, [StringComparison]::OrdinalIgnoreCase)) { return }
        }
        [void]$List.Add($full)
    }
    catch { }
}

function Find-GhCli {
    $pathCommand = Get-Command gh -CommandType Application -ErrorAction SilentlyContinue |
        Where-Object { [IO.Path]::GetFileName([string]$_.Source) -ieq 'gh.exe' } |
        Select-Object -First 1
    if ($null -ne $pathCommand) {
        $ghPath = [string]$pathCommand.Source
        $version = ''
        $versionError = ''
        try {
            $vr = Invoke-Process -FilePath $ghPath -Arguments @('--version') -Environment (Get-GhEnvironment -GhExe $ghPath)
            if ($vr.ExitCode -eq 0) {
                $firstLine = @($vr.StdOut -split '\r?\n' | Where-Object { $_.Trim() -ne '' } | Select-Object -First 1)
                if ($firstLine.Count -gt 0) { $version = $firstLine[0].Trim() }
            }
            else {
                $versionError = ConvertTo-SafeDiagnostic (Join-ProcessOutput $vr)
            }
        }
        catch {
            $versionError = ConvertTo-SafeDiagnostic $_.Exception.Message
        }
        return [pscustomobject]@{ Kind = 'Path'; Path = $ghPath; Version = $version; Error = $versionError }
    }

    $candidates = New-Object 'System.Collections.Generic.List[string]'
    $programFilesX86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
    if ($env:ProgramFiles) { Add-UniqueCandidate $candidates (Join-Path $env:ProgramFiles 'GitHub CLI\gh.exe') }
    if ($programFilesX86) { Add-UniqueCandidate $candidates (Join-Path $programFilesX86 'GitHub CLI\gh.exe') }
    if ($env:LOCALAPPDATA) {
        Add-UniqueCandidate $candidates (Join-Path $env:LOCALAPPDATA 'Programs\GitHub CLI\gh.exe')
        Add-UniqueCandidate $candidates (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\gh.exe')
        $localPackages = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
        if (Test-Path -LiteralPath $localPackages -PathType Container) {
            try {
                $packageDirs = Get-ChildItem -LiteralPath $localPackages -Directory -Filter 'GitHub.cli_*' -ErrorAction SilentlyContinue
                foreach ($dir in $packageDirs) {
                    $found = Get-ChildItem -LiteralPath $dir.FullName -Filter 'gh.exe' -File -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
                    if ($null -ne $found) { Add-UniqueCandidate $candidates $found.FullName }
                }
            }
            catch { }
        }
    }
    if ($env:ProgramFiles) {
        Add-UniqueCandidate $candidates (Join-Path $env:ProgramFiles 'WinGet\Links\gh.exe')
        $machinePackages = Join-Path $env:ProgramFiles 'WinGet\Packages'
        if (Test-Path -LiteralPath $machinePackages -PathType Container) {
            try {
                $packageDirs = Get-ChildItem -LiteralPath $machinePackages -Directory -Filter 'GitHub.cli_*' -ErrorAction SilentlyContinue
                foreach ($dir in $packageDirs) {
                    $found = Get-ChildItem -LiteralPath $dir.FullName -Filter 'gh.exe' -File -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
                    if ($null -ne $found) { Add-UniqueCandidate $candidates $found.FullName }
                }
            }
            catch { }
        }
    }
    if ($env:ProgramData) {
        Add-UniqueCandidate $candidates (Join-Path $env:ProgramData 'chocolatey\bin\gh.exe')
        Add-UniqueCandidate $candidates (Join-Path $env:ProgramData 'chocolatey\lib\gh\tools\bin\gh.exe')
    }
    if ($env:SCOOP) {
        Add-UniqueCandidate $candidates (Join-Path $env:SCOOP 'shims\gh.exe')
        Add-UniqueCandidate $candidates (Join-Path $env:SCOOP 'apps\gh\current\bin\gh.exe')
    }
    if ($env:USERPROFILE) {
        Add-UniqueCandidate $candidates (Join-Path $env:USERPROFILE 'scoop\shims\gh.exe')
        Add-UniqueCandidate $candidates (Join-Path $env:USERPROFILE 'scoop\apps\gh\current\bin\gh.exe')
    }
    foreach ($registryPath in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths\gh.exe', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\gh.exe')) {
        try {
            $item = Get-ItemProperty -LiteralPath $registryPath -ErrorAction Stop
            foreach ($propertyName in @('(default)', 'Path')) {
                $property = $item.PSObject.Properties[$propertyName]
                if ($null -ne $property -and $property.Value) {
                    $expanded = [Environment]::ExpandEnvironmentVariables([string]$property.Value).Trim().Trim('"')
                    if ($expanded) {
                        if (Test-Path -LiteralPath $expanded -PathType Container) {
                            Add-UniqueCandidate $candidates (Join-Path $expanded 'gh.exe')
                        }
                        else {
                            Add-UniqueCandidate $candidates $expanded
                        }
                    }
                }
            }
        }
        catch { }
    }
    foreach ($candidate in $candidates) {
        if ((Test-Path -LiteralPath $candidate -PathType Leaf) -and ([IO.Path]::GetFileName($candidate) -ieq 'gh.exe')) {
            return [pscustomobject]@{ Kind = 'OffPath'; Path = $candidate; Version = ''; Error = '' }
        }
    }
    return [pscustomobject]@{ Kind = 'Missing'; Path = ''; Version = ''; Error = '' }
}

function Resolve-ToolPaths {
    param([switch]$IncludeGh)
    $gitExe = ''
    $gitVersion = ''
    $gitCommand = Get-Command git -CommandType Application -ErrorAction SilentlyContinue |
        Where-Object { [IO.Path]::GetExtension([string]$_.Source) -ieq '.exe' } |
        Select-Object -First 1
    if ($null -ne $gitCommand) {
        $gitExe = [string]$gitCommand.Source
        try {
            $gv = Invoke-Process -FilePath $gitExe -Arguments @('--version')
            if ($gv.ExitCode -eq 0) {
                $firstLine = @($gv.StdOut -split '\r?\n' | Where-Object { $_.Trim() -ne '' } | Select-Object -First 1)
                if ($firstLine.Count -gt 0) { $gitVersion = $firstLine[0].Trim() }
            }
        }
        catch { }
    }
    $nodeExe = ''
    $nodeVersion = ''
    $nodeMajor = 0
    $nodeCommand = Get-Command node -CommandType Application -ErrorAction SilentlyContinue |
        Where-Object { [IO.Path]::GetExtension([string]$_.Source) -ieq '.exe' } |
        Select-Object -First 1
    if ($null -ne $nodeCommand) {
        $nodeExe = [string]$nodeCommand.Source
        try {
            $nv = Invoke-Process -FilePath $nodeExe -Arguments @('--version')
            if ($nv.ExitCode -eq 0) {
                $firstLine = @($nv.StdOut -split '\r?\n' | Where-Object { $_.Trim() -ne '' } | Select-Object -First 1)
                if ($firstLine.Count -gt 0) { $nodeVersion = $firstLine[0].Trim() }
                if ($nodeVersion -match '^v(\d+)\.') { $nodeMajor = [int]$Matches[1] }
            }
        }
        catch { }
    }
    $gh = $null
    if ($IncludeGh) { $gh = Find-GhCli }
    return [pscustomobject]@{
        GitExe = $gitExe
        GitVersion = $gitVersion
        GitOk = ($gitExe -ne '' -and $gitVersion -ne '')
        NodeExe = $nodeExe
        NodeVersion = $nodeVersion
        NodeMajor = $nodeMajor
        NodeOk = ($nodeExe -ne '' -and $nodeMajor -ge 22)
        Gh = $gh
    }
}

function Show-GhInstallGuidance {
    Write-Host '        未找到可用的 GitHub CLI（PATH 中的 gh.exe）。请由你本人手动安装，脚本不会下载或自动安装任何依赖：'
    Write-Host '        官方安装说明：https://github.com/cli/cli#installation'
    Write-Host '        官方站点：https://cli.github.com/'
    Write-Host '        Windows 官方 WinGet 包名：GitHub.cli（可在终端自行运行：winget install --id GitHub.cli --exact --source winget）'
    Write-Host '        安装后请重新打开终端，再运行本脚本或发布入口。'
}

function Show-ToolStatus {
    param($Tools, [switch]$RequireGh)
    if ($Tools.GitOk) {
        Write-Pass ('Git：' + $Tools.GitVersion + ' (' + $Tools.GitExe + ')')
    }
    else {
        Write-Fail '未找到可用的 git.exe。请先自行安装 Git for Windows（https://git-scm.com/download/win），脚本不会自动安装。'
    }
    if ($Tools.NodeOk) {
        Write-Pass ('Node.js：' + $Tools.NodeVersion + ' (' + $Tools.NodeExe + ')')
    }
    elseif ($Tools.NodeExe -eq '') {
        Write-Fail '未找到 node.exe。请先自行安装 Node.js 22 或更新版本（https://nodejs.org/），脚本不会自动安装。'
    }
    else {
        Write-Fail ('需要 Node.js 22 或更新版本；当前检测到 ' + $Tools.NodeVersion + '。脚本不会自动安装或升级。')
    }
    if ($null -eq $Tools.Gh) { return }
    if ($Tools.Gh.Kind -eq 'Path' -and $Tools.Gh.Error -eq '') {
        Write-Pass ('GitHub CLI：' + $Tools.Gh.Version + ' (' + $Tools.Gh.Path + ')')
        return
    }
    if ($Tools.Gh.Kind -eq 'Path') {
        Write-Fail ('位于 PATH 的 GitHub CLI 无法正常响应 --version：' + $Tools.Gh.Path + '；' + $Tools.Gh.Error)
        return
    }
    if ($Tools.Gh.Kind -eq 'OffPath') {
        if ($RequireGh) {
            Write-Fail ('发现已安装的 GitHub CLI，但它不在 PATH 中。按要求仅返回位置、不执行、不登录：' + $Tools.Gh.Path)
        }
        else {
            Write-Warn ('发现已安装的 GitHub CLI，但它不在 PATH 中。要求仅返回位置、不执行、不登录：' + $Tools.Gh.Path)
        }
        Write-Host '        请自行将其所在目录加入 PATH 并重开终端后再发布；脚本不会修改 PATH，也不会运行该位置的 gh。'
        return
    }
    if ($RequireGh) {
        Write-Fail '未找到可用的 GitHub CLI（gh.exe）。'
        Show-GhInstallGuidance
    }
    else {
        Write-Warn '离线检查未发现可用的 GitHub CLI（gh.exe）；远程预检与发布前需要安装并登录。'
        Show-GhInstallGuidance
    }
}

function Get-GhEnvironment {
    param([string]$GhExe)
    $currentPath = [string]$env:PATH
    $ghDir = ''
    if ($GhExe) { $ghDir = Split-Path -Parent $GhExe }
    if ($ghDir) { $currentPath = $ghDir + ';' + $currentPath }
    return @{
        'PATH' = $currentPath
        'GH_TOKEN' = ''
        'GITHUB_TOKEN' = ''
        'GH_ENTERPRISE_TOKEN' = ''
        'GITHUB_ENTERPRISE_TOKEN' = ''
        'GH_HOST' = ''
        'GH_REPO' = ''
        'GH_DEBUG' = ''
        'GH_PROMPT_DISABLED' = '1'
    }
}

function Get-GhAuthEnvironment {
    param([string]$GhExe)
    $result = Get-GhEnvironment -GhExe $GhExe
    $result['GIT_TERMINAL_PROMPT'] = '0'
    $result['GCM_INTERACTIVE'] = 'Never'
    $result['GIT_ASKPASS'] = ''
    $result['SSH_ASKPASS'] = ''
    $result['GIT_SSL_NO_VERIFY'] = '0'
    return $result
}

function Get-GhAuthGitConfig {
    return @(
        'credential.helper=',
        'credential.https://github.com.helper=!gh auth git-credential',
        'credential.interactive=never',
        'core.askPass=',
        'http.sslVerify=true',
        'http.https://github.com.sslVerify=true'
    )
}

function Invoke-Gh {
    param([string]$GhExe, [string[]]$Arguments)
    return Invoke-Process -FilePath $GhExe -Arguments $Arguments -WorkingDirectory ([IO.Path]::GetTempPath()) -Environment (Get-GhEnvironment -GhExe $GhExe)
}

function Invoke-Git {
    param(
        [Parameter(Mandatory = $true)][string]$RepoRoot,
        [Parameter(Mandatory = $true)][string[]]$Arguments,
        [switch]$ReadOnly,
        [AllowEmptyCollection()][string[]]$Config = @(),
        [hashtable]$ExtraEnvironment = @{}
    )
    if ([string]::IsNullOrWhiteSpace($script:GitExe)) { throw '未找到 git，无法读取仓库状态。' }
    $environment = @{
        'GIT_TERMINAL_PROMPT' = '0'
        'GCM_INTERACTIVE' = 'Never'
        'LC_ALL' = 'C'
        'GIT_SSL_NO_VERIFY' = '0'
    }
    if ($ReadOnly) { $environment['GIT_OPTIONAL_LOCKS'] = '0' }
    foreach ($key in $ExtraEnvironment.Keys) { $environment[$key] = $ExtraEnvironment[$key] }
    $gitArgs = New-Object 'System.Collections.Generic.List[string]'
    if ($ReadOnly) { [void]$gitArgs.Add('--no-optional-locks') }
    [void]$gitArgs.Add('-C')
    [void]$gitArgs.Add($RepoRoot)
    foreach ($configItem in $Config) {
        [void]$gitArgs.Add('-c')
        [void]$gitArgs.Add($configItem)
    }
    foreach ($argument in $Arguments) { [void]$gitArgs.Add($argument) }
    return Invoke-Process -FilePath $script:GitExe -Arguments $gitArgs.ToArray() -WorkingDirectory $RepoRoot -Environment $environment
}

function Get-PowerShellParseErrors {
    param([string]$Path)
    $tokens = $null
    $errors = $null
    [void][System.Management.Automation.Language.Parser]::ParseFile($Path, [ref]$tokens, [ref]$errors)
    if ($null -eq $errors) { return @() }
    return @($errors)
}

function Test-CanonicalRemoteUrl {
    param([AllowNull()][string]$Url, [string]$Login)
    if ([string]::IsNullOrWhiteSpace($Url) -or [string]::IsNullOrWhiteSpace($Login)) { return $false }
    $pattern = '^https://github\.com/' + [regex]::Escape($Login) + '/dsh-model-relay(?:\.git)?/?$'
    return [regex]::IsMatch($Url, $pattern, [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
}

function Get-UrlRewriteCount {
    param([string]$RepoRoot)
    $result = Invoke-Git -RepoRoot $RepoRoot -Arguments @('config', '--get-regexp', '^url\..*\.(insteadOf|pushInsteadOf)$') -ReadOnly
    if ($result.ExitCode -eq 1) { return 0 }
    if ($result.ExitCode -ne 0) {
        throw ('无法核对 Git URL 重写规则：' + (ConvertTo-SafeDiagnostic (Join-ProcessOutput $result)))
    }
    $lines = @($result.StdOut -split '\r?\n' | Where-Object { $_.Trim() -ne '' })
    return $lines.Count
}

function Assert-NoUrlRewrites {
    param([string]$RepoRoot)
    $count = Get-UrlRewriteCount -RepoRoot $RepoRoot
    if ($count -gt 0) {
        throw '检测到 Git URL 重写规则（url.*.insteadOf 或 pushInsteadOf）。无法证明实际推送仍指向规范 HTTPS 地址，因此已停止；脚本不会修改这些配置，也不会关闭 TLS 校验。'
    }
}

function Get-OriginInspection {
    param([string]$RepoRoot, [string]$Login)
    $inspection = [pscustomobject]@{ Present = $false; Valid = $false; Error = '' }
    $remoteResult = Invoke-Git -RepoRoot $RepoRoot -Arguments @('remote') -ReadOnly
    if ($remoteResult.ExitCode -ne 0) {
        $inspection.Error = '无法读取本地 Git remote 列表：' + (ConvertTo-SafeDiagnostic (Join-ProcessOutput $remoteResult))
        return $inspection
    }
    $remoteNames = @($remoteResult.StdOut -split '\r?\n' | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne '' })
    if ($remoteNames -notcontains 'origin') {
        $inspection.Valid = $true
        return $inspection
    }
    $inspection.Present = $true
    $fetch = Invoke-Git -RepoRoot $RepoRoot -Arguments @('remote', 'get-url', '--all', 'origin') -ReadOnly
    $push = Invoke-Git -RepoRoot $RepoRoot -Arguments @('remote', 'get-url', '--push', '--all', 'origin') -ReadOnly
    if ($fetch.ExitCode -ne 0 -or $push.ExitCode -ne 0) {
        $inspection.Error = '无法读取 origin 的 fetch/push 地址；已停止，绝不改指向其他仓库。'
        return $inspection
    }
    $fetchUrls = @($fetch.StdOut -split '\r?\n' | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne '' })
    $pushUrls = @($push.StdOut -split '\r?\n' | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne '' })
    $expectedDisplay = 'https://github.com/' + $Login + '/' + $script:RepoName + '(.git)'
    $valid = ($fetchUrls.Count -eq 1 -and $pushUrls.Count -eq 1)
    if ($valid -and (-not (Test-CanonicalRemoteUrl -Url $fetchUrls[0] -Login $Login))) { $valid = $false }
    if ($valid -and (-not (Test-CanonicalRemoteUrl -Url $pushUrls[0] -Login $Login))) { $valid = $false }
    if (-not $valid) {
        $inspection.Error = '本地 origin 的 fetch/push 地址并非唯一且完全匹配 ' + $expectedDisplay + '；已停止，绝不向其他 origin 发送内容，也不会自动改写 origin。'
        return $inspection
    }
    $inspection.Valid = $true
    return $inspection
}

function ConvertFrom-LsRemoteOutput {
    param([AllowNull()][string]$Text)
    $heads = New-Object 'System.Collections.Generic.List[object]'
    $tags = New-Object 'System.Collections.Generic.List[object]'
    if ($null -ne $Text) {
        foreach ($line in ($Text -split '\r?\n')) {
            if ($line.Trim() -eq '') { continue }
            if ($line -notmatch '^([0-9a-fA-F]{40}(?:[0-9a-fA-F]{24})?)\s+(.+)$') {
                return [pscustomobject]@{ Ok = $false; Heads = @(); Tags = @(); Error = '无法解析 git ls-remote 的输出。' }
            }
            $sha = $Matches[1].ToLowerInvariant()
            $ref = $Matches[2].Trim()
            if ($ref.StartsWith('refs/heads/', [StringComparison]::Ordinal)) {
                [void]$heads.Add([pscustomobject]@{ Name = $ref.Substring(11); Sha = $sha })
            }
            elseif ($ref.StartsWith('refs/tags/', [StringComparison]::Ordinal)) {
                $tagName = $ref.Substring(10)
                if ($tagName.EndsWith('^{}', [StringComparison]::Ordinal)) {
                    $baseName = $tagName.Substring(0, $tagName.Length - 3)
                    $found = $false
                    foreach ($existing in $tags) {
                        if ($existing.Name -ceq $baseName) { $existing.PeeledSha = $sha; $found = $true; break }
                    }
                    if (-not $found) { [void]$tags.Add([pscustomobject]@{ Name = $baseName; ObjectSha = ''; PeeledSha = $sha }) }
                }
                else {
                    $found = $false
                    foreach ($existing in $tags) {
                        if ($existing.Name -ceq $tagName) { $existing.ObjectSha = $sha; $found = $true; break }
                    }
                    if (-not $found) { [void]$tags.Add([pscustomobject]@{ Name = $tagName; ObjectSha = $sha; PeeledSha = '' }) }
                }
            }
            else {
                return [pscustomobject]@{ Ok = $false; Heads = @(); Tags = @(); Error = '远程返回了未预期的引用类型。' }
            }
        }
    }
    return [pscustomobject]@{ Ok = $true; Heads = $heads.ToArray(); Tags = $tags.ToArray(); Error = '' }
}

function Get-RemotePublishDecision {
    param(
        [Parameter(Mandatory = $true)]$RemoteRefs,
        [string]$Head,
        [string]$Tag
    )
    if (-not $RemoteRefs.Ok) {
        return [pscustomobject]@{ Allowed = $false; State = 'Unreadable'; PushMain = $false; PushTag = $false; Reason = '无法读取远程引用，不能证明可以安全继续。' }
    }
    $heads = @($RemoteRefs.Heads)
    $tags = @($RemoteRefs.Tags)
    if (($heads.Count + $tags.Count) -eq 0) {
        return [pscustomobject]@{ Allowed = $true; State = 'Empty'; PushMain = $true; PushTag = $true; Reason = '远程仓库为空（没有 heads 或 tags）；可推送指定 main 与标签。' }
    }
    $otherHeads = @($heads | Where-Object { $_.Name -cne 'main' })
    if ($otherHeads.Count -gt 0) {
        $names = (@($otherHeads | ForEach-Object { $_.Name }) -join ', ')
        return [pscustomobject]@{ Allowed = $false; State = 'Conflict'; PushMain = $false; PushTag = $false; Reason = '远程已有其他分支：' + $names + '；不会覆盖或续传现有项目。' }
    }
    $mainRefs = @($heads | Where-Object { $_.Name -ceq 'main' })
    if ($mainRefs.Count -ne 1) {
        return [pscustomobject]@{ Allowed = $false; State = 'Conflict'; PushMain = $false; PushTag = $false; Reason = '远程存在引用但没有唯一的 main；不会覆盖现有项目。' }
    }
    if ($mainRefs[0].Sha -ne $Head) {
        return [pscustomobject]@{ Allowed = $false; State = 'Diverged'; PushMain = $false; PushTag = $false; Reason = '远程 main 指向与本地 HEAD 不同的提交；不会推送、强推或覆盖。' }
    }
    $otherTags = @($tags | Where-Object { $_.Name -cne $Tag })
    if ($otherTags.Count -gt 0) {
        $names = (@($otherTags | ForEach-Object { $_.Name }) -join ', ')
        return [pscustomobject]@{ Allowed = $false; State = 'Conflict'; PushMain = $false; PushTag = $false; Reason = '远程已有其他标签：' + $names + '；不会向已有项目补推内容。' }
    }
    $tagRefs = @($tags | Where-Object { $_.Name -ceq $Tag })
    if ($tagRefs.Count -gt 1) {
        return [pscustomobject]@{ Allowed = $false; State = 'Conflict'; PushMain = $false; PushTag = $false; Reason = '远程存在重复的指定标签引用；已停止。' }
    }
    $pushTag = $true
    if ($tagRefs.Count -eq 1) {
        $tagCommit = [string]$tagRefs[0].PeeledSha
        if ([string]::IsNullOrWhiteSpace($tagCommit)) { $tagCommit = [string]$tagRefs[0].ObjectSha }
        if ($tagCommit -ne $Head) {
            return [pscustomobject]@{ Allowed = $false; State = 'Diverged'; PushMain = $false; PushTag = $false; Reason = '远程已存在该标签，但它不指向本地 HEAD；不会覆盖或移动标签。' }
        }
        $pushTag = $false
    }
    if ($pushTag) {
        return [pscustomobject]@{ Allowed = $true; State = 'SameHead'; PushMain = $false; PushTag = $true; Reason = '远程 main 已与本地 HEAD 相同，但指定标签不存在；只需补推该标签。' }
    }
    return [pscustomobject]@{ Allowed = $true; State = 'SameHead'; PushMain = $false; PushTag = $false; Reason = '远程 main 与该标签都已指向本地 HEAD；无需推送，只做最终核对。' }
}

function Test-ExistingRepository {
    param($Repository, [string]$Login)
    $issues = New-Object 'System.Collections.Generic.List[string]'
    if ($null -eq $Repository) {
        [void]$issues.Add('GitHub 未返回仓库信息。')
        return $issues.ToArray()
    }
    $name = [string](Get-ObjectProperty -Object $Repository -Name 'name')
    if ($name -cne $script:RepoName) { [void]$issues.Add('仓库名不是精确的 dsh-model-relay。') }
    $owner = Get-ObjectProperty -Object $Repository -Name 'owner'
    $ownerLogin = ''
    if ($null -ne $owner) { $ownerLogin = [string](Get-ObjectProperty -Object $owner -Name 'login') }
    if ($ownerLogin -ine $Login) { [void]$issues.Add('仓库不属于已验证的当前 GitHub 登录名。') }
    $fullName = [string](Get-ObjectProperty -Object $Repository -Name 'full_name')
    if ($fullName -ine ($Login + '/' + $script:RepoName)) { [void]$issues.Add('仓库 full_name 与目标不一致。') }
    $privateValue = Get-ObjectProperty -Object $Repository -Name 'private'
    if ($privateValue -ne $false) { [void]$issues.Add('仓库不是公开（public）仓库；不会修改可见性。') }
    $visibilityProp = $Repository.PSObject.Properties['visibility']
    if ($null -ne $visibilityProp -and ([string]$visibilityProp.Value -ine 'public')) { [void]$issues.Add('仓库 visibility 不是 public。') }
    if ((Get-ObjectProperty -Object $Repository -Name 'archived') -eq $true) { [void]$issues.Add('仓库已归档。') }
    if ((Get-ObjectProperty -Object $Repository -Name 'disabled') -eq $true) { [void]$issues.Add('仓库已禁用。') }
    if ((Get-ObjectProperty -Object $Repository -Name 'fork') -eq $true) { [void]$issues.Add('同名仓库是 fork；不覆盖或续传现有派生项目。') }
    $mirrorUrl = Get-ObjectProperty -Object $Repository -Name 'mirror_url'
    if ($null -ne $mirrorUrl -and [string]$mirrorUrl -ne '') { [void]$issues.Add('同名仓库是镜像仓库。') }
    $permissions = Get-ObjectProperty -Object $Repository -Name 'permissions'
    if ($null -ne $permissions) {
        $canPush = Get-ObjectProperty -Object $permissions -Name 'push'
        if ($canPush -eq $false) { [void]$issues.Add('当前 gh 账号没有该仓库的推送权限。') }
    }
    return $issues.ToArray()
}

function Get-GitHubLogin {
    param([string]$GhExe)
    $result = Invoke-Gh -GhExe $GhExe -Arguments @('api', '--hostname', 'github.com', '--method', 'GET', 'user')
    if ($result.ExitCode -ne 0) {
        $raw = Join-ProcessOutput $result
        $diagnostic = ConvertTo-SafeDiagnostic $raw
        if ($raw -match '(?i)(not logged|gh auth login|HTTP 401|Bad credentials|authentication required|no oauth token|not authenticated|invalid token|token.*expired|requires authentication)') {
            return [pscustomobject]@{ Kind = 'AuthRequired'; Login = ''; Id = 0; Error = $diagnostic }
        }
        return [pscustomobject]@{ Kind = 'Error'; Login = ''; Id = 0; Error = $diagnostic }
    }
    try {
        $user = $result.StdOut | ConvertFrom-Json
        $login = [string](Get-ObjectProperty -Object $user -Name 'login')
        $id = Get-ObjectProperty -Object $user -Name 'id'
        if ($login -notmatch '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$') {
            return [pscustomobject]@{ Kind = 'Error'; Login = ''; Id = 0; Error = 'GitHub API 返回的登录名格式不符合预期。' }
        }
        if ($null -eq $id) {
            return [pscustomobject]@{ Kind = 'Error'; Login = ''; Id = 0; Error = 'GitHub API 未返回账号 id。' }
        }
        return [pscustomobject]@{ Kind = 'Ok'; Login = $login; Id = [long]$id; Error = '' }
    }
    catch {
        return [pscustomobject]@{ Kind = 'Error'; Login = ''; Id = 0; Error = ('无法解析 GitHub 账号响应：' + (ConvertTo-SafeDiagnostic $_.Exception.Message)) }
    }
}

function Get-GitHubRepository {
    param([string]$GhExe, [string]$Login)
    $result = Invoke-Gh -GhExe $GhExe -Arguments @('api', '--hostname', 'github.com', '--method', 'GET', ('repos/' + $Login + '/' + $script:RepoName))
    if ($result.ExitCode -eq 0) {
        try {
            $repository = $result.StdOut | ConvertFrom-Json
            if ($null -eq $repository) {
                return [pscustomobject]@{ Kind = 'Error'; Repository = $null; Error = 'GitHub API 返回了空仓库信息。' }
            }
            return [pscustomobject]@{ Kind = 'Found'; Repository = $repository; Error = '' }
        }
        catch {
            return [pscustomobject]@{ Kind = 'Error'; Repository = $null; Error = ('无法解析仓库信息：' + (ConvertTo-SafeDiagnostic $_.Exception.Message)) }
        }
    }
    $raw = Join-ProcessOutput $result
    if (Test-GitHubNotFoundError -Text $raw) {
        return [pscustomobject]@{ Kind = 'Missing'; Repository = $null; Error = '' }
    }
    return [pscustomobject]@{ Kind = 'Error'; Repository = $null; Error = (ConvertTo-SafeDiagnostic $raw) }
}

function New-GitHubRepository {
    param([string]$GhExe)
    $arguments = @(
        'api', '--hostname', 'github.com', '--method', 'POST', 'user/repos',
        '-f', ('name=' + $script:RepoName),
        '-F', 'private=false',
        '-f', ('description=' + $script:ExpectedRepoDescription)
    )
    $result = Invoke-Gh -GhExe $GhExe -Arguments $arguments
    if ($result.ExitCode -ne 0) {
        $diagnostic = ConvertTo-SafeDiagnostic (Join-ProcessOutput $result)
        $hint = '创建仓库失败；未推送任何内容，也未改动任何已有仓库。'
        if ($diagnostic -match '(?i)(HTTP 422|already exists|name already exists)') {
            $hint = 'GitHub 拒绝创建（可能同名仓库已存在或无权限）；未覆盖、未修改任何已有仓库，也未推送任何内容。'
        }
        return [pscustomobject]@{ Ok = $false; Repository = $null; Error = ($hint + ' ' + $diagnostic) }
    }
    try {
        $repository = $result.StdOut | ConvertFrom-Json
        if ($null -eq $repository) { throw '空响应' }
        return [pscustomobject]@{ Ok = $true; Repository = $repository; Error = '' }
    }
    catch {
        return [pscustomobject]@{ Ok = $false; Repository = $null; Error = ('GitHub 返回成功但无法解析新仓库信息；请重新运行只读预检确认状态：' + (ConvertTo-SafeDiagnostic $_.Exception.Message)) }
    }
}

function Get-RemoteRefs {
    param([string]$RepoRoot, [string]$GhExe, [string]$TargetGitUrl)
    $config = Get-GhAuthGitConfig
    $environment = Get-GhAuthEnvironment -GhExe $GhExe
    $result = Invoke-Git -RepoRoot $RepoRoot -Arguments @('ls-remote', $TargetGitUrl, 'refs/heads/*', 'refs/tags/*') -ReadOnly -Config $config -ExtraEnvironment $environment
    if ($result.ExitCode -ne 0) {
        $diagnostic = ConvertTo-SafeDiagnostic (Join-ProcessOutput $result)
        return [pscustomobject]@{
            Ok = $false
            Heads = @()
            Tags = @()
            Category = (Get-GitErrorCategory -Text $diagnostic)
            Error = $diagnostic
        }
    }
    $parsed = ConvertFrom-LsRemoteOutput -Text $result.StdOut
    $parsed | Add-Member -NotePropertyName Category -NotePropertyValue '' -Force
    return $parsed
}

function Get-RemoteInspection {
    param([string]$RepoRoot, [string]$Login, [string]$GhExe)
    $origin = Get-OriginInspection -RepoRoot $RepoRoot -Login $Login
    if (-not $origin.Valid) {
        return [pscustomobject]@{ Allowed = $false; Stage = 'origin'; Message = $origin.Error; Category = ''; RepoExists = $false; Repo = $null; Refs = $null; Plan = $null; Origin = $origin }
    }
    try {
        Assert-NoUrlRewrites -RepoRoot $RepoRoot
    }
    catch {
        return [pscustomobject]@{ Allowed = $false; Stage = 'rewrite'; Message = $_.Exception.Message; Category = ''; RepoExists = $false; Repo = $null; Refs = $null; Plan = $null; Origin = $origin }
    }
    $lookup = Get-GitHubRepository -GhExe $GhExe -Login $Login
    if ($lookup.Kind -eq 'Error') {
        return [pscustomobject]@{ Allowed = $false; Stage = 'api'; Message = ('查询目标仓库失败：' + $lookup.Error); Category = ''; RepoExists = $false; Repo = $null; Refs = $null; Plan = $null; Origin = $origin }
    }
    if ($lookup.Kind -eq 'Missing') {
        $plan = [pscustomobject]@{ Allowed = $true; State = 'Missing'; PushMain = $true; PushTag = $true; Reason = '目标仓库不存在；将创建 PUBLIC 仓库并推送指定 main 与标签。若实际存在但无权查看，创建会失败并停止，不会覆盖。' }
        return [pscustomobject]@{ Allowed = $true; Stage = 'ok'; Message = ''; Category = ''; RepoExists = $false; Repo = $null; Refs = $null; Plan = $plan; Origin = $origin }
    }
    $repository = $lookup.Repository
    $issues = @(Test-ExistingRepository -Repository $repository -Login $Login)
    if ($issues.Count -gt 0) {
        return [pscustomobject]@{ Allowed = $false; Stage = 'existing-repo'; Message = ($issues -join ' '); Category = ''; RepoExists = $true; Repo = $repository; Refs = $null; Plan = $null; Origin = $origin }
    }
    $refs = Get-RemoteRefs -RepoRoot $RepoRoot -GhExe $GhExe -TargetGitUrl $script:TargetGitUrl
    if (-not $refs.Ok) {
        return [pscustomobject]@{ Allowed = $false; Stage = 'transport'; Message = $refs.Error; Category = $refs.Category; RepoExists = $true; Repo = $repository; Refs = $null; Plan = $null; Origin = $origin }
    }
    $plan = Get-RemotePublishDecision -RemoteRefs $refs -Head $script:LocalHead -Tag $script:Tag
    if (-not $plan.Allowed) {
        return [pscustomobject]@{ Allowed = $false; Stage = 'remote-state'; Message = $plan.Reason; Category = ''; RepoExists = $true; Repo = $repository; Refs = $refs; Plan = $plan; Origin = $origin }
    }
    return [pscustomobject]@{ Allowed = $true; Stage = 'ok'; Message = ''; Category = ''; RepoExists = $true; Repo = $repository; Refs = $refs; Plan = $plan; Origin = $origin }
}

function Add-ValidationCheck {
    param($Checks, [string]$Name, [bool]$Ok, [string]$Detail = '')
    [void]$Checks.Add([pscustomobject]@{ Name = $Name; Ok = $Ok; Detail = $Detail })
}

function Test-LocalRepository {
    param([string]$RepoRoot)
    $checks = New-Object 'System.Collections.Generic.List[object]'
    $info = [ordered]@{ Version = ''; Head = ''; VerifySummary = '' }

    $packageOk = $false
    $packageDetail = '需要 name=dsh-model-relay、version=1.0.0-beta.1、license=MIT、private=true。'
    $packagePath = Join-Path $RepoRoot 'package.json'
    if (Test-Path -LiteralPath $packagePath -PathType Leaf) {
        try {
            $rawPackage = Get-Content -LiteralPath $packagePath -Raw -Encoding UTF8
            $package = $rawPackage | ConvertFrom-Json
            $pkgName = [string](Get-ObjectProperty -Object $package -Name 'name')
            $pkgVersion = [string](Get-ObjectProperty -Object $package -Name 'version')
            $pkgLicense = [string](Get-ObjectProperty -Object $package -Name 'license')
            $pkgPrivate = Get-ObjectProperty -Object $package -Name 'private'
            $packageOk = ($pkgName -ceq $script:RepoName -and $pkgVersion -ceq $script:Version -and $pkgLicense -ceq 'MIT' -and $pkgPrivate -eq $true)
            if ($packageOk) {
                $info.Version = $pkgVersion
                $packageDetail = $pkgName + '@' + $pkgVersion + '，MIT，private=true'
            }
            else {
                $packageDetail = '实际：name=' + $pkgName + '，version=' + $pkgVersion + '，license=' + $pkgLicense + '，private=' + [string]$pkgPrivate + '；要求 name=dsh-model-relay、version=1.0.0-beta.1、license=MIT、private=true。'
            }
        }
        catch {
            $packageDetail = '无法解析 package.json：' + (ConvertTo-SafeDiagnostic $_.Exception.Message)
        }
    }
    else {
        $packageDetail = '缺少 package.json。'
    }
    Add-ValidationCheck -Checks $checks -Name 'package.json 身份、版本、MIT 与禁止 npm 发布标志' -Ok $packageOk -Detail $packageDetail

    $licensePath = Join-Path $RepoRoot 'LICENSE'
    $licenseOk = $false
    $licenseDetail = '缺少 LICENSE 或不是 MIT License 文本。'
    if (Test-Path -LiteralPath $licensePath -PathType Leaf) {
        try {
            $licenseText = [IO.File]::ReadAllText($licensePath, [Text.Encoding]::UTF8)
            $licenseOk = ($licenseText -match '(?m)^MIT License\s*$')
            if ($licenseOk) { $licenseDetail = 'LICENSE 为 MIT License。' }
        }
        catch { $licenseDetail = '无法读取 LICENSE。' }
    }
    Add-ValidationCheck -Checks $checks -Name 'MIT 许可证文件' -Ok $licenseOk -Detail $licenseDetail

    $workflowPath = Join-Path $RepoRoot '.github\workflows\release.yml'
    $workflowOk = $false
    $workflowDetail = '缺少在 push.tags = v* 时触发的 .github/workflows/release.yml。'
    if (Test-Path -LiteralPath $workflowPath -PathType Leaf) {
        try {
            $workflowText = [IO.File]::ReadAllText($workflowPath, [Text.Encoding]::UTF8)
            $workflowOk = [bool]($workflowText -match '(?ms)^on:\s*\r?\n\s+push:\s*\r?\n\s+tags:\s*\r?\n\s+-\s+[''"]?v\*[''"]?')
            if ($workflowOk) { $workflowDetail = 'push 标签 v* 时触发 .github/workflows/release.yml。' }
        }
        catch { $workflowDetail = '无法读取 release.yml。' }
    }
    Add-ValidationCheck -Checks $checks -Name '标签触发的 Release 工作流' -Ok $workflowOk -Detail $workflowDetail

    $inside = Invoke-Git -RepoRoot $RepoRoot -Arguments @('rev-parse', '--is-inside-work-tree') -ReadOnly
    $prefix = Invoke-Git -RepoRoot $RepoRoot -Arguments @('rev-parse', '--show-prefix') -ReadOnly
    $rootOk = ($inside.ExitCode -eq 0 -and $inside.StdOut.Trim() -eq 'true' -and $prefix.ExitCode -eq 0 -and $prefix.StdOut.Trim() -eq '')
    if (-not $rootOk) {
        Add-ValidationCheck -Checks $checks -Name '脚本所在 dsh-model-relay 是独立 Git 仓库根目录' -Ok $false -Detail '当前目录不是独立 Git 仓库根目录（可能尚未初始化，或只是父仓库的子目录）。请先把 dsh-model-relay 初始化为独立仓库；脚本不会自动初始化。'
        return [pscustomobject]@{ Ok = $false; Checks = $checks.ToArray(); Info = $info }
    }
    Add-ValidationCheck -Checks $checks -Name '脚本所在 dsh-model-relay 是独立 Git 仓库根目录' -Ok $true -Detail '由脚本位置定位；不是父仓库的子目录'

    $branchResult = Invoke-Git -RepoRoot $RepoRoot -Arguments @('symbolic-ref', '--quiet', '--short', 'HEAD') -ReadOnly
    $branchName = ''
    if ($branchResult.ExitCode -eq 0) { $branchName = [string]$branchResult.StdOut.Trim() }
    $branchOk = ($branchResult.ExitCode -eq 0 -and $branchName -ceq $script:MainBranch)
    $branchDetail = '实际分支：' + $(if ($branchName) { $branchName } else { '(detached 或不可读)' }) + '；必须检出 main。'
    if ($branchOk) { $branchDetail = 'HEAD 已附于 main' }
    Add-ValidationCheck -Checks $checks -Name '当前检出分支为 main' -Ok $branchOk -Detail $branchDetail

    $headResult = Invoke-Git -RepoRoot $RepoRoot -Arguments @('rev-parse', '--verify', 'HEAD^{commit}') -ReadOnly
    $head = ''
    if ($headResult.ExitCode -eq 0) { $head = ([string]$headResult.StdOut.Trim()).ToLowerInvariant() }
    $headOk = ($headResult.ExitCode -eq 0 -and $head -match '^[0-9a-f]{40}(?:[0-9a-f]{24})?$')
    if ($headOk) {
        $script:LocalHead = $head
        $info.Head = $head
    }
    $headDetail = '未找到有效的 HEAD commit；请先提交。'
    if ($headOk) { $headDetail = $head }
    Add-ValidationCheck -Checks $checks -Name '存在已提交的 HEAD' -Ok $headOk -Detail $headDetail

    $mainResult = Invoke-Git -RepoRoot $RepoRoot -Arguments @('rev-parse', '--verify', 'refs/heads/main^{commit}') -ReadOnly
    $mainSha = ''
    if ($mainResult.ExitCode -eq 0) { $mainSha = ([string]$mainResult.StdOut.Trim()).ToLowerInvariant() }
    $mainOk = ($headOk -and $mainResult.ExitCode -eq 0 -and $mainSha -ceq $head)
    $mainDetail = 'refs/heads/main 缺失或与 HEAD 不同。'
    if ($mainOk) { $mainDetail = 'refs/heads/main = HEAD' }
    Add-ValidationCheck -Checks $checks -Name '本地 main 分支指向 HEAD' -Ok $mainOk -Detail $mainDetail

    $tagResult = Invoke-Git -RepoRoot $RepoRoot -Arguments @('rev-parse', '-q', '--verify', ('refs/tags/' + $script:Tag + '^{commit}')) -ReadOnly
    $tagSha = ''
    if ($tagResult.ExitCode -eq 0) { $tagSha = ([string]$tagResult.StdOut.Trim()).ToLowerInvariant() }
    $tagOk = ($headOk -and $tagResult.ExitCode -eq 0 -and $tagSha -ceq $head)
    $tagDetail = '缺少本地标签 ' + $script:Tag + ' 或它不指向 HEAD。请先人工核对并创建指向 HEAD 的本地标签；脚本不会自动创建、移动或删除标签。'
    if ($tagOk) { $tagDetail = $script:Tag + ' -> ' + $head + '（解引用后为提交）' }
    Add-ValidationCheck -Checks $checks -Name ('本地标签 ' + $script:Tag + ' 指向 HEAD') -Ok $tagOk -Detail $tagDetail

    $statusResult = Invoke-Git -RepoRoot $RepoRoot -Arguments @('status', '--porcelain=v1', '--untracked-files=all') -ReadOnly
    $statusText = ''
    if ($statusResult.ExitCode -eq 0) { $statusText = [string]$statusResult.StdOut.Trim() }
    $cleanOk = ($statusResult.ExitCode -eq 0 -and $statusText -eq '')
    $cleanDetail = '工作区（含未跟踪文件）干净；所有发布内容均已提交。'
    if ($statusResult.ExitCode -ne 0) { $cleanDetail = '无法读取 git status：' + (ConvertTo-SafeDiagnostic (Join-ProcessOutput $statusResult)) }
    elseif (-not $cleanOk) {
        $dirtyLines = @($statusText -split '\r?\n' | Where-Object { $_.Trim() -ne '' } | Select-Object -First 6)
        $cleanDetail = '工作区不干净，含未提交或未跟踪内容：' + ($dirtyLines -join '; ') + '。请先自行审阅并提交；脚本不会提交、暂存或清理文件。'
    }
    Add-ValidationCheck -Checks $checks -Name 'Git 工作区与索引干净（含未跟踪文件）' -Ok $cleanOk -Detail $cleanDetail

    if ([string]::IsNullOrWhiteSpace($script:NodeExe)) {
        Add-ValidationCheck -Checks $checks -Name 'node verify.mjs 验证' -Ok $false -Detail '找不到 node.exe，无法验证。'
    }
    else {
        $verifyResult = Invoke-Process -FilePath $script:NodeExe -Arguments @('verify.mjs') -WorkingDirectory $RepoRoot -Environment @{ 'NODE_OPTIONS' = ''; 'NODE_PATH' = '' }
        $verifyOk = ($verifyResult.ExitCode -eq 0)
        $verifySummary = ''
        if ($verifyOk) {
            $passLines = @($verifyResult.StdOut -split '\r?\n' | Where-Object { $_ -match '^\s*PASS\b' })
            if ($passLines.Count -gt 0) { $verifySummary = $passLines[$passLines.Count - 1].Trim() }
            $info.VerifySummary = $verifySummary
        }
        $postStatus = Invoke-Git -RepoRoot $RepoRoot -Arguments @('status', '--porcelain=v1', '--untracked-files=all') -ReadOnly
        $postHeadRes = Invoke-Git -RepoRoot $RepoRoot -Arguments @('rev-parse', '--verify', 'HEAD^{commit}') -ReadOnly
        $postTagRes = Invoke-Git -RepoRoot $RepoRoot -Arguments @('rev-parse', '-q', '--verify', ('refs/tags/' + $script:Tag + '^{commit}')) -ReadOnly
        $postHead = ''
        if ($postHeadRes.ExitCode -eq 0) { $postHead = ([string]$postHeadRes.StdOut.Trim()).ToLowerInvariant() }
        $postTag = ''
        if ($postTagRes.ExitCode -eq 0) { $postTag = ([string]$postTagRes.StdOut.Trim()).ToLowerInvariant() }
        $postClean = ($postStatus.ExitCode -eq 0 -and [string]$postStatus.StdOut.Trim() -eq '')
        $unchanged = ($postClean -and $headOk -and $postHead -ceq $head -and $tagOk -and $postTag -ceq $head)
        if ($verifyOk -and $unchanged) {
            $detail = 'node verify.mjs 退出码 0'
            if ($verifySummary -ne '') { $detail += '；' + $verifySummary }
            $detail += '；验证后工作区干净且 HEAD / 标签未变。'
            Add-ValidationCheck -Checks $checks -Name 'node verify.mjs 验证' -Ok $true -Detail $detail
        }
        elseif (-not $verifyOk) {
            $failure = ConvertTo-SafeDiagnostic (Join-ProcessOutput $verifyResult)
            Add-ValidationCheck -Checks $checks -Name 'node verify.mjs 验证' -Ok $false -Detail ('node verify.mjs 失败（退出码 ' + $verifyResult.ExitCode + '）：' + $failure)
        }
        else {
            Add-ValidationCheck -Checks $checks -Name 'node verify.mjs 验证' -Ok $false -Detail 'node verify.mjs 改变了工作区、HEAD 或标签，或验证后无法重新核对仓库状态；已拒绝发布。'
        }
    }

    $ok = (@($checks | Where-Object { -not $_.Ok }).Count -eq 0)
    return [pscustomobject]@{ Ok = $ok; Checks = $checks.ToArray(); Info = $info }
}

function Show-LocalChecks {
    param($Local)
    foreach ($check in @($Local.Checks)) {
        if ($check.Ok) { Write-Pass ($check.Name + '：' + $check.Detail) }
        else { Write-Fail ($check.Name + '：' + $check.Detail) }
    }
}

function Show-AuthGuidance {
    Write-Warn '未检测到已验证的 GitHub 登录（通过 gh 自身认证检查 github.com 失败）。'
    Write-Host '        请由你本人在终端运行（脚本不会代你登录，也不会读取或捕获令牌）：'
    Write-Host '            gh auth login -h github.com --web'
    Write-Host '        浏览器登录由你完成。若 gh 询问 Git 协议请选择 HTTPS；若询问是否配置 Git 凭据助手等全局设置，请选择否。'
    Write-Host '        不要把密码、一次性代码或 token 输入本脚本。完成后回到本窗口重试。'
}

function Show-RemoteInspection {
    param([string]$Login, $Inspection)
    Write-Section 'GitHub 远程只读预检'
    Write-Host ('GitHub 登录名（gh 自身认证已验证）: ' + $Login)
    Write-Host ('公开仓库目标（PUBLIC）            : https://github.com/' + $Login + '/' + $script:RepoName)
    Write-Host ('Git 规范推送地址                   : https://github.com/' + $Login + '/' + $script:RepoName + '.git')
    if ($Inspection.Origin.Present) {
        Write-Pass '本地已有 origin；fetch 与 push 地址均唯一且精确匹配上述规范 HTTPS 地址。'
    }
    else {
        Write-Warn '本地没有 origin；推送将使用显式规范 HTTPS 地址，成功后才会添加匹配的 origin（不会设置 upstream）。'
    }
    if (-not $Inspection.Allowed) {
        if ($Inspection.Stage -eq 'transport') {
            Write-Fail ('无法读取远程引用：' + $Inspection.Message)
            Show-GitTransportGuidance -Category $Inspection.Category
        }
        else {
            Write-Fail $Inspection.Message
        }
        return
    }
    if (-not $Inspection.RepoExists) {
        Write-Pass '目标仓库当前不存在（GitHub API 返回 404）。'
    }
    else {
        Write-Pass '目标仓库已存在，属于当前登录名、公开、非归档、非禁用、非 fork，且当前账号有推送权限。'
    }
    Write-Host ('远程计划：' + $Inspection.Plan.Reason)
    Write-Host '本次为只读检查：未创建仓库、未推送、未改动本地 Git 或远程引用。'
}

function Show-PublishConfirmation {
    param([string]$Login, $Inspection, $Local)
    Write-Section '公开仓库发布确认（任何人均可查看和下载）'
    Write-Host ('  GitHub 登录名（已验证）: ' + $Login)
    Write-Host ('  公开仓库目标（PUBLIC） : https://github.com/' + $Login + '/' + $script:RepoName)
    Write-Host ('  项目 / 版本 / 许可证   : dsh-model-relay / ' + $script:Version + ' / MIT')
    Write-Host ('  将发布本地 HEAD        : ' + $Local.Info.Head + ' (main)')
    Write-Host ('  将发布的标签           : ' + $script:Tag + ' -> ' + $Local.Info.Head)
    if ($Inspection.RepoExists) {
        if ($Inspection.Plan.State -eq 'Empty') { Write-Host '  远程状态与动作         : 已有公开空仓库；按空仓库续传，仅推送指定 main 与标签。' }
        elseif ($Inspection.Plan.PushTag) { Write-Host '  远程状态与动作         : 同一 HEAD 已存在，但缺少指定标签；仅补推指定标签。' }
        else { Write-Host '  远程状态与动作         : main 与指定标签均已指向本地 HEAD；不推送，仅最终核对并补齐缺失的本地 origin。' }
    }
    else {
        Write-Host '  远程状态与动作         : 目标不存在；创建 PUBLIC 仓库，再推送指定 main 与标签。'
    }
    Write-Host ('  发布方式               : 仅 HTTPS 推送 refs/heads/main 与 refs/tags/' + $script:Tag + '；不发布到 npm。')
    Write-Host '  不会执行               : 强推、删除、改名、改可见性、推送其他分支/标签或其他仓库数据。'
    Write-Host '  标签推送将触发         : .github/workflows/release.yml 打包 GitHub Release。'
}

function Read-PublishConfirmation {
    $answer = Read-Host '如确认将上述公开仓库发布到该 GitHub 登录名，请输入大写 PUBLISH（其他输入或回车取消）'
    return ($answer -ceq 'PUBLISH')
}

function Test-InteractiveConsole {
    try {
        if (-not [Environment]::UserInteractive) { return $false }
        if ([Console]::IsInputRedirected -or [Console]::IsOutputRedirected) { return $false }
        return $true
    }
    catch { return $false }
}

function Resolve-GitHubLoginForPublish {
    param([string]$GhExe, [switch]$AllowInteractiveRetry, [switch]$Yes)
    while ($true) {
        $auth = Get-GitHubLogin -GhExe $GhExe
        if ($auth.Kind -eq 'Ok') { return $auth }
        if ($auth.Kind -eq 'AuthRequired') {
            Show-AuthGuidance
            if ($Yes -or $AllowInteractiveRetry -eq $false -or (-not (Test-InteractiveConsole))) {
                return $auth
            }
            Write-Host '        请在另一个终端完成上述浏览器登录。登录完成后回到本窗口直接按 Enter 重新检查；输入其他内容并回车则取消。'
            $reply = Read-Host
            if ($reply -ne '') {
                return [pscustomobject]@{ Kind = 'AuthRequired'; Login = ''; Id = 0; Error = '用户取消登录重试。' }
            }
            continue
        }
        Write-Fail ('无法通过 gh 自身认证查询 GitHub 登录名：' + $auth.Error)
        return $auth
    }
}

function Invoke-PublishMode {
    param($Tools, [string]$RepoRoot, $Local)
    Write-Section 'GitHub 认证'
    $auth = Resolve-GitHubLoginForPublish -GhExe $Tools.Gh.Path -AllowInteractiveRetry -Yes:$Yes
    if ($auth.Kind -ne 'Ok') {
        if ($auth.Kind -eq 'AuthRequired') { Write-Fail '尚未完成 gh 登录；未创建仓库、未推送、未改动本地 Git。' }
        return $(if ($auth.Kind -eq 'AuthRequired') { 4 } else { 1 })
    }
    $login = $auth.Login
    Write-Pass ('已验证 github.com 登录名：' + $login)
    $targetGitUrl = 'https://github.com/' + $login + '/' + $script:RepoName + '.git'
    $script:TargetGitUrl = $targetGitUrl

    $inspection = Get-RemoteInspection -RepoRoot $RepoRoot -Login $login -GhExe $Tools.Gh.Path
    Show-RemoteInspection -Login $login -Inspection $inspection
    if (-not $inspection.Allowed) { return 1 }
    Show-PublishConfirmation -Login $login -Inspection $inspection -Local $Local

    if (-not $Yes) {
        if (-not (Test-InteractiveConsole)) {
            Write-Fail '当前不是交互式终端，无法取得用户确认。未做任何修改；请在交互式终端运行，或由已确认的入口传入 -Publish -Yes。'
            return 1
        }
        if (-not (Read-PublishConfirmation)) {
            Write-Warn '已取消。未创建仓库、未推送、未改动本地 Git 或远程。'
            return 1
        }
    }
    else {
        Write-Host '[确认] 已由启动入口或调用者通过 -Publish -Yes 明确确认；开始执行发布步骤。'
    }

    Write-Section '确认后复核本地仓库（只读）'
    $localAgain = Test-LocalRepository -RepoRoot $RepoRoot
    if (-not $localAgain.Ok) {
        Show-LocalChecks -Local $localAgain
        Write-Fail '确认后本地复核失败；未创建仓库、未推送、未改动远程。'
        return 3
    }
    Write-Pass ('本地复核通过，node verify.mjs 的 HEAD 仍为 ' + $localAgain.Info.Head + '。')

    $authAgain = Get-GitHubLogin -GhExe $Tools.Gh.Path
    if ($authAgain.Kind -ne 'Ok') {
        Write-Fail '确认后无法重新验证 GitHub 登录；未创建仓库、未推送。'
        return 1
    }
    if ($authAgain.Login -ine $login -or $authAgain.Id -ne $auth.Id) {
        Write-Fail ('确认后当前 gh 登录账号发生变化（原为 ' + $login + '）；未创建仓库、未推送。请重新运行预检。')
        return 1
    }

    $inspection2 = Get-RemoteInspection -RepoRoot $RepoRoot -Login $login -GhExe $Tools.Gh.Path
    if (-not $inspection2.Allowed) {
        Show-RemoteInspection -Login $login -Inspection $inspection2
        Write-Fail '确认后远程状态复核未通过；未创建仓库、未推送。'
        return 1
    }
    $expectedNewRepo = (-not $inspection.RepoExists)

    $decision = $null
    if ($expectedNewRepo) {
        if ($inspection2.RepoExists) {
            Write-Fail '确认后目标仓库已出现（可能被并发创建）；为确保不覆盖现有项目，本次未创建、未推送。请重新运行只读预检。'
            return 1
        }
        Write-Section '创建公开仓库（等待确认后才执行）'
        Write-Host ('[执行] 通过 gh 自身认证 POST user/repos，创建属于 ' + $login + ' 的 PUBLIC 仓库 ' + $script:RepoName + '（不传初始化内容，不调用 gh repo create，不推送其他仓库）。')
        $created = New-GitHubRepository -GhExe $Tools.Gh.Path
        if (-not $created.Ok) {
            Write-Fail $created.Error
            return 1
        }
        $createdIssues = @(Test-ExistingRepository -Repository $created.Repository -Login $login)
        if ($createdIssues.Count -gt 0) {
            Write-Fail ('新建仓库的安全校验未通过：' + ($createdIssues -join ' ') + ' 未推送任何内容。')
            return 1
        }
        Write-Pass ('已创建公开仓库：https://github.com/' + $login + '/' + $script:RepoName)
        $freshRefs = Get-RemoteRefs -RepoRoot $RepoRoot -GhExe $Tools.Gh.Path -TargetGitUrl $targetGitUrl
        if (-not $freshRefs.Ok) {
            Write-Fail ('仓库已创建，但无法读取其引用；未推送。' + $freshRefs.Error)
            Show-GitTransportGuidance -Category $freshRefs.Category
            Write-Host '        新仓库为空时可在修复后重试；脚本会把它当作空仓库安全续传。'
            return 1
        }
        $decision = Get-RemotePublishDecision -RemoteRefs $freshRefs -Head $localAgain.Info.Head -Tag $script:Tag
        if (-not $decision.Allowed -or $decision.State -ne 'Empty') {
            Write-Fail ('新建仓库后引用状态不是预期的空仓库，已停止且未推送：' + $decision.Reason)
            return 1
        }
    }
    else {
        if (-not $inspection2.RepoExists) {
            Write-Fail '确认后目标仓库消失；未重新创建、未推送。请重新运行只读预检。'
            return 1
        }
        $decision = $inspection2.Plan
    }

    $pushed = $false
    if ($decision.PushMain -or $decision.PushTag) {
        $refspecs = New-Object 'System.Collections.Generic.List[string]'
        if ($decision.PushMain) { [void]$refspecs.Add('refs/heads/main:refs/heads/main') }
        if ($decision.PushTag) { [void]$refspecs.Add('refs/tags/' + $script:Tag + ':refs/tags/' + $script:Tag) }
        Write-Section '推送指定引用（不强制）'
        Write-Host ('[执行] git push 到 ' + $targetGitUrl)
        foreach ($refspec in $refspecs) { Write-Host ('         ' + $refspec) }
        Write-Host '         使用临时 gh 凭据助手；不推送其他分支、标签、submodule 或镜像数据。'
        $pushConfig = @(Get-GhAuthGitConfig) + @('push.followTags=false', 'push.recurseSubmodules=no')
        $pushArgs = @('push', '--recurse-submodules=no', '--no-follow-tags', $targetGitUrl) + $refspecs.ToArray()
        $pushResult = Invoke-Git -RepoRoot $RepoRoot -Arguments $pushArgs -Config $pushConfig -ExtraEnvironment (Get-GhAuthEnvironment -GhExe $Tools.Gh.Path)
        if ($pushResult.ExitCode -ne 0) {
            $diagnostic = ConvertTo-SafeDiagnostic (Join-ProcessOutput $pushResult)
            $category = Get-GitErrorCategory -Text $diagnostic
            if ($category -eq 'Tls' -or $category -eq 'Auth') {
                Write-Fail ('推送未完成：' + $diagnostic)
                Show-GitTransportGuidance -Category $category
            }
            else {
                Write-Fail ('推送未完成（未使用强推，也不会自动重试或覆盖）：' + $diagnostic)
                Write-Host '        如远程在确认后发生变化，Git 会拒绝非快进更新；请重新运行只读预检，不会强制推送。'
            }
            return 1
        }
        $pushed = $true
        Write-Pass 'git push 命令成功完成。'
    }
    else {
        Write-Section '推送检查'
        Write-Pass '远程 main 与指定标签均已指向本地 HEAD；无需再次推送。'
    }

    Write-Section '推送后最终核对（只读）'
    $postRefs = Get-RemoteRefs -RepoRoot $RepoRoot -GhExe $Tools.Gh.Path -TargetGitUrl $targetGitUrl
    if (-not $postRefs.Ok) {
        Write-Fail ('推送后无法读取远程引用，不能确认发布成功：' + $postRefs.Error)
        Show-GitTransportGuidance -Category $postRefs.Category
        return 1
    }
    $postDecision = Get-RemotePublishDecision -RemoteRefs $postRefs -Head $localAgain.Info.Head -Tag $script:Tag
    if (-not $postDecision.Allowed -or $postDecision.PushMain -or $postDecision.PushTag) {
        Write-Fail ('最终核对失败：远程 main / 标签尚未都与本地 HEAD 一致。' + $postDecision.Reason + ' 未进行任何强推、删除或改写。')
        return 1
    }
    Write-Pass ('最终核对通过：远程 main = ' + $localAgain.Info.Head + '，且 ' + $script:Tag + ' 解引用后指向同一提交。')

    Write-Section '本地 origin 关联'
    if ($inspection2.Origin.Present) {
        Write-Pass 'origin 已存在且 fetch/push 地址匹配；保持不变，未修改任何 remote。'
    }
    else {
        $addResult = Invoke-Git -RepoRoot $RepoRoot -Arguments @('remote', 'add', 'origin', $targetGitUrl)
        if ($addResult.ExitCode -ne 0) {
            Write-Fail ('远程发布已核对成功，但添加本地 origin 失败：' + (ConvertTo-SafeDiagnostic (Join-ProcessOutput $addResult)) + ' 请自行检查本地 remote；未改动远程内容。')
            return 1
        }
        $originAfter = Get-OriginInspection -RepoRoot $RepoRoot -Login $login
        if (-not $originAfter.Valid -or -not $originAfter.Present) {
            Write-Fail ('远程发布已核对成功，但 origin 添加后核对失败：' + $originAfter.Error + ' 未改动远程内容。')
            return 1
        }
        Write-Pass ('已添加规范 origin：' + $targetGitUrl + '（仅本地 remote 配置，未设置 upstream）。')
    }

    Write-Section '发布完成'
    Write-Host ('公开仓库：https://github.com/' + $login + '/' + $script:RepoName)
    Write-Host ('版本：' + $script:Version + '；许可证：MIT；标签：' + $script:Tag + '；提交：' + $localAgain.Info.Head)
    Write-Host ('Release 工作流：https://github.com/' + $login + '/' + $script:RepoName + '/actions/workflows/release.yml')
    if ($pushed) {
        Write-Host '标签是随本次推送发送的；如事件正常流转，.github/workflows/release.yml 将由该标签推送触发打包 GitHub Release。'
        Write-Host '脚本不直接创建 Release，也不执行 npm 发布。请在 GitHub Actions 页面查看由 GitHub 实际执行的结果。'
    }
    else {
        Write-Host '本次没有发送新的标签推送，因此不会重新触发 Release 工作流；脚本没有删除或改写任何标签/发布。'
    }
    return 0
}

function Get-DirectorySnapshot {
    param([string]$Root)
    $fullRoot = [IO.Path]::GetFullPath($Root).TrimEnd('\', '/')
    $prefix = $fullRoot + [IO.Path]::DirectorySeparatorChar
    $entries = @(Get-ChildItem -LiteralPath $fullRoot -Force -Recurse | Where-Object { -not $_.PSIsContainer } | Sort-Object FullName)
    $lines = New-Object 'System.Collections.Generic.List[string]'
    foreach ($entry in $entries) {
        $relative = $entry.FullName
        if ($relative.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { $relative = $relative.Substring($prefix.Length) }
        $hash = (Get-FileHash -LiteralPath $entry.FullName -Algorithm SHA256).Hash
        [void]$lines.Add($relative + '=' + $hash)
    }
    return ($lines -join [Environment]::NewLine)
}

function Invoke-SelfTest {
    param([string]$ScriptPath, [string]$GitExe, [string]$NodeExe)
    $script:SelfTestPassed = 0
    $script:SelfTestFailed = 0
    $script:GitExe = $GitExe
    $script:NodeExe = $NodeExe

    function Add-SelfTestResult {
        param([string]$Name, [bool]$Condition, [string]$Detail = '')
        if ($Condition) {
            $script:SelfTestPassed += 1
            Write-Host ('[自检通过] ' + $Name)
        }
        else {
            $script:SelfTestFailed += 1
            Write-Host ('[自检失败] ' + $Name + $(if ($Detail -ne '') { '：' + $Detail } else { '' })) -ForegroundColor Red
        }
    }

    Write-Section '脚本内离线自检（只使用临时目录；不访问真实 GitHub，不读写真实仓库）'
    $parseErrors = @(Get-PowerShellParseErrors -Path $ScriptPath)
    Add-SelfTestResult -Name 'PowerShell AST 语法检查' -Condition ($parseErrors.Count -eq 0) -Detail ((@($parseErrors | ForEach-Object { $_.Message })) -join '; ')

    $urlCases = @(
        @{ Url = 'https://github.com/octocat/dsh-model-relay.git'; Login = 'octocat'; Expected = $true },
        @{ Url = 'https://github.com/octocat/dsh-model-relay'; Login = 'OCTOCAT'; Expected = $true },
        @{ Url = 'https://github.com/octocat/dsh-model-relay/'; Login = 'octocat'; Expected = $true },
        @{ Url = 'http://github.com/octocat/dsh-model-relay.git'; Login = 'octocat'; Expected = $false },
        @{ Url = 'https://github.com/other/dsh-model-relay.git'; Login = 'octocat'; Expected = $false },
        @{ Url = 'https://github.com/octocat/another-repo.git'; Login = 'octocat'; Expected = $false },
        @{ Url = 'https://x:y@github.com/octocat/dsh-model-relay.git'; Login = 'octocat'; Expected = $false },
        @{ Url = 'https://github.com/octocat/dsh-model-relay.git?x=1'; Login = 'octocat'; Expected = $false },
        @{ Url = 'https://github.com.evil.invalid/octocat/dsh-model-relay.git'; Login = 'octocat'; Expected = $false },
        @{ Url = 'ssh://git@github.com/octocat/dsh-model-relay.git'; Login = 'octocat'; Expected = $false }
    )
    $urlPass = $true
    foreach ($case in $urlCases) {
        if ((Test-CanonicalRemoteUrl -Url $case.Url -Login $case.Login) -ne $case.Expected) { $urlPass = $false }
    }
    Add-SelfTestResult -Name '只接受规范 HTTPS origin（拒绝凭据、其他仓库、其他主机与 SSH）' -Condition $urlPass

    Add-SelfTestResult -Name '404 识别仅针对明确的 HTTP 404' -Condition ((Test-GitHubNotFoundError -Text 'gh: Not Found (HTTP 404)') -and -not (Test-GitHubNotFoundError -Text 'gh: Server Error (HTTP 502)') -and -not (Test-GitHubNotFoundError -Text 'this text says 404 inside prose'))

    $authGitConfig = @(Get-GhAuthGitConfig)
    $authEnvironment = Get-GhAuthEnvironment -GhExe ''
    $tlsForced = ($authEnvironment['GIT_SSL_NO_VERIFY'] -eq '0' -and ($authGitConfig -contains 'http.sslVerify=true') -and ($authGitConfig -contains 'http.https://github.com.sslVerify=true'))
    Add-SelfTestResult -Name 'Git 网络命令按次强制 TLS 证书校验，并清空 GIT_SSL_NO_VERIFY 环境旁路' -Condition $tlsForced

    $publicRepoFixture = [pscustomobject]@{
        name = 'dsh-model-relay'; owner = [pscustomobject]@{ login = 'octocat' }; full_name = 'octocat/dsh-model-relay';
        private = $false; visibility = 'public'; archived = $false; disabled = $false; fork = $false; mirror_url = $null;
        permissions = [pscustomobject]@{ push = $true }
    }
    Add-SelfTestResult -Name '当前登录名拥有的公开非派生仓库通过既有仓库元数据检查' -Condition (@(Test-ExistingRepository -Repository $publicRepoFixture -Login 'octocat').Count -eq 0)
    $privateRepoFixture = [pscustomobject]@{
        name = 'dsh-model-relay'; owner = [pscustomobject]@{ login = 'octocat' }; full_name = 'octocat/dsh-model-relay';
        private = $true; visibility = 'private'; archived = $false; disabled = $false; fork = $false; mirror_url = $null;
        permissions = [pscustomobject]@{ push = $true }
    }
    Add-SelfTestResult -Name '已有同名空私有仓库被拒绝且不可能被改为公开' -Condition (@(Test-ExistingRepository -Repository $privateRepoFixture -Login 'octocat').Count -gt 0)
    $foreignOwnerFixture = [pscustomobject]@{
        name = 'dsh-model-relay'; owner = [pscustomobject]@{ login = 'someone-else' }; full_name = 'someone-else/dsh-model-relay';
        private = $false; visibility = 'public'; archived = $false; disabled = $false; fork = $false; mirror_url = $null;
        permissions = [pscustomobject]@{ push = $true }
    }
    Add-SelfTestResult -Name '他人所有的同名公开仓库被拒绝' -Condition (@(Test-ExistingRepository -Repository $foreignOwnerFixture -Login 'octocat').Count -gt 0)
    $forkRepoFixture = [pscustomobject]@{
        name = 'dsh-model-relay'; owner = [pscustomobject]@{ login = 'octocat' }; full_name = 'octocat/dsh-model-relay';
        private = $false; visibility = 'public'; archived = $false; disabled = $false; fork = $true; mirror_url = $null;
        permissions = [pscustomobject]@{ push = $true }
    }
    Add-SelfTestResult -Name '同名 fork 仓库被拒绝' -Condition (@(Test-ExistingRepository -Repository $forkRepoFixture -Login 'octocat').Count -gt 0)

    $head = '1111111111111111111111111111111111111111'
    $other = '2222222222222222222222222222222222222222'
    $tag = $script:Tag
    $emptyRefs = [pscustomobject]@{ Ok = $true; Heads = @(); Tags = @(); Error = '' }
    $emptyDecision = Get-RemotePublishDecision -RemoteRefs $emptyRefs -Head $head -Tag $tag
    Add-SelfTestResult -Name '空仓库允许推送 main 与指定标签' -Condition ($emptyDecision.Allowed -and $emptyDecision.State -eq 'Empty' -and $emptyDecision.PushMain -and $emptyDecision.PushTag)

    $sameNoTag = [pscustomobject]@{ Ok = $true; Heads = @([pscustomobject]@{ Name = 'main'; Sha = $head }); Tags = @(); Error = '' }
    $sameNoTagDecision = Get-RemotePublishDecision -RemoteRefs $sameNoTag -Head $head -Tag $tag
    Add-SelfTestResult -Name '相同 HEAD 且无标签时只允许补推指定标签' -Condition ($sameNoTagDecision.Allowed -and (-not $sameNoTagDecision.PushMain) -and $sameNoTagDecision.PushTag)

    $sameLightweight = [pscustomobject]@{ Ok = $true; Heads = @([pscustomobject]@{ Name = 'main'; Sha = $head }); Tags = @([pscustomobject]@{ Name = $tag; ObjectSha = $head; PeeledSha = '' }); Error = '' }
    $sameLightweightDecision = Get-RemotePublishDecision -RemoteRefs $sameLightweight -Head $head -Tag $tag
    Add-SelfTestResult -Name '相同 HEAD 加同提交轻量标签时允许无推送续传' -Condition ($sameLightweightDecision.Allowed -and (-not $sameLightweightDecision.PushMain) -and (-not $sameLightweightDecision.PushTag))

    $sameAnnotated = [pscustomobject]@{ Ok = $true; Heads = @([pscustomobject]@{ Name = 'main'; Sha = $head }); Tags = @([pscustomobject]@{ Name = $tag; ObjectSha = $other; PeeledSha = $head }); Error = '' }
    $sameAnnotatedDecision = Get-RemotePublishDecision -RemoteRefs $sameAnnotated -Head $head -Tag $tag
    Add-SelfTestResult -Name '相同 HEAD 加解引用指向 HEAD 的附注标签时允许无推送续传' -Condition ($sameAnnotatedDecision.Allowed -and (-not $sameAnnotatedDecision.PushMain) -and (-not $sameAnnotatedDecision.PushTag))

    $diverged = [pscustomobject]@{ Ok = $true; Heads = @([pscustomobject]@{ Name = 'main'; Sha = $other }); Tags = @(); Error = '' }
    Add-SelfTestResult -Name '远程 main 不同提交被拒绝' -Condition (-not (Get-RemotePublishDecision -RemoteRefs $diverged -Head $head -Tag $tag).Allowed)

    $extraBranch = [pscustomobject]@{ Ok = $true; Heads = @([pscustomobject]@{ Name = 'main'; Sha = $head }, [pscustomobject]@{ Name = 'feature'; Sha = $head }); Tags = @(); Error = '' }
    Add-SelfTestResult -Name '远程存在其他分支时被拒绝' -Condition (-not (Get-RemotePublishDecision -RemoteRefs $extraBranch -Head $head -Tag $tag).Allowed)

    $extraTag = [pscustomobject]@{ Ok = $true; Heads = @([pscustomobject]@{ Name = 'main'; Sha = $head }); Tags = @([pscustomobject]@{ Name = 'v0.0.1'; ObjectSha = $head; PeeledSha = '' }); Error = '' }
    Add-SelfTestResult -Name '远程存在其他标签时被拒绝' -Condition (-not (Get-RemotePublishDecision -RemoteRefs $extraTag -Head $head -Tag $tag).Allowed)

    $tagOther = [pscustomobject]@{ Ok = $true; Heads = @([pscustomobject]@{ Name = 'main'; Sha = $head }); Tags = @([pscustomobject]@{ Name = $tag; ObjectSha = $other; PeeledSha = '' }); Error = '' }
    Add-SelfTestResult -Name '远程指定标签指向其他提交时被拒绝' -Condition (-not (Get-RemotePublishDecision -RemoteRefs $tagOther -Head $head -Tag $tag).Allowed)

    $tagOnly = [pscustomobject]@{ Ok = $true; Heads = @(); Tags = @([pscustomobject]@{ Name = $tag; ObjectSha = $head; PeeledSha = '' }); Error = '' }
    Add-SelfTestResult -Name '只有同名标签而没有 main 时被拒绝' -Condition (-not (Get-RemotePublishDecision -RemoteRefs $tagOnly -Head $head -Tag $tag).Allowed)

    $ambiguousAnnotated = [pscustomobject]@{ Ok = $true; Heads = @([pscustomobject]@{ Name = 'main'; Sha = $head }); Tags = @([pscustomobject]@{ Name = $tag; ObjectSha = $other; PeeledSha = $other }); Error = '' }
    Add-SelfTestResult -Name '附注标签对象指向其他提交时被拒绝' -Condition (-not (Get-RemotePublishDecision -RemoteRefs $ambiguousAnnotated -Head $head -Tag $tag).Allowed)

    $unreadableRefs = [pscustomobject]@{ Ok = $false; Heads = @(); Tags = @(); Error = 'test' }
    Add-SelfTestResult -Name '无法读取远程引用时被拒绝' -Condition (-not (Get-RemotePublishDecision -RemoteRefs $unreadableRefs -Head $head -Tag $tag).Allowed)

    $lsText = '1111111111111111111111111111111111111111' + [char]9 + 'refs/heads/main' + [Environment]::NewLine + '2222222222222222222222222222222222222222' + [char]9 + 'refs/tags/' + $tag + [Environment]::NewLine + '1111111111111111111111111111111111111111' + [char]9 + 'refs/tags/' + $tag + '^{}' + [Environment]::NewLine
    $parsedRefs = ConvertFrom-LsRemoteOutput -Text $lsText
    $parsedOk = ($parsedRefs.Ok -and $parsedRefs.Heads.Count -eq 1 -and $parsedRefs.Heads[0].Name -ceq 'main' -and $parsedRefs.Tags.Count -eq 1 -and $parsedRefs.Tags[0].PeeledSha -eq $head)
    Add-SelfTestResult -Name 'ls-remote 解析保留解引用标签并精确匹配引用名' -Condition $parsedOk
    Add-SelfTestResult -Name 'ls-remote 异常输出会被拒绝' -Condition (-not (ConvertFrom-LsRemoteOutput -Text 'not-a-ref-line').Ok)

    $base = Join-Path ([IO.Path]::GetTempPath()) ('dsh-model-relay-selftest-' + [Guid]::NewGuid().ToString('N'))
    $fixture = Join-Path $base '中文 路径 dsh-model-relay'
    $utf8NoBom = New-Object System.Text.UTF8Encoding -ArgumentList @($false)
    try {
        [void](New-Item -ItemType Directory -Force -Path (Join-Path $fixture '.github\workflows'))
        [void](New-Item -ItemType Directory -Force -Path (Join-Path $fixture 'tools'))
        $fixtureScript = Join-Path $fixture 'tools\publish.ps1'
        Copy-Item -LiteralPath $ScriptPath -Destination $fixtureScript -Force
        $nl = [Environment]::NewLine
        [IO.File]::WriteAllText((Join-Path $fixture 'package.json'), '{"name":"dsh-model-relay","version":"1.0.0-beta.1","license":"MIT","private":true}', $utf8NoBom)
        [IO.File]::WriteAllText((Join-Path $fixture 'LICENSE'), ('MIT License' + $nl + $nl + 'Copyright (c) 2026 Model Relay contributors' + $nl), $utf8NoBom)
        $workflowFixture = 'name: Release' + $nl + 'on:' + $nl + '  push:' + $nl + '    tags:' + $nl + "      - 'v*'" + $nl + 'jobs: {}' + $nl
        [IO.File]::WriteAllText((Join-Path $fixture '.github\workflows\release.yml'), $workflowFixture, $utf8NoBom)
        $verifyFixture = "console.log('PASS  selftest fixture verify')" + $nl
        [IO.File]::WriteAllText((Join-Path $fixture 'verify.mjs'), $verifyFixture, $utf8NoBom)

        $gitResult = Invoke-Process -FilePath $GitExe -Arguments @('-C', $fixture, 'init')
        if ($gitResult.ExitCode -ne 0) { throw ('临时 git init 失败：' + (ConvertTo-SafeDiagnostic $gitResult.StdErr)) }
        $null = Invoke-Process -FilePath $GitExe -Arguments @('-C', $fixture, 'symbolic-ref', 'HEAD', 'refs/heads/main')
        $null = Invoke-Process -FilePath $GitExe -Arguments @('-C', $fixture, 'config', 'user.name', 'Self Test')
        $null = Invoke-Process -FilePath $GitExe -Arguments @('-C', $fixture, 'config', 'user.email', 'selftest@example.invalid')
        $null = Invoke-Process -FilePath $GitExe -Arguments @('-C', $fixture, 'config', 'commit.gpgsign', 'false')
        $null = Invoke-Process -FilePath $GitExe -Arguments @('-C', $fixture, 'config', 'tag.gpgSign', 'false')
        $null = Invoke-Process -FilePath $GitExe -Arguments @('-C', $fixture, 'add', '--all')
        $commit1 = Invoke-Process -FilePath $GitExe -Arguments @('-C', $fixture, 'commit', '-m', 'self-test fixture')
        if ($commit1.ExitCode -ne 0) { throw ('临时 git commit 1 失败：' + (ConvertTo-SafeDiagnostic $commit1.StdErr)) }
        $verifyFixture2 = "console.log('PASS  selftest fixture verify')" + $nl + '// second commit' + $nl
        [IO.File]::WriteAllText((Join-Path $fixture 'verify.mjs'), $verifyFixture2, $utf8NoBom)
        $null = Invoke-Process -FilePath $GitExe -Arguments @('-C', $fixture, 'add', '--all')
        $commit2 = Invoke-Process -FilePath $GitExe -Arguments @('-C', $fixture, 'commit', '-m', 'self-test second commit')
        if ($commit2.ExitCode -ne 0) { throw ('临时 git commit 2 失败：' + (ConvertTo-SafeDiagnostic $commit2.StdErr)) }
        $tagResult = Invoke-Process -FilePath $GitExe -Arguments @('-C', $fixture, 'tag', $script:Tag, 'HEAD')
        if ($tagResult.ExitCode -ne 0) { throw ('临时 git tag 失败：' + (ConvertTo-SafeDiagnostic $tagResult.StdErr)) }

        $snapshotBefore = Get-DirectorySnapshot -Root $fixture
        $localCheck = Test-LocalRepository -RepoRoot $fixture
        $snapshotAfter = Get-DirectorySnapshot -Root $fixture
        Add-SelfTestResult -Name '中文与空格路径下的完整临时仓库通过本地预检' -Condition $localCheck.Ok -Detail ((@($localCheck.Checks | Where-Object { -not $_.Ok } | ForEach-Object { $_.Name + '：' + $_.Detail })) -join '; ')
        Add-SelfTestResult -Name '本地预检（含 node verify.mjs 与 git status）不修改 Git 文件' -Condition ($snapshotBefore -eq $snapshotAfter)

        [IO.File]::WriteAllText((Join-Path $fixture 'dirty file.txt'), 'untracked' + $nl, $utf8NoBom)
        $dirtyBefore = Get-DirectorySnapshot -Root $fixture
        $dirtyCheck = Test-LocalRepository -RepoRoot $fixture
        $dirtyAfter = Get-DirectorySnapshot -Root $fixture
        Add-SelfTestResult -Name '未跟踪的脏文件导致预检失败' -Condition (-not $dirtyCheck.Ok)
        Add-SelfTestResult -Name '失败的本地预检同样不修改 Git 文件' -Condition ($dirtyBefore -eq $dirtyAfter)
        Remove-Item -LiteralPath (Join-Path $fixture 'dirty file.txt') -Force

        $null = Invoke-Process -FilePath $GitExe -Arguments @('-C', $fixture, 'tag', '-f', $script:Tag, 'HEAD~1')
        $wrongTagBefore = Get-DirectorySnapshot -Root $fixture
        $wrongTagCheck = Test-LocalRepository -RepoRoot $fixture
        $wrongTagAfter = Get-DirectorySnapshot -Root $fixture
        Add-SelfTestResult -Name '标签未指向 HEAD 时预检失败' -Condition (-not $wrongTagCheck.Ok)
        Add-SelfTestResult -Name '标签错误的预检不修改 Git 文件' -Condition ($wrongTagBefore -eq $wrongTagAfter)
        $null = Invoke-Process -FilePath $GitExe -Arguments @('-C', $fixture, 'tag', '-f', $script:Tag, 'HEAD')

        $null = Invoke-Process -FilePath $GitExe -Arguments @('-C', $fixture, 'checkout', '-q', '-b', 'feature')
        $branchBefore = Get-DirectorySnapshot -Root $fixture
        $branchCheck = Test-LocalRepository -RepoRoot $fixture
        $branchAfter = Get-DirectorySnapshot -Root $fixture
        Add-SelfTestResult -Name '非 main 分支预检失败' -Condition (-not $branchCheck.Ok)
        Add-SelfTestResult -Name '非 main 分支预检不修改 Git 文件' -Condition ($branchBefore -eq $branchAfter)
        $null = Invoke-Process -FilePath $GitExe -Arguments @('-C', $fixture, 'checkout', '-q', 'main')

        $hostExe = ''
        try { $hostExe = [string](Get-Process -Id $PID -ErrorAction Stop).Path } catch { }
        Add-SelfTestResult -Name '可定位当前 PowerShell 宿主以进行入口端到端检查' -Condition ($hostExe -ne '' -and (Test-Path -LiteralPath $hostExe -PathType Leaf))
        if ($hostExe -ne '' -and (Test-Path -LiteralPath $hostExe -PathType Leaf)) {
            $dryBefore = Get-DirectorySnapshot -Root $fixture
            $dryRun = Invoke-Process -FilePath $hostExe -Arguments @('-NoLogo', '-NoProfile', '-File', $fixtureScript, '-DryRun') -WorkingDirectory $base
            $dryAfter = Get-DirectorySnapshot -Root $fixture
            $dryOutput = $dryRun.StdOut + [Environment]::NewLine + $dryRun.StdErr
            Add-SelfTestResult -Name '从中文/空格路径、非仓库当前目录启动的 -DryRun 退出码为 0' -Condition ($dryRun.ExitCode -eq 0) -Detail (ConvertTo-SafeDiagnostic $dryOutput)
            Add-SelfTestResult -Name '-DryRun 输出 DryRun 模式与离线计划' -Condition ($dryOutput -match 'DryRun' -and $dryOutput -match 'dsh-model-relay')
            Add-SelfTestResult -Name '-DryRun 不修改任何 Git 文件、不改 remote' -Condition ($dryBefore -eq $dryAfter)
        }
    }
    catch {
        Add-SelfTestResult -Name '临时仓库自检执行' -Condition $false -Detail (ConvertTo-SafeDiagnostic $_.Exception.Message)
    }
    finally {
        try {
            if ($base -and (Test-Path -LiteralPath $base)) {
                $fullBase = [IO.Path]::GetFullPath($base)
                $tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
                $leaf = Split-Path -Leaf $fullBase
                if ($fullBase.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase) -and $leaf.StartsWith('dsh-model-relay-selftest-', [StringComparison]::Ordinal)) {
                    Remove-Item -LiteralPath $fullBase -Recurse -Force -ErrorAction SilentlyContinue
                }
            }
        }
        catch { }
    }

    Write-Section '自检汇总'
    Write-Host ('通过 ' + $script:SelfTestPassed + ' 项；失败 ' + $script:SelfTestFailed + ' 项。离线自检仅操作上述临时目录并在结束时清理，不调用 gh 登录/API，不访问真实 GitHub。')
    return $(if ($script:SelfTestFailed -eq 0) { 0 } else { 1 })
}

function Show-Usage {
    Write-Host 'dsh-model-relay GitHub 发布助手（Windows / PowerShell 5.1+）'
    Write-Host ''
    Write-Host '用法（脚本从自身位置定位 dsh-model-relay 仓库根；不依赖当前目录）：'
    Write-Host '  默认（无参数）     只做本地只读预检和依赖诊断；不联网、不登录、不改 Git/remote。'
    Write-Host '  -DryRun            严格离线的只读预检，并打印完整发布计划；不调用 gh 认证/API、不访问网络、不改 Git/remote。'
    Write-Host '  -InspectRemote     本地只读预检 + 经 gh 自身认证读取 GitHub 登录名与目标仓库只读状态；不创建、不推送。'
    Write-Host '  -Publish           经授权发布：确认后仅创建当前登录名的公开 dsh-model-relay，并推送干净的 main 与指定标签。'
    Write-Host '  -Yes                仅与 -Publish 联用；表示用户已在调用入口明确确认，跳过脚本内再次确认（入口不会自动传入未确认的 -Yes）。'
    Write-Host '  -SelfTest          在临时目录做离线自检（含中文/空格路径的真实 git/node 夹具、只读性快照）；不接触真实仓库或 GitHub。'
    Write-Host '  -SyntaxCheck       只做 PowerShell AST 语法检查，不访问仓库或网络。'
    Write-Host '  -Help              显示本帮助。'
    Write-Host ''
    Write-Host '发布前置（脚本不会自动执行）：'
    Write-Host '  - 已存在独立 Git 仓库；已检出 main；HEAD 已提交且 main 指向 HEAD；工作区干净（含未跟踪文件）。'
    Write-Host ('  - package.json 为 dsh-model-relay@' + $script:Version + '、MIT、private=true；LICENSE 为 MIT。')
    Write-Host ('  - 本地标签 ' + $script:Tag + ' 已存在且解引用后指向 HEAD；脚本不会创建、移动或删除标签。')
    Write-Host '  - .github/workflows/release.yml 在 v* 标签推送时触发；脚本不直接创建 Release。'
    Write-Host '  - 通过 node verify.mjs；脚本只直接调用 node verify.mjs，不执行 npm 发布。'
    Write-Host '  - 已安装 Git、Node.js 22+、官方 GitHub CLI（gh.exe）。gh 必须在 PATH 中并由你本人登录；'
    Write-Host '    若 gh 已安装但不在 PATH，脚本只报告其位置，不执行也不登录。脚本不下载或自动安装依赖。'
    Write-Host '  - 推荐先只读预检：  gh auth status -h github.com'
    Write-Host '  - 如未登录，请由你本人运行：  gh auth login -h github.com --web'
    Write-Host '    官方安装说明：https://github.com/cli/cli#installation'
    Write-Host ''
    Write-Host '安全边界：'
    Write-Host '  - 不关闭或绕过 TLS 校验；不更改全局/system Git 配置；不启用或配置 SSH/凭据助手；不读取或输出令牌、密钥文件。'
    Write-Host '  - 仅用 gh 自身认证和临时 gh auth git-credential；清理 gh 令牌环境变量；不读取 gh hosts 文件，也不使用 gh auth token。'
    Write-Host '  - 仅向当前已验证登录名的 https://github.com/<login>/dsh-model-relay(.git) 操作；origin 存在时必须精确匹配，否则拒绝。'
    Write-Host '  - 不覆盖同名现有项目：只允许新建、远程为空、或远程 main 与指定标签都已在同一提交（缺标签时只补标签）。'
    Write-Host '  - 绝不强推、删除、改名、改可见性、推送其他分支/标签或其他仓库；不因重试而向错误 origin 发送内容。'
}

function Invoke-ScriptMain {
    if ($Help) { Show-Usage; return 0 }
    $modeSwitches = @($Publish, $InspectRemote, $DryRun, $SelfTest, $SyntaxCheck)
    $modeCount = @($modeSwitches | Where-Object { $_ }).Count
    if ($modeCount -gt 1) {
        Write-Fail '请一次只指定一个模式：-DryRun、-InspectRemote、-Publish、-SelfTest、-SyntaxCheck。'
        return 2
    }
    if ($Yes -and (-not $Publish)) {
        Write-Fail '-Yes 只能与 -Publish 一起使用；单独使用不会触发发布，也不会绕过任何确认。'
        return 2
    }

    if ($SyntaxCheck) {
        $errors = @(Get-PowerShellParseErrors -Path $PSCommandPath)
        if ($errors.Count -eq 0) {
            Write-Pass ('PowerShell AST 语法检查通过：' + $PSCommandPath)
            return 0
        }
        foreach ($parseError in $errors) {
            Write-Fail ($parseError.Extent.StartLineNumber.ToString() + ':' + $parseError.Extent.StartColumnNumber.ToString() + ' ' + $parseError.Message)
        }
        return 1
    }

    if ($SelfTest) {
        $tools = Resolve-ToolPaths
        $script:GitExe = $tools.GitExe
        $script:NodeExe = $tools.NodeExe
        if (-not $tools.GitOk -or -not $tools.NodeOk) {
            Write-Fail '自检需要本机可用的 Git 和 Node.js 22+（不会自动安装）。'
            Show-ToolStatus -Tools $tools
            return 3
        }
        return (Invoke-SelfTest -ScriptPath $PSCommandPath -GitExe $tools.GitExe -NodeExe $tools.NodeExe)
    }

    $mode = 'Check'
    if ($DryRun) { $mode = 'DryRun' }
    elseif ($InspectRemote) { $mode = 'InspectRemote' }
    elseif ($Publish) { $mode = 'Publish' }
    $remoteMode = ($mode -eq 'InspectRemote' -or $mode -eq 'Publish')
    $repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))

    Write-Host 'dsh-model-relay GitHub 发布助手'
    Write-Host ('模式：' + $mode + '；版本 ' + $script:Version + '；许可证 MIT；目标标签 ' + $script:Tag)
    Write-Host ('脚本位置：' + $PSCommandPath)
    Write-Host ('由脚本位置定位仓库根：' + $repoRoot)
    if ($mode -eq 'DryRun') { Write-Host 'DryRun 为严格离线模式：不调用 gh 认证/API、不访问网络、不修改 Git/remote。' }
    if ($mode -eq 'Check') { Write-Host '默认仅检查：本地只读预检；不访问网络、不登录、不创建或推送。' }
    if ($mode -eq 'InspectRemote') { Write-Host '仅只读预检：会联网通过 gh 自身认证查询，但不会创建、推送或修改任何内容。' }
    if ($mode -eq 'Publish') { Write-Host '发布模式：显式 -Publish 且经你确认后，才会创建公开仓库并推送指定 main 与标签。' }

    $tools = Resolve-ToolPaths -IncludeGh
    $script:GitExe = $tools.GitExe
    $script:NodeExe = $tools.NodeExe
    Write-Section '工具与依赖'
    Show-ToolStatus -Tools $tools -RequireGh:$remoteMode
    if (-not $tools.GitOk -or -not $tools.NodeOk) {
        Write-Fail '缺少本地预检所需工具；未做任何修改。'
        return 3
    }
    if ($remoteMode -and (-not ($tools.Gh.Kind -eq 'Path' -and $tools.Gh.Error -eq ''))) {
        Write-Fail '远程预检或发布需要 PATH 中可用的已登录 GitHub CLI；未做任何修改。'
        return 3
    }

    Write-Section '本地只读预检'
    $local = Test-LocalRepository -RepoRoot $repoRoot
    Show-LocalChecks -Local $local
    if (-not $local.Ok) {
        Write-Fail '本地预检未通过；没有创建仓库、推送或修改任何 Git/remote。请先修复上述失败项。'
        return 3
    }
    Write-Pass '本地只读预检通过；本次检查未提交、暂存、打标签或修改任何 Git 文件/remote。'

    if (-not $remoteMode) {
        if ($mode -eq 'DryRun') {
            Write-Section 'DryRun 发布计划（仅展示，未执行任何步骤）'
            Write-Host '1. 通过现有 gh 自身认证确认 github.com 当前登录名；清理 gh 令牌环境变量，不读取任何 gh 配置文件或令牌文件。'
            Write-Host ('2. 仅对该登录名的 https://github.com/<login>/' + $script:RepoName + ' 操作；核对本地 origin 的 fetch/push 地址与 URL 重写规则，任何不匹配都拒绝。')
            Write-Host '3. 远程不存在：创建 PUBLIC 仓库（gh api POST user/repos，不调用 gh repo create，不初始化 README）；已存在：只允许公开、空仓库，或 main 与标签均对应同一 HEAD，拒绝其他内容。'
            Write-Host ('4. 如需要，使用临时 gh 凭据助手向规范 HTTPS 地址显式推送 refs/heads/main 与 refs/tags/' + $script:Tag + '；不推送其他 refs，不使用强推。')
            Write-Host '5. 推送后只读核对远程 main 与标签；仅在成功后，如本地无 origin，则添加规范 origin；不改已有 remote。'
            Write-Host '6. 标签推送由 .github/workflows/release.yml 触发 GitHub Release 打包；不执行 npm 发布。'
            Write-Host '[DryRun] 完成：没有联网调用 gh、没有创建仓库、没有推送，也没有修改任何 Git/remote 或登录状态。'
        }
        else {
            Write-Section '下一步（尚未执行）'
            Write-Host '如需先确认 GitHub 登录名、目标地址和远程状态（只读），请运行：'
            Write-Host ('    & "' + $PSCommandPath + '" -InspectRemote')
            Write-Host '准备发布时，请使用根目录的 发布到GitHub.cmd（会先只读预检、显示登录名与目标、提示公开风险并确认），或：'
            Write-Host ('    & "' + $PSCommandPath + '" -Publish')
            Write-Host '本地预检通过不等于已完成 GitHub 登录或远程安全检查；默认模式不会联网验证。'
        }
        return 0
    }

    if ($mode -eq 'InspectRemote') {
        Write-Section 'GitHub 认证与远程只读预检'
        $auth = Resolve-GitHubLoginForPublish -GhExe $tools.Gh.Path -AllowInteractiveRetry:$false -Yes:$true
        if ($auth.Kind -ne 'Ok') {
            if ($auth.Kind -eq 'AuthRequired') {
                Write-Fail '尚未登录 GitHub，无法显示登录名或核对远程；未创建、未推送、未修改任何内容。'
                return 4
            }
            return 1
        }
        $script:TargetGitUrl = 'https://github.com/' + $auth.Login + '/' + $script:RepoName + '.git'
        Write-Pass ('已验证 github.com 登录名：' + $auth.Login)
        $inspection = Get-RemoteInspection -RepoRoot $repoRoot -Login $auth.Login -GhExe $tools.Gh.Path
        Show-RemoteInspection -Login $auth.Login -Inspection $inspection
        if (-not $inspection.Allowed) {
            Write-Fail '远程只读预检未通过；未创建、未推送、未修改任何内容。'
            return 1
        }
        Write-Pass '远程只读预检通过；未创建、未推送、未修改本地 Git 或远程。'
        return 0
    }

    return (Invoke-PublishMode -Tools $tools -RepoRoot $repoRoot -Local $local)
}

$exitCode = 1
try {
    $exitCode = Invoke-ScriptMain
}
catch {
    Write-Fail (ConvertTo-SafeDiagnostic $_.Exception.Message)
    Write-Host '        脚本已停止；未进行强推、删除、改名或全局配置更改。'
    $exitCode = 1
}
exit $exitCode
