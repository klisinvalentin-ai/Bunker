#!/bin/bash
# БУНКЕР — запуск сервера на macOS (двойной клик в Finder)
cd "$(dirname "$0")"

clear
echo ""
echo "  ==============================================="
echo "    БУНКЕР — Multiplayer Game Server"
echo "  ==============================================="
echo ""

if ! command -v node &> /dev/null; then
    echo "  [!] Node.js не найден на этом компьютере."
    echo ""
    echo "  Установите Node.js с сайта: https://nodejs.org"
    echo "  Затем запустите этот файл снова."
    echo ""
    read -p "  Нажмите Enter для выхода..."
    exit 1
fi

echo "  Запускаю сервер..."
echo ""
node server/index.js

echo ""
read -p "  Сервер остановлен. Нажмите Enter для закрытия..."
