@echo off
setlocal
set "DISABLE_TELEMETRY=1"
node "%~dp0modern-web.mjs" %*
exit /b %errorlevel%
