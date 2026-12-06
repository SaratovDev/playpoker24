#!/usr/bin/env bash
#
# Первичная подготовка чистого сервера Ubuntu 22.04 / 24.04.
#
# Что делает: системные пакеты, Node 22, pnpm, пользователь club,
# каталог /srv/poker, Caddy (HTTPS), файрвол.
# Что НЕ делает: не клонирует репозиторий и не пишет .env — это вручную,
# чтобы вы сами вписали домен и секрет (см. docs/DEPLOY.md).
#
# Запуск: sudo bash deploy/install.sh
#
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Запустите от root: sudo bash deploy/install.sh"
  exit 1
fi

APP_DIR="${APP_DIR:-/srv/poker}"
APP_USER="${APP_USER:-club}"
NODE_MAJOR="${NODE_MAJOR:-22}"

echo "==> 1/7 системные пакеты"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg git ufw debian-keyring debian-archive-keyring apt-transport-https

echo "==> 2/7 Node.js ${NODE_MAJOR}"
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" -o /tmp/nodesource_setup.sh
  bash /tmp/nodesource_setup.sh
  apt-get install -y -qq nodejs
else
  echo "    Node уже установлен: $(node --version)"
fi

echo "==> 3/7 pnpm"
# Версия pnpm зафиксирована в package.json ("packageManager"): corepack сам
# возьмёт нужную, когда вы впервые запустите pnpm внутри проекта.
corepack enable
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
if ! corepack prepare pnpm@12 --activate; then
  echo "    corepack не справился — ставим pnpm через npm"
  npm install -g pnpm
fi
echo "    pnpm: $(pnpm --version)"

echo "==> 4/7 пользователь ${APP_USER}"
if ! id -u "${APP_USER}" >/dev/null 2>&1; then
  useradd --create-home --shell /bin/bash "${APP_USER}"
  echo "    создан"
else
  echo "    уже существует"
fi

echo "==> 5/7 каталог приложения ${APP_DIR}"
mkdir -p "${APP_DIR}"
chown -R "${APP_USER}:${APP_USER}" "${APP_DIR}"

echo "==> 6/7 Caddy (HTTPS без ручных сертификатов)"
if ! command -v caddy >/dev/null 2>&1; then
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key \
    | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt \
    -o /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq
  apt-get install -y -qq caddy
else
  echo "    Caddy уже установлен: $(caddy version | head -1)"
fi
mkdir -p /var/log/caddy
chown -R caddy:caddy /var/log/caddy

echo "==> 7/7 файрвол"
ufw allow 22/tcp >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
ufw status | sed 's/^/    /'

cat <<EOF

Готово. Сервер и пользователи настроены, приложение ещё не развёрнуто.

Дальше по шагам (см. docs/DEPLOY.md, раздел 4 и далее):

  1. Клонировать код в ${APP_DIR}:
       sudo -u ${APP_USER} git clone <адрес-репозитория> ${APP_DIR}

  2. Создать окружение:
       sudo -u ${APP_USER} cp ${APP_DIR}/deploy/env.production.example ${APP_DIR}/.env
       sudo -u ${APP_USER} nano ${APP_DIR}/.env      # домен и COOKIE_SECRET
       sudo chmod 600 ${APP_DIR}/.env

  3. Установить зависимости и собрать клиент:
       cd ${APP_DIR}
       sudo -u ${APP_USER} pnpm install --frozen-lockfile
       sudo -u ${APP_USER} pnpm --filter @club/web build

  4. Прогнать миграции и создать админа (из ${APP_DIR}):
       sudo -u ${APP_USER} pnpm --filter @club/server db:migrate
       sudo -u ${APP_USER} pnpm --filter @club/server create-admin

  5. Включить сервис и Caddy:
       sudo cp ${APP_DIR}/deploy/club.service /etc/systemd/system/club.service
       sudo systemctl daemon-reload && sudo systemctl enable --now club
       sudo cp ${APP_DIR}/deploy/Caddyfile /etc/caddy/Caddyfile   # вписать домен
       sudo systemctl reload caddy

EOF
