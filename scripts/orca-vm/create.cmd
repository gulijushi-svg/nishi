@echo off
setlocal
node "%~dp0create.mjs" %*
exit /b %ERRORLEVEL%
