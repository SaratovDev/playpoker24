#!/usr/bin/env bash
#
# Обновление клуба на сервере: код, зависимости, миграции, фронтенд, рестарт.
#
# Порядок специально такой: сначала копия базы (пока сервер остановлен),
# потом миграции, потом сборка клиента, и только затем запуск.
# Если что-то упадёт — сервис останется остановленным, и вы увидите ошибку,
# а не «полуобновлённый» клуб.
#
# Запуск: sudo bash deploy/deploy.sh
#         sudo bash deploy/deploy.sh --no-backup   (без копии, для мелочей)
#
set -euo pipefail

APP_DIR="${APP_DIR:-/srv/poker}"
APP_USER="${APP_USER:-club}"
SERVICE="${SERVICE:-club}"
BRANCH="${BRANCH:-main}"
BACKUP=1

for arg in "$@"; do
  case "$arg" in
    --no-backup) BACKUP=0 ;;
    *) echo "Неизвестный аргумент: $arg"; exit 1 ;;
  esac
done

if [[ "${EUID}" -ne 0 ]]; then
  echo "Запустите от root: sudo bash deploy/deploy.sh"
  exit 1
fi

cd "${APP_DIR}"

echo "==> 1/8 обновление кода (ветка ${BRANCH})"
sudo -u "${APP_USER}" git fetch --all --prune
sudo -u "${APP_USER}" git checkout "${BRANCH}"
sudo -u "${APP_USER}" git pull --ff-only

echo "==> 2/8 зависимости"
sudo -u "${APP_USER}" pnpm install --frozen-lockfile

echo "==> 3/8 остановка сервиса"
systemctl stop "${SERVICE}" 2>/dev/null || echo "    сервис ещё не создан — пропускаем"

if [[ "${BACKUP}" -eq 1 ]]; then
  echo "==> 4/8 резервная копия базы"
  # Сервису нужно мгновение, чтобы снять отметку о запуске и отпустить базу.
  backup_ok=0
  for attempt in 1 2 3; do
    sleep 2
    if sudo -u "${APP_USER}" pnpm backup; then
      backup_ok=1
      break
    fi
    echo "    попытка ${attempt} не удалась, пробуем ещё"
  done

  if [[ "${backup_ok}" -ne 1 ]]; then
    echo "    КОПИЯ НЕ СНЯТА. Обновление остановлено, база не тронута."
    echo "    Запустите сервис обратно: systemctl start ${SERVICE}"
    exit 1
  fi
else
  echo "==> 4/8 копия пропущена (--no-backup)"
fi

echo "==> 5/8 миграции базы"
sudo -u "${APP_USER}" pnpm --filter @club/server db:migrate

echo "==> 6/8 сборка клиента"
sudo -u "${APP_USER}" pnpm --filter @club/web build

echo "==> 7/8 запуск сервиса"
systemctl start "${SERVICE}"

echo "==> 8/8 проверка здоровья"
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS http://127.0.0.1:3001/health >/dev/null 2>&1; then
    echo "    сервер отвечает"
    curl -fsS http://127.0.0.1:3001/health
    echo
    systemctl --no-pager --lines=5 status "${SERVICE}" || true
    exit 0
  fi
  sleep 2
done

echo "    СЕРВЕР НЕ ОТВЕТИЛ за 20 секунд. Логи:"
journalctl -u "${SERVICE}" -n 40 --no-pager || true
echo
echo "Откат: git checkout <предыдущий коммит>, затем повторите скрипт."
echo "Копия базы лежит в ${APP_DIR}/apps/server/backups"
exit 1
