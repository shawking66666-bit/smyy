param(
    [string]$SampleDir = '.artifacts/verify/word-export/samples',
    [string[]]$Names = @('feature-fixture', 'sem-source-preserved')
)
$sampleRoot = (Resolve-Path -LiteralPath $SampleDir).Path
$word = $null
try {
    $word = New-Object -ComObject Word.Application
    $word.Visible = $false
    $word.DisplayAlerts = 0
    $results = @()
    foreach ($name in $Names) {
        $doc = $word.Documents.Open((Join-Path $sampleRoot ($name + '.docx')), $false, $true)
        try {
            $doc.Repaginate()
            $pdf = Join-Path $sampleRoot ($name + '.pdf')
            $doc.ExportAsFixedFormat($pdf, 17)
            $anchors = @{}
            foreach ($text in @('摘要', '关键词', '关键词：', '问题重述', '一、问题重述', '附录 A 支撑材料与数据源清单')) {
                $range = $doc.Content.Duplicate
                if ($range.Find.Execute($text)) { $anchors[$text] = $range.Information(3) }
            }
            $keywordEndPage = $null
            $keywordRange = $doc.Content.Duplicate
            if ($keywordRange.Find.Execute('关键词')) {
                $keywordEnd = $keywordRange.Paragraphs.Item(1).Range.End - 1
                $keywordEndPage = $doc.Range($keywordEnd, $keywordEnd).Information(3)
            }
            $results += [PSCustomObject]@{
                file = $name; pages = $doc.ComputeStatistics(2)
                equations = $doc.OMaths.Count; inlineShapes = $doc.InlineShapes.Count
                tables = $doc.Tables.Count; anchors = $anchors; keywordEndPage = $keywordEndPage; pdf = $pdf
            }
        } finally { $doc.Close(0) }
    }
    $results | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 (Join-Path $sampleRoot 'word-render.json')
    $results | Format-Table -AutoSize
} finally {
    if ($null -ne $word) { $word.Quit() }
}
