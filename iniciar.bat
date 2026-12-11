@echo off
if "%~1"=="--wait-open" goto WAIT_AND_OPEN
chcp 65001 >nul
title Analisador de Relatorios Escolares e Censo
cd /d "%~dp0"

echo ===================================================
echo   INICIALIZANDO SISTEMA CENSO ESCOLAR
echo ===================================================
echo.

REM 1. Verifica se o Node.js esta instalado
where node >nul 2>nul
if errorlevel 1 goto ERRO_NODE

REM 2. Verifica se as dependencias essenciais estao instaladas corretamente
if not exist "node_modules\.bin\vite.cmd" goto INSTALAR_TUDO
if not exist "node_modules\react-is\" goto INSTALAR_TUDO
if not exist "node_modules\recharts\" goto INSTALAR_TUDO
if not exist "node_modules\xlsx\" goto INSTALAR_TUDO

goto PREPARAR_BUILD

:INSTALAR_TUDO
echo [1/3] Instalando dependencias do projeto (primeira vez)...
echo Aguarde, isso pode levar de 30 segundos a 2 minutos...
echo.
call npm.cmd install --no-audit --no-fund --legacy-peer-deps
if errorlevel 1 goto ERRO_NPM
echo.

:PREPARAR_BUILD
echo [1/3] Dependencias prontas.
node -e "require('http').get('http://127.0.0.1:3000',r=>process.exit(r.statusCode<400?0:1)).on('error',()=>process.exit(1))" >nul 2>nul
if %errorlevel%==0 goto SERVIDOR_JA_ATIVO

echo [2/3] Preparando versao otimizada do sistema para uso local...
echo Aguarde alguns segundos...
echo.
set LOCAL_DESKTOP=true
call npm.cmd run build
if errorlevel 1 goto ERRO_BUILD

echo.
echo [3/3] Iniciando o servidor local do Censo Escolar na porta 3000...
echo O navegador abrira automaticamente assim que o sistema estiver pronto.
echo ATENCAO: Mantenha esta janela aberta enquanto estiver usando o programa.
echo.

start /b "" cmd /c call "%~f0" --wait-open
call npm.cmd run preview -- --port=3000 --host=0.0.0.0 --strictPort

echo.
echo O servidor foi encerrado.
pause
exit /b 0

:WAIT_AND_OPEN
for /L %%i in (1,1,60) do (
    timeout /t 1 /nobreak >nul
    node -e "require('http').get('http://127.0.0.1:3000',r=>process.exit(r.statusCode<400?0:1)).on('error',()=>process.exit(1))" >nul 2>nul
    if not errorlevel 1 (
        start "" "http://localhost:3000"
        exit /b 0
    )
)
exit /b 0

:SERVIDOR_JA_ATIVO
echo [AVISO] Ja existe um servidor rodando na porta 3000!
echo.
echo Se voce acabou de baixar uma nova versao dos arquivos,
echo FECHE TODAS as janelas pretas abertas no Windows e execute este iniciar.bat novamente.
echo.
echo Abrindo http://localhost:3000 no navegador...
start "" "http://localhost:3000"
pause
exit /b 0

:ERRO_NODE
echo.
echo [ERRO] O Node.js NAO foi encontrado no seu computador!
echo.
echo Para rodar o sistema, instale o Node.js gratuitamente:
echo 1. Acesse: https://nodejs.org
echo 2. Baixe e instale a versao LTS.
echo 3. Depois de instalar, de dois cliques novamente neste arquivo iniciar.bat.
echo.
pause
exit /b 1

:ERRO_NPM
echo.
echo [ERRO] Ocorreu uma falha ao instalar os pacotes do sistema.
echo Verifique sua conexao com a internet e tente novamente.
echo.
pause
exit /b 1

:ERRO_BUILD
echo.
echo [ERRO] Nao foi possivel compilar o sistema localmente.
echo Se o erro mencionar pasta faltando, apague a pasta "node_modules" e rode iniciar.bat novamente.
echo.
pause
exit /b 1
