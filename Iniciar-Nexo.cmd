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
echo    NEXO    Monitoramento, contratos e suporte
echo.
echo    1   Iniciar portal
echo    2   Encerrar portal
echo    3   Sair
echo.
choice /C 123 /N /M "Escolha uma opcao: "
if errorlevel 3 exit /b
if errorlevel 2 goto encerrar
node -e "const p=require('./package.json');try{for(const [name,version] of Object.entries({...p.dependencies,...p.devDependencies})){if(require('./node_modules/'+name+'/package.json').version!==version)process.exit(1)}}catch{process.exit(1)}"
if errorlevel 1 (
  echo Instalando as dependencias da versao atual...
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
