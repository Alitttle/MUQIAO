@echo off
setlocal
chcp 65001 >nul
set "PYTHONUTF8=1"
title MUQIAO

set "MUQIAO_LAUNCHER=%~dp0reelbridge\启动工作台.cmd"
if not exist "%MUQIAO_LAUNCHER%" (
  echo 找不到幕桥的启动程序。请把此文件放在包含 reelbridge 文件夹的目录。
  pause
  exit /b 1
)

call "%MUQIAO_LAUNCHER%" %*
exit /b %errorlevel%
