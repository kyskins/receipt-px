# RECEIPT.PX · План выпуска и аварийного отката

Версия для оператора. Выполнять волны только по решению ответственного за релиз. Текущий допуск см. в RELEASE_READINESS_REPORT.md. На всех волнах STAKES_MAINNET_ENABLED=false и ENABLE_CEX_READONLY=false. Денежные матчи закрыты. Публичный трафик и закрытый тест Devnet разделить разными БД, origin и кошельками.

## 0. Локальный прогон

Нужны Node, npm, PostgreSQL 17, доступный localhost, свободные порты 3197, 3111, 54983. В чистой оболочке без унаследованных ключей из корня проекта создать отдельную копию. Не использовать существующий кластер. Запускать в bash, без трассировки команд. Ниже QA-скрипты меняют роли и сроки в одноразовой БД. Порты 3111 и 3197 должны быть свободны.

```bash
set -eu
umask 077
T=$(mktemp -d)
mkdir "$T/src"
rsync -a --exclude='.env*' --exclude=.git --exclude=.next --exclude=node_modules --exclude=target --exclude='*.tsbuildinfo' --exclude='*.key' --exclude='*-keypair.json' ./ "$T/src/"
cd "$T/src"
export PGHOST=127.0.0.1 PGPORT=54983 PGUSER=pxqa
export PGPASSWORD="$(openssl rand -hex 24)"
printf '%s\n' "$PGPASSWORD" > "$T/pass"
initdb -U pxqa -D "$T/db" --pwfile="$T/pass" -A scram-sha-256
pg_ctl -D "$T/db" -l "$T/postgres.log" -o "-h 127.0.0.1 -p 54983 -k $T" -w start
export SESSION_SECRET="$(openssl rand -hex 40)" WEBHOOK_ENCRYPTION_KEY="$(openssl rand -hex 32)"
export CRON_SECRET="$(openssl rand -hex 36)" NEXT_TELEMETRY_DISABLED=1
export HOSTNAME=127.0.0.1 PX_DISPOSABLE_TEST=1 STAKES_MAINNET_ENABLED=false ENABLE_CEX_READONLY=false
export APP_ORIGIN=http://127.0.0.1:3197 PORT=3197 RATE_STORE=postgres
for name in receipt_px px_multichain_test; do createdb "$name"; done
export DATABASE_URL="postgresql://pxqa:$PGPASSWORD@127.0.0.1:54983/px_multichain_test"
npm ci --offline --ignore-scripts --no-audit --no-fund
npm run postinstall
npx --no-install prisma validate
for name in receipt_px px_multichain_test; do
  (export DATABASE_URL="postgresql://pxqa:$PGPASSWORD@127.0.0.1:54983/$name"
   npm run db:deploy && npm run db:seed && npm run db:seed)
done
npm run check
node --import tsx --test tests/*.test.ts tests/*.test.mjs
npm run build
npm run check:bundle
cp -R public .next/standalone/
cp -R .next/static .next/standalone/.next/
```

Если npm-кэш пуст, предварительно подготовить зависимости в доверенной сборочной среде. Внешние npm audit и npm audit --omit=dev относятся к шагу CI перед выпуском, не к нагрузочному тесту.

```bash
run_fixture() (
  set -e
  if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN | grep -q LISTEN; then exit 1; fi
  node --import ./tests/valuation-fixture.mjs .next/standalone/server.js >"$T/test-$PORT.log" 2>&1 &
  server=$!
  trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true' EXIT
  for i in {1..50}; do
    if curl --noproxy '*' -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then break; fi
    sleep .2
  done
  kill -0 "$server"
  curl --noproxy '*' -fsS "http://127.0.0.1:$PORT/api/health"
  "$@"
)
# Один запуск на свежее минутное окно лимитов. Сервер должен видеть те же переменные, что и генератор.
(PX_LOAD_FIXTURE=1 EVM_INDEXER_API_KEY=local-fixture run_fixture node --import tsx scripts/load-smoke.mjs)
(export APP_ORIGIN=http://localhost:3111 PORT=3111 RATE_STORE=memory TEST_LOCAL=1 EVM_INDEXER_API_KEY=local-fixture
 export DATABASE_URL="postgresql://pxqa:$PGPASSWORD@127.0.0.1:54983/receipt_px"
 run_fixture node --import tsx tests/http.ts
 run_fixture node --import tsx tests/upgrade.ts)
(export APP_ORIGIN=http://localhost:3197 RATE_STORE=memory
 run_fixture node --import tsx tests/wallet-http.ts
 run_fixture node --import tsx tests/multichain-http.ts
 # Тест проверяет запрет Devnet для профиля без Solana. Вернуть SANDBOX только в этой одноразовой БД.
 psql -X -v ON_ERROR_STOP=1 -d px_multichain_test -c "UPDATE \"SiteSetting\" SET \"valueJson\"='{}' WHERE key='arena'"
 export EVM_INDEXER_API_KEY=local-fixture
 PX_PROVIDER_TEST=1 run_fixture node --import tsx tests/multichain-http.ts
 PX_STAFF_LOCAL=1 PX_STAFF_TEST=1 run_fixture node --import tsx tests/wallet-http.ts
 PX_ROI_FIXTURE=1 PX_ARENA_TEST=1 run_fixture node --import tsx tests/wallet-http.ts)
# NODE_PATH должен указывать на каталог node_modules с playwright-core, PX_CHROME на исполняемый файл Chrome.
(RATE_STORE=memory run_fixture node tests/release-browser.mjs)
pg_ctl -D "$T/db" -m fast -w stop
```

Остановить кластер и при прерванном прогоне. Удалять только собственный временный каталог после проверки пути. Для внешнего трафика запрещены PX_DISPOSABLE_TEST, TEST_LOCAL, PX_LOAD_FIXTURE, тестовый preload и practice seed. Никогда не переносить фиктивные учётные записи или права.

## 1. До открытия доступа

1. Зафиксировать SHA, digest нового и предыдущего образа, версию схемы, ответственных за БД, переключение трафика и инциденты. Проверить 2FA и запасные коды, перевыпустить все ранее раскрытые ключи. Проверить права на чтение секретов и ротацию вебхуков. Не выводить переменные через env, docker inspect или полный compose config.
2. В окружении сборки выполнить `docker-compose config --quiet && docker-compose build migrate app`. Развернуть на отдельном стенде с loopback-портом и проверить `docker-compose up -d --wait && docker-compose ps`, `curl -fsS http://127.0.0.1:3110/api/health`. Проверить отказ UPDATE и DELETE для receipt_runtime на AuditLog, EventLog и LedgerEntry через права PostgreSQL. Не публиковать БД. Для Docker Compose v2 эквивалентная команда — docker compose.
3. На существующей инсталляции перед миграцией ограничить новые записи через maintenance и паузу ставок. Дождаться завершения активных матчей. Использовать отдельную защищённую сессию оператора с PGHOST, PGPORT, PGDATABASE, PGUSER и PGPASSFILE для проверенной целевой БД. BACKUP_DIR — закрытый зашифрованный том вне корня сайта. Временная БД восстановления создаётся с уникальным именем на изолированном сервере через отдельный сервис libpq restore_qa. Не подменять её рабочей БД.

```bash
set -eu
umask 077
: "${BACKUP_DIR:?}" "${PGDATABASE:?}" "${PGHOST:?}"
dump="$BACKUP_DIR/receipt-$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump -Fc --file="$dump" "$PGDATABASE"
pg_restore --list "$dump" >/dev/null
shasum -a 256 "$dump" > "$dump.sha256"
shasum -a 256 -c "$dump.sha256"
restore="px_restore_$(date +%s)"
# restore_qa задаёт отдельный хост, service-файл и pgpass находятся вне git.
PGSERVICE=restore_qa createdb --maintenance-db='service=restore_qa dbname=postgres' "$restore"
pg_restore --exit-on-error --no-owner --no-acl -d "service=restore_qa dbname=$restore" "$dump"
query='SELECT (SELECT count(*) FROM "User"),(SELECT count(*) FROM "LinkedWallet"),(SELECT count(*) FROM "Receipt"),(SELECT count(*) FROM "LedgerEntry"),(SELECT count(*) FROM "AuditLog"),(SELECT count(*) FROM "SquadWar"),(SELECT count(*) FROM "_prisma_migrations")'
psql -XAt -v ON_ERROR_STOP=1 -c "$query" > "$dump.source"
psql -XAt -v ON_ERROR_STOP=1 -d "service=restore_qa dbname=$restore" -c "$query" > "$dump.restored"
cmp "$dump.source" "$dump.restored"
```

Сверить также суммы проводок по активам, остатки, незавершённые матчи и контрольный вход на закрытой копии с выключенными доставкой, внешними провайдерами и resolver. Восстановить отдельно роли и гранты. Зафиксировать длительность, хранить вторую зашифрованную копию в независимом хранилище, включить PITR, проверить доступ дежурного. При расхождении или отсутствии копии остановить выпуск.

4. После успешной репетиции применить миграции один раз до запуска приложения. Убедиться в обратной совместимости со старым образом. Для Compose с его собственной БД команды ниже запускаются с проверенным project name на нужном сервере, без повторного seed в каждом процессе.

```bash
docker-compose run --rm --no-deps migrate
docker-compose run --rm --no-deps permissions
docker-compose up -d --no-deps --wait app
curl --noproxy '*' -fsS http://127.0.0.1:3110/api/health
```

Для отдельного PostgreSQL и процесса вне Compose использовать вместо миграционного контейнера `npm run db:deploy && npm run db:seed && npx --no-install prisma migrate status` с правами мигратора, затем вернуть приложению ограниченную роль. Проверить валидность APP_ORIGIN, TLS, HSTS и Secure cookie. Разрешать обращения к origin только от настроенного прокси, удалять внешние IP-заголовки и задавать доверенный IP самостоятельно. При TRUST_PROXY=none все клиенты используют один лимит. Не кэшировать API, OG и персонализированные страницы на CDN. Для SSE отключить буферизацию и установить idle timeout больше 12 секунд. Один процесс до внедрения общего транспорта событий и проверки координации воркеров.

## 2. Закрытый тест, 10–20 участников

Начать с allowlist и SANDBOX. Назначить дежурного. Проверить на двух физических устройствах вход и отказ, смену аккаунта и сети, профиль только с общей суммой, приватный PNG, восстановление SSE, таймер, спор и возврат. Подтвердить отсутствие ошибок в браузере и баланс проводок. Devnet открывать отдельно после сверки программы, сети, whitelist, тестового mint, необходимости SOL на комиссии, полномочий resolver и лимитов крана. Только тестовые кошельки. Без проверок оставить SANDBOX. Наблюдать минимум 24 часа.

## 3. Открытая бета и рост

До снятия allowlist закрыть P0/P1, получить отметки по обязательным ручным проверкам из отчёта. Проверить биллинг и квоты, независимую копию и восстановление, alert delivery, rollback и согласование пользовательских документов. Переключать 5%, 25%, 50%, 100% аудитории с выдержкой минимум 30 минут на ступень. Не расширять после нарушений. Для массового трафика нужны тесты на обезличенном объёме целевого размера, SQL-агрегация рейтинга и истории, проверка памяти и очередей от 24 часов, тест потери БД и многопроцессного SSE. Не использовать скрипт локальной нагрузки на боевой ссылке.

## 4. Дежурство первые 24–72 часа

Пороговые значения ниже предлагаются как стартовые. Настроить снаружи, проверить доставку алертов и пересмотреть после измерения базовой линии. Не включать адреса, cookie, тела запросов, URL с ключами или подписи в метки.

| Сигнал | Порог и реакция |
|---|---|
| Health, 5xx | 2 провала за 30 с либо >1% за 5 минут при 100+ запросах — остановить рост. При >3% или сбое входа заморозить. |
| RPC и индексаторы | 429 >2% или partial >5% за 5 мин — ограничить обновления, отключить проблемную сеть. На 70/90% дневного бюджета предупредить и ограничить запросы. |
| База и очередь | Свободно <25%, пул >80% 5 мин, блокировки >5 с, отставание бэкапа больше согласованного RPO — проверить тяжёлые запросы и остановить рост. |
| SSE и Node | RSS >75% лимита 10 мин, рост >20% в час после оттока клиентов, не падает online после отключения, flush >10 с — ограничить подключения и оставить polling. |
| Матчи | Два пропущенных тика воркера, просроченные LIVE, рост DISPUTED, любое расхождение ledger, утечка или повторная выплата — немедленная пауза, сверка, ответственный за инцидент. |

## 5. Аварийный сценарий на первые пять минут

- **0–1 мин.** Остановить маршрутизацию новой волны. В /admin/stakes включить pause, в /admin/settings включить maintenance, в /admin/chains выключить неисправную сеть. При отказе панели ограничить вход на прокси. Сохранить доступ дежурным, к health и безопасным выходам из матчей. Проверить запрет новой ставки.
- **1–2 мин.** Зафиксировать UTC, digest, миграции, число незавершённых матчей, последние ошибки без данных пользователя. При угрозе целостности остановить новые подписи resolver. Пауза приложения не останавливает прямой вызов join у уже созданного on-chain контракта.
- **2–4 мин.** Если схема совместима, вернуть заранее прогретую старую версию через балансировщик. Для Compose заранее подготовить rollback-файл с app.image, закреплённым старым digest. Выполнить `docker-compose -f compose.yaml -f rollback.yaml up -d --no-build --no-deps --pull never --wait app`. Не запускать второй активный resolver. Если несовместима, удерживать заморозку, готовить исправление вперёд либо восстановление в отдельную БД. Не выполнять reset, down -v и восстановление поверх рабочей БД.
- **4–5 мин.** Проверить health, доступность главной, отказ новой операции и возможность получить уже причитающийся возврат. Сверить состояние ledger и escrow, сообщить статус. Цель пяти минут — сдерживание инцидента и возврат совместимого приложения. Полное восстановление БД требует измеренного RTO. Перед разморозкой перепроверить права, приватность, вход, лимиты и финальные состояния. Снять ограничения поэтапно с подтверждением ответственного.
