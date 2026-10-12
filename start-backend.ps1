Start-Transcript -Path 'D:\Desktop\smyy\smyy\logs\backend-start.log' -Force
$env:PATH = [Environment]::GetEnvironmentVariable('PATH','Machine') + ';' + [Environment]::GetEnvironmentVariable('PATH','User')
$env:SPRING_FLYWAY_VALIDATE_ON_MIGRATE = 'false'
$env:SPRING_FLYWAY_BASELINE_ON_MIGRATE = 'true'
Get-Content 'D:\Desktop\smyy\smyy\.env' | ForEach-Object {
    if ($_ -match '^\s*([^#=]+)=(.*)$' -and $_ -notmatch '^\s*#') {
        [Environment]::SetEnvironmentVariable($matches[1].Trim(), $matches[2].Trim(), 'Process')
    }
}
Write-Host "DASHSCOPE_API_KEY=$env:DASHSCOPE_API_KEY"
Set-Location 'D:\Desktop\agent-platform-java\backend'
& 'D:\Desktop\apache-maven-3.9.16\apache-maven-3.9.16\bin\mvn.cmd' spring-boot:run '-Dcheckstyle.skip=true'
Stop-Transcript
