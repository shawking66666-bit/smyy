@echo off
chcp 65001 >nul
setlocal
cd /d %~dp0
set "DATA_DIR=%~1"
if "%DATA_DIR%"=="" set "DATA_DIR=..\attachments"

python 01_数据核对与问题一_重复概率.py --data-dir "%DATA_DIR%" --write-results --out-dir output
if errorlevel 1 goto :err
python 02_问题二_Top10召回.py --data-dir "%DATA_DIR%" --model output\model.pkl --write-results --out-dir output
if errorlevel 1 goto :err

echo.
echo [OK] 全部完成，产物在 code\output\（predictions.csv / model.pkl / top10_result.csv）
goto :eof

:err
echo [FAIL] 运行失败：请检查 --data-dir 是否指向赛题附件目录（含附件 1 / 附件 2 两个 CSV）
exit /b 1
