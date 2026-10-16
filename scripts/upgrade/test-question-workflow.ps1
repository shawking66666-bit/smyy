# Isolated source + mock-JDBC verification only. Does not build/start the backend or migrate a database.
param([string]$BackendPath = (Join-Path $PSScriptRoot '../../agent-platform-java/backend'))
$ErrorActionPreference = 'Stop'
$backend = [IO.Path]::GetFullPath($BackendPath)
Push-Location -LiteralPath $backend
try {
    $out = Join-Path $backend 'target/phase1-isolated'
    New-Item -ItemType Directory -Path $out -Force | Out-Null
    & mvn -o dependency:build-classpath "-Dmdep.outputFile=$out/classpath.txt"
    if ($LASTEXITCODE -ne 0) { throw 'Maven dependency classpath failed' }
    $cp = (Get-Content -LiteralPath "$out/classpath.txt" -Raw).Trim()
    $commons = ($cp -split ';' | Where-Object { $_ -match 'junit-platform-commons-[\d.]+\.jar$' } | Select-Object -First 1)
    if (-not $commons) { throw 'JUnit platform dependency not found' }
    $platform = Split-Path (Split-Path (Split-Path $commons))
    $launcher = Get-ChildItem -LiteralPath (Join-Path $platform 'junit-platform-launcher') -Recurse -Filter '*.jar' |
        Sort-Object FullName | Select-Object -Last 1
    if (-not $launcher) { throw 'Local JUnit launcher missing; no dependency is downloaded automatically' }
    $testcp = "$out;$cp;$($launcher.FullName)"
    $runner = @"
import org.junit.platform.launcher.core.LauncherFactory;
import org.junit.platform.launcher.core.LauncherDiscoveryRequestBuilder;
import org.junit.platform.launcher.listeners.SummaryGeneratingListener;
import static org.junit.platform.engine.discovery.DiscoverySelectors.selectClass;
public class Phase1TestRunner {
    public static void main(String[] args) {
        var listener = new SummaryGeneratingListener();
        var launcher = LauncherFactory.create();
        launcher.registerTestExecutionListeners(listener);
        launcher.execute(LauncherDiscoveryRequestBuilder.request().selectors(selectClass(
            "com.tipdm.agentplatform.service.SmyyQuestionWorkflowServiceTest")).build());
        var summary = listener.getSummary();
        summary.printTo(new java.io.PrintWriter(System.out));
        summary.printFailuresTo(new java.io.PrintWriter(System.out));
        if (summary.getTestsFoundCount() == 0 || summary.getTestsFailedCount() > 0
                || summary.getContainersFailedCount() > 0 || summary.getTestsAbortedCount() > 0
                || summary.getTestsSucceededCount() != summary.getTestsFoundCount()) System.exit(1);
    }
}
"@
    Set-Content -LiteralPath "$out/Phase1TestRunner.java" -Value $runner -Encoding UTF8
    $sources = @(
        'src/main/java/com/tipdm/agentplatform/service/SmyyQuestionPolicy.java',
        'src/main/java/com/tipdm/agentplatform/service/SmyyQuestionWorkflowService.java',
        'src/test/java/com/tipdm/agentplatform/service/SmyyQuestionWorkflowServiceTest.java',
        "$out/Phase1TestRunner.java"
    )
    & javac -encoding UTF-8 -cp $testcp -sourcepath src/main/java -d $out @sources
    if ($LASTEXITCODE -ne 0) { throw 'Isolated Java compilation failed' }
    & java -cp $testcp Phase1TestRunner
    if ($LASTEXITCODE -ne 0) { throw 'Isolated JUnit tests failed' }
} finally {
    Pop-Location
}
