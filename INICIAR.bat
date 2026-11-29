@echo off
title Easy Game Developer
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  No se ha encontrado Node.js.
  echo  Descargalo e instalalo desde https://nodejs.org  ^(version LTS^)
  echo  y despues vuelve a abrir este archivo.
  echo.
  start https://nodejs.org
  pause
  exit /b
)

if not exist "node_modules\electron" (
  echo.
  echo  Instalando Easy Game Developer por primera vez...
  echo  ^(tarda unos minutos, solo la primera vez^)
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo  Ha fallado la instalacion. Revisa tu conexion a internet y vuelve a intentarlo.
    pause
    exit /b
  )
)

echo  Abriendo Easy Game Developer...
call npm start
