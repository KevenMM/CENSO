#!/bin/bash

echo "==================================================="
echo "  INICIALIZANDO SISTEMA CENSO ESCOLAR"
echo "==================================================="
echo ""

if ! command -v node &> /dev/null
then
    echo "[ERRO] Node.js não foi encontrado!"
    echo "Baixe e instale o Node.js em https://nodejs.org"
    exit 1
fi

if [ ! -f "node_modules/.bin/vite" ]; then
    echo "[1/3] Instalando dependências (primeira execução)..."
    npm install --no-audit --no-fund --legacy-peer-deps || exit 1
else
    echo "[1/3] Dependências já instaladas."
fi

echo "[2/3] Preparando versão otimizada do sistema para uso local..."
LOCAL_DESKTOP=true npm run build || exit 1

echo "[3/3] Iniciando o servidor local em http://localhost:3000..."

(
  for i in $(seq 1 30); do
    sleep 1
    if node -e "require('http').get('http://127.0.0.1:3000',r=>process.exit(r.statusCode<400?0:1)).on('error',()=>process.exit(1))" 2>/dev/null; then
      if command -v xdg-open &> /dev/null; then
        xdg-open http://localhost:3000
      elif command -v open &> /dev/null; then
        open http://localhost:3000
      fi
      break
    fi
  done
) &

npm run preview -- --port=3000 --host=0.0.0.0 --strictPort
