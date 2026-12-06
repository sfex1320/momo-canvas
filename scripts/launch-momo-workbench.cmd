@echo off
cd /d "%~dp0.."
node scripts\dev-momo-workbench-windows.mjs %*
if errorlevel 1 pause
