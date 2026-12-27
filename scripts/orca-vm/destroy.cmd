@echo off
setlocal
node "%~dp0destroy.mjs" %*
exit /b %ERRORLEVEL%
