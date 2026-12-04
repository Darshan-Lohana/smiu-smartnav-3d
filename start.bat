@echo off
cd /d "%~dp0"
echo Open http://localhost:8765 in a WebGL-capable browser.
where py >nul 2>nul
if errorlevel 1 goto python
py -3 -m http.server 8765 --directory dist
goto end
:python
python -m http.server 8765 --directory dist
:end
pause
