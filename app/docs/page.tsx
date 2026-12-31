"use client";
import Link from "next/link";
import { useApp, useData } from "@/components/shell";
import { defaults, type Policy } from "@/lib/model";
export default function Docs() {
  const { t } = useApp(),
    p = useData<Policy>("policy").data,
    c = p?.config ?? defaults;
  const topics = [
    [
      "Band4Band",
      t(
        "Выберите SOL или USDT и отправьте ссылку сопернику. После подтверждения обоих игроков начнётся отсчёт 5 секунд. Раунд длится 30 секунд. Решает первая полная проверка после таймера. Переводов нет.",
        "Choose SOL or USDT, send the invite and press Ready. After both players agree, a five-second countdown starts the 30-second round. The first complete reading after time runs out decides the result. No funds move.",
      ),
      "/band4band",
    ],
    [
      t("Публичный чек", "Print a public receipt"),
      t(
        "Вставьте адрес Solana, EVM, TON, TRON или Bitcoin. Скрытие сумм убирает адрес, баланс SOL, долларовые значения и ранг из чека, API и PNG. Адреса подтверждённых кошельков всегда скрыты. Уже созданный чек не изменяется.",
        "Enter a public Solana, EVM, TON, TRON or Bitcoin address. Hide amounts removes the address, SOL balance, dollar values and rank from the page, JSON and PNG. Verified addresses stay private. Changing settings creates a separate snapshot.",
      ),
      "/receipt",
    ],
    [
      t("Как читать данные", "Read the numbers"),
      t(
        "У источников могут различаться период, учёт переводов и себестоимость. Тире означает отсутствие данных. Средняя сделка равна P&L, делённому на число сделок. Оценка расходов — 0,25% объёма плюс $0,006 за сделку.",
        "Transfers, flagged positions and cost basis can change returns. A dash means unavailable. Average trade is P&L divided by trade count. Est. fees use 0.25% of volume plus $0.006 per trade.",
      ),
      "/lab",
    ],
    [
      t("Источники", "Data sources"),
      t(
        "У Tracker доля побед за период считается по дням, за всё время — по токенам. ROI за период использует стоимость покупок. В чеке USDT отмечены опрошенные сети. PARTIAL означает неполные данные.",
        "Tracker measures wins by day for a period and by token for all-time. Period ROI divides the P&L change by purchase cost. USDT receipts list networks covered. PARTIAL means some data is missing. A small sample can distort results.",
      ),
      "/leaderboard",
    ],
    [
      t("Формула дуэли", "Duel scoring"),
      t(
        "Веса ROI, доли побед, стабильности и числа сделок",
        "Weights for ROI, win rate, consistency and trade count",
      ) +
        " · " +
        c.weights.join(" / ") +
        "%. " +
        t(
          "ROI сдвигается на 50. Показатели ограничены диапазоном 0–100. Для High Volume берём объём в тысячах USD. Недоступная метрика исключается для обоих.",
          "ROI gets a 50-point offset. Each component is capped at 0–100. High Volume uses thousands of USD in place of trade count. Missing metrics are removed for both sides and weights are normalized.",
        ),
      "/battles",
    ],
    [
      t("Челленджи", "Timed challenges"),
      t(
        "После принятия фиксируем снимки, по истечении таймера — новые. Сравниваем изменение ROI в процентных пунктах, остальные метрики берём из финального окна. Победа приносит 100 XP и 16 Elo, поражение снимает до 16 Elo.",
        "Both wallets are sampled on acceptance and again after the timer expires. We score the change in rolling ROI in percentage points and the final window’s other metrics. Actual sample time may differ from the deadline. A win earns 100 XP and 16 Elo. A loss costs up to 16 Elo. Instant comparisons award no points.",
      ),
      "/battles",
    ],
    [
      t("Несколько кошельков", "Linked wallets"),
      t(
        "Войти можно через Solana, EVM, TON, TRON или Bitcoin. Для MetaMask в Ethereum выберите Allow more accounts и подпишите сообщение для каждого адреса. Bitcoin подтверждается подписью сообщения. Адреса для наблюдения видны только вам и не участвуют в дуэлях.",
        "Sign in with Solana, EVM, TON, TRON or Bitcoin. For MetaMask on Ethereum, choose Allow more accounts and sign once per address. Verify Bitcoin by signing a message. Watch-only addresses stay private and do not enter duels.",
      ),
      "/profile",
    ],
    [
      t("Сквады и драфт", "Squads and draft"),
      t(
        "В рейтинговом матче нужны шесть участников с каждой стороны. Капитаны банят по одному игроку, затем заполняют пять линий. При пропуске хода сервер выбирает игрока с лучшей стабильностью. В тренировке наград нет.",
        "Ranked squads need six verified players per side. Captains ban one opponent each, then fill five lanes. When the clock runs out, the server picks the most consistent eligible player. Practice games award no points.",
      ),
      "/squads",
    ],
    [
      t("Зал недели", "Weekly Hall"),
      t(
        "Опубликовать результат можно только по желанию владельца открытого P&L-чека за текущую неделю. Поиск чужого адреса и чеки SOL в Зал не попадают.",
        "Only the owner of a verified, public P&L receipt can opt in during its UTC week. Balance slips and address lookups are ineligible. A voter can switch or remove a reaction at any time.",
      ),
      "/hall",
    ],
    [
      t("Вход и API", "Sign-in & API"),
      t(
        "Вход требует только подписи сообщения кошельком. Создайте ключ в профиле. Передавайте его только со своего сервера. Лимит — 60 запросов в минуту на ключ.",
        "Sign a wallet message to save your history. Create an API key in your profile. Keep the key on your server and send it as a bearer token. Each key allows 60 requests per minute.",
      ),
      "/profile",
    ],
  ];
  if (!p?.pnl)
    topics.splice(2, 4, [
      t("Как сравниваются балансы", "How balances are compared"),
      t(
        "Режим SOL сравнивает нативные SOL основных адресов в одном слоте. В USDT складываем поддерживаемые активы подтверждённых адресов Bitcoin, EVM, TON, TRON и Solana с общими котировками для обоих игроков. Время чтения сетей различается. Показаны только суммы. Без полных данных победителя нет.",
        "SOL mode compares native balances at the primary addresses in one confirmed slot. USDT mode compares supported assets across verified Bitcoin, EVM, TON, TRON and Solana addresses using shared quotes. Networks are read at different times. Only totals are shared. Incomplete final data means no winner.",
      ),
      "/band4band",
    ]);
  return (
    <main className="wrap page stack">
      <h1>{t("Справка", "Field guide")}</h1>
      {topics.map(([title, body, href], i) => (
        <section key={title} className="box">
          <small>0{i + 1} / RECEIPT.PX</small>
          <h2>{title}</h2>
          <p>{body}</p>
          <Link className="lime" href={href}>
            {href} →
          </Link>
        </section>
      ))}
      <pre className="box">
        GET /api/v1/receipts/&#123;slug&#125;{"\n"}Authorization: Bearer
        $PX_API_KEY
      </pre>
      <Link href="/design-system">
        {t("Дизайн-система", "Design system")} →
      </Link>
    </main>
  );
}
