param([Parameter(Mandatory = $true)][string]$SourceDirectory)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$destination = Join-Path $projectRoot 'public\samples\2026-national-c'
New-Item -ItemType Directory -Path $destination -Force | Out-Null
$relativeFiles = @('C题.pdf', '附件1.xlsx', '附件2.xlsx', '附件3.xlsx', '附件4.xlsx', '附件\附件5\result1.xlsx', '附件\附件5\result2.xlsx', '附件\附件5\result3.xlsx', '附件\附件5\result4-2.xlsx', '附件\附件5\result4-3.xlsx')
$files = foreach ($relative in $relativeFiles) {
    $sourceFile = Get-Item -LiteralPath (Join-Path $SourceDirectory $relative)
    Copy-Item -LiteralPath $sourceFile.FullName -Destination (Join-Path $destination $sourceFile.Name) -Force
    @{ name = $sourceFile.Name; path = $sourceFile.Name; kind = $(if ($sourceFile.Extension -eq '.pdf') { 'problem' } else { 'data' }) }
}
& pdftotext -layout (Join-Path $SourceDirectory 'C题.pdf') (Join-Path $destination 'problem.txt')
if ($LASTEXITCODE -ne 0) { throw '题目正文提取失败' }
$textPath = Join-Path $destination 'problem.txt'
$rawText = [IO.File]::ReadAllText($textPath)
$pages = foreach ($page in ($rawText -split '\f')) {
    $lines = @($page.Trim() -split '\r?\n')
    # 只移除页尾独立页码，保留正文和表格中的数字。
    if ($lines.Count -gt 1 -and $lines[-1].Trim() -match '^\d+$') { $lines = $lines[0..($lines.Count - 2)] }
    (($lines | ForEach-Object { $_.TrimEnd() }) -join "`n").Trim()
}
$cleanText = [regex]::Replace((($pages | Where-Object { $_ }) -join "`n`n"), '\n{3,}', "`n`n")
[IO.File]::WriteAllText($textPath, $cleanText, [Text.UTF8Encoding]::new($false))
@{ title = '2026 国赛 C 题 · 微网与外部电网电力调控策略'; text = 'problem.txt'; files = @($files) } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $destination 'manifest.json') -Encoding utf8
Write-Output "Prepared C problem and $($files.Count) files in public/samples/2026-national-c"
