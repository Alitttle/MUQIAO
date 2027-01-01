@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "REEL_PY=python"
if exist "..\.venv\Scripts\python.exe" set "REEL_PY=..\.venv\Scripts\python.exe"
if exist ".venv\Scripts\python.exe" set "REEL_PY=.venv\Scripts\python.exe"
if exist ".tools\python312\python.exe" set "REEL_PY=.tools\python312\python.exe"
set "PYTHONUTF8=1"
echo 幕桥 · 数字人口型同步
echo 已安装时将执行自检。首次安装需要联网，建议预留 24 GB 可用空间。
echo 请等待当前合成任务结束后再运行安装或修复。
"%REEL_PY%" -u scripts\install_lipsync.py %*
if errorlevel 1 (
  echo 安装或自检未完成。请查看上方提示。更换网络后可重新运行，已校验的下载会保留。
  echo 如果模型已损坏，可在终端运行本脚本并添加 --repair 参数。
  pause
  exit /b 1
)
echo 口型同步已就绪。请刷新工作台。
pause
exit /b 0
