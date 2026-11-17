@echo off
rem Run all three p12 scripts in order: 01 -> 02 -> 03.
rem Usage: double-click (defaults to ..\attachments), or: run_all.bat <data-dir>
setlocal
cd /d "%~dp0"
if "%~1"=="" (set "DATA=..\attachments") else (set "DATA=%~1")
if not exist "%DATA%" (
  echo [X] attachment dir not found: %DATA%
  echo     Put attachment2/3 txt there, or run: run_all.bat ^<data-dir^>
  pause
  exit /b 1
)
echo Data dir: %DATA%
echo.
echo [1/3] 01 data check + problem1 ...
for %%f in ("01_*.py") do python "%%f" --data-dir "%DATA%" --write-results --out-dir output || goto :fail
echo.
echo [2/3] 02 greedy new colors ...
for %%f in ("02_*.py") do python "%%f" --data-dir "%DATA%" --write-results --out-dir output || goto :fail
echo.
echo [3/3] 03 marginal gain decision ...
for %%f in ("03_*.py") do python "%%f" --rounds "output\problem2_rounds.csv" --write-results --out-dir output || goto :fail
echo.
echo ALL DONE - results in code\output\
if not defined NO_PAUSE pause
exit /b 0
:fail
echo.
echo FAILED - see message above
if not defined NO_PAUSE pause
exit /b 1
