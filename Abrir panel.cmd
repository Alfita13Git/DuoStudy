@echo off
where.exe node.exe >nul 2>&1
if errorlevel 1 (
    echo No se encontro Node.js en PATH.
    pause
    exit /b 1
)
node.exe "%~dp0scripts\panel\launch.mjs"
if errorlevel 1 (
    pause
    exit /b 1
)
