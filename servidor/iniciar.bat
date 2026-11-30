@echo off
REM ===============================================================
REM  Plataforma de Passeios - liga o servidor e o ngrok
REM  Coloque este arquivo na pasta C:\passeios\servidor
REM  e de dois cliques nele.
REM ===============================================================

REM Endereco fixo do ngrok
set NGROK_DOMINIO=dill-unsoiled-onboard.ngrok-free.dev

title Plataforma de Passeios
cd /d "%~dp0"

if not exist "config.env" (
  echo.
  echo  ERRO: nao achei o arquivo config.env nesta pasta.
  echo  Ele precisa ficar em: %~dp0
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Instalando os componentes pela primeira vez. Aguarde...
  call npm install
)

echo Ligando o servidor...
start "Servidor de passeios (NAO FECHE)" cmd /k "cd /d "%~dp0" && npm start"

timeout /t 4 /nobreak >nul

echo Ligando o ngrok...
start "ngrok (NAO FECHE)" cmd /k "ngrok http --url=%NGROK_DOMINIO% 444"

echo.
echo  ==========================================================
echo   Pronto! Duas janelas foram abertas:
echo     - Servidor de passeios
echo     - ngrok
echo   Deixe as duas abertas. Para desligar, feche as duas.
echo.
echo   Site: https://plataforma-passeios.vercel.app
echo  ==========================================================
echo.
timeout /t 10
