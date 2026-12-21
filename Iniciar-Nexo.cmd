@echo off
setlocal
cd /d "%~dp0"
title Nexo - Portal de redes
where node.exe >nul 2>&1
if errorlevel 1 goto node
node -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit(a>24 || (a===24 && b>=14) ? 0 : 1)"
if errorlevel 1 goto node
if not defined PORT set "PORT=4317"
echo.
echo    NEXO    Consultoria de redes
echo.
echo    1   Iniciar portal
echo    2   Encerrar portal
echo    3   Sair
echo.
choice /C 123 /N /M "Escolha uma opcao: "
if errorlevel 3 exit /b
if errorlevel 2 goto encerrar
if not exist "node_modules\vite\bin\vite.js" (
  call npm.cmd ci --no-audit --no-fund
  if errorlevel 1 goto falha
)
if not defined NEXO_ORIGIN echo Abra http://127.0.0.1:%PORT% quando o Nexo terminar de iniciar.
call npm.cmd start
if errorlevel 1 goto falha
exit /b
:encerrar
node scripts\stop.ts
pause
exit /b
:node
echo Instale o Node.js 24.14 ou mais novo para executar o Nexo.
pause
exit /b 1
:falha
echo Confira as mensagens acima. Se a porta estiver ocupada, verifique se o Nexo ja esta aberto.
pause
exit /b 1
