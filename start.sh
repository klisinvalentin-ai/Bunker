#!/bin/bash
# БУНКЕР — запуск сервера на Linux
cd "$(dirname "$0")"

echo ""
echo "  ==============================================="
echo "    БУНКЕР — Multiplayer Game Server"
echo "  ==============================================="
echo ""

if ! command -v node &> /dev/null; then
    echo "  [!] Node.js не найден на этом компьютере."
    echo ""
    echo "  Установите Node.js: sudo apt install nodejs   (Debian/Ubuntu)"
    echo "  или скачайте с https://nodejs.org"
    echo ""
    read -p "  Нажмите Enter для выхода..."
    exit 1
fi

echo "  Запускаю сервер..."
echo ""
node server/index.js

echo ""
read -p "  Сервер остановлен. Нажмите Enter для закрытия..."
