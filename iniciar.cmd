@echo off
cd /d "%~dp0"
start "Equilibrio Frecuencial - servidor" /min cmd /c "node server.mjs"
timeout /t 2 /nobreak >nul
start "" http://localhost:8787
