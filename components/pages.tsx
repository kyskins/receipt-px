"use client";
import Link from "next/link";
import { WalletSelector } from "./account";
import { ReceiptSocial } from "./receipt/social";
import { toast as notify } from "sonner";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { type BalanceSlip } from "@/lib/live";
import { Hero, Paper, WalletInput, PrinterUnit, BalancePaper } from "./paper";
import { Avatar, Flag, Tabs } from "./ui/pixel";
import { useApp, useData, api, CopyText } from "./shell";
import { State } from "./ui";
import {
  type Frame,
  type Ranked,
  type Home,
  type Match,
  type Slip,
  type Mode,
  type Metrics,
  frames,
  fmt,
  pct,
  usd,
  short,
  round,
  regions,
  bars,
  modes,
  address,
  date,
} from "@/lib/model";
import { Receipt } from "pixelarticons/react/Receipt.js";
import { Sword } from "pixelarticons/react/Sword.js";
import { Wallet } from "pixelarticons/react/Wallet.js";
import { ChartLine } from "pixelarticons/react/ChartLine.js";
import { ArrowRight } from "pixelarticons/react/ArrowRight.js";
import { Printer } from "pixelarticons/react/Printer.js";
import { Download } from "pixelarticons/react/Download.js";
import { Trophy } from "pixelarticons/react/Trophy.js";
import { Plus } from "pixelarticons/react/Plus.js";
import { EASE_PREMIUM } from "@/lib/motion";
const periods = ["24h", "7d", "30d"] as const;

export function Zone({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.section
      className={className}
      initial={false}
      whileInView={{ opacity: 1, y: 0 }}
      style={{ opacity: 0.88, y: 8 }}
      viewport={{ once: true }}
      transition={{ duration: 0.32, ease: EASE_PREMIUM }}
    >
      {children}
    </motion.section>
  );
}
function checkWallet(v: string) {
  if (!address.safeParse(v).success)
    throw Error("Enter a valid public Solana address.");
}
function useSubmit() {
  const [busy, set] = useState(false),
    [error, fail] = useState<Error | null>(null);
  return {
    busy,
    error,
    run: async (fn: () => Promise<void>) => {
      if (busy) return;
      set(true);
      fail(null);
      try {
        await fn();
      } catch (e) {
        fail(e as Error);
      } finally {
        set(false);
      }
    },
  };
}
function DownloadLink({
  kind,
  id,
  format = "x",
  children,
}: {
  kind: string;
  id: string;
  format?: string;
  children: ReactNode;
}) {
  return (
    <a
      className="btn"
      href={"/api/og/" + kind + "/" + id + "?format=" + format}
      download={id + "-" + format + ".png"}
    >
      <Download />
      {children}
    </a>
  );
}
export function Landing({ data }: { data: Home }) {
  const { t } = useApp();
  const icons = [Receipt, Sword, Wallet, ChartLine];
  const names = [
    t("Чеков", "Receipts printed"),
    t("Баттлов", "Battles played"),
    t("Кошельков", "Wallets scanned"),
    t("Длительность раунда", "Round length"),
  ];
  const faqs = [
    [
      t("Нужен ли Phantom?", "Do I need Phantom?"),
      t(
        "Чек доступен всем. Для дуэли подтвердите владение кошельком.",
        "Anyone can print a receipt. Both players sign in with a supported wallet to enter Band4Band.",
      ),
    ],
    [
      t("На что играют?", "What can I win?"),
      t(
        "Побеждает больший итоговый баланс в выбранном режиме SOL или USDT. Участие бесплатное, без ставок и переводов.",
        "Band4Band compares balances for free. The larger final balance in the selected mode (SOL or USDT) wins. There are no bets, deposits or transfers.",
      ),
    ],
    [
      t("Можно скрыть суммы?", "Can I hide dollar amounts?"),
      t(
        "До печати включите скрытие сумм. В публичном чеке не будет адреса, баланса SOL, долларовых сумм и ранга.",
        "Choose Hide amounts before printing to omit the address, SOL balance, dollar values and rank from the public receipt.",
      ),
    ],
    [
      t("Почему цифры отличаются?", "Why can returns differ?"),
      t(
        "Внешние переводы, метод расчёта и ликвидность влияют на результаты.",
        "Transfers, cost basis and thin markets can change reported returns. Check the source, date and sample size on the receipt.",
      ),
    ],
  ];
  return (
    <main>
      <Hero />
      <div className="strip">
        <div className="wrap kpi">
          {names.map((name, i) => {
            const Icon = icons[i],
              n = data.stats[i];
            return (
              <div key={name}>
                <div>
                  <Icon />
                  {name}
                </div>
                <b>{i === 3 ? "30s" : fmt(n, 0)}</b>
              </div>
            );
          })}
        </div>
      </div>
      <div className="wrap landing">
        {data.featured && (
          <Zone>
            <div className="sectionTitle">
              <div>
                <small className="eyebrow">01 / ARENA</small>
                <h2>{t("Баттл дня", "Battle of the day")}</h2>
              </div>
              <Link href="/battles" className="link">
                {t("Все баттлы", "All battles")} <ArrowRight />
              </Link>
            </div>
            {data.featured ? (
              <Arena b={data.featured} compact />
            ) : (
              <Link href="/battles" className="btn">
                {t("Начать баттл", "Compare two wallets")}
              </Link>
            )}
          </Zone>
        )}
        <Zone className="steps">
          {[
            [
              t("Вставьте адрес", "Paste an address"),
              t(
                "Подойдут адреса Solana, EVM, TON, TRON и Bitcoin.",
                "Use a Solana, EVM, TON, TRON or Bitcoin address.",
              ),
            ],
            [
              t("Напечатайте чек", "Print the receipt"),
              t(
                "Проверьте сумму в USDT и список учтённых сетей.",
                "Check the USDT total and the networks included.",
              ),
            ],
            [
              t("Создайте дуэль", "Pick a rival"),
              t(
                "Пригласите друга и подтвердите готовность.",
                "Send a private invite and get ready together.",
              ),
            ],
            [
              t("Поделитесь", "Share your result"),
              t(
                "Скачайте картинку или скопируйте ссылку.",
                "Download a PNG or copy a public link.",
              ),
            ],
          ].map(([a, b], i) => (
            <div key={a}>
              <em>0{i + 1}</em>
              <h3>{a}</h3>
              <p>{b}</p>
            </div>
          ))}
        </Zone>
        <Zone className="split">
          <section>
            <small className="eyebrow">02 / REGIONS</small>
            <h2>{t("Топ стран", "Top regions")}</h2>
            <Countries rows={data.leaders} />
          </section>
          <section>
            <small className="eyebrow">03 / HELP</small>
            <h2>FAQ</h2>
            {faqs.map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <Plus />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </section>
        </Zone>
      </div>
    </main>
  );
}
export function ReceiptPage({
  wallet,
  slip,
  retired = false,
  initialAll = false,
  origin,
  pnl,
}: {
  wallet: string;
  slip?: Slip | BalanceSlip;
  retired?: boolean;
  initialAll?: boolean;
  origin: string;
  pnl: boolean;
}) {
  const router = useRouter(),
    { t, me } = useApp(),
    [a, set] = useState(wallet),
    [all, setAll] = useState(initialAll),
    [hall, submitHall] = useState(false),
    [family, setFamily] = useState("AUTO"),
    [network, setNetwork] = useState(""),
    [mode, choose] = useState<"SOL" | "P&L" | "USDT">(
      slip && !("kind" in slip)
        ? "P&L"
        : slip && "kind" in slip && !slip.portfolio
          ? "SOL"
          : "USDT",
    ),
    [timeframe, period] = useState<Frame>(
      slip && !("kind" in slip) ? slip.metricsJson.frame : "7d",
    ),
    [hideUsd, hide] = useState(slip?.hideUsd ?? false);
  const { busy, error, run } = useSubmit();
  const config = useData<{
    demo: boolean;
    chains: {
      id: string;
      name: string;
      chainFamily: string;
      supportsValuation: boolean;
    }[];
  }>("chains");
  const linked = useQuery({
    queryKey: ["wallets"],
    queryFn: () =>
      api<{
        all: {
          walletAddress: string;
          chainFamily: string;
          displayAddress: string;
        }[];
      }>("wallets"),
    enabled: !!me,
  });
  const print = () =>
    run(async () => {
      if (mode === "USDT") {
        const v = await api<{ slug: string }>("receipts/multi", {
          wallet: a || me?.walletAddress,
          all: !!me && all,
          hideUsd,
          family: family === "AUTO" || all ? undefined : family,
          network: network || undefined,
        });
        router.push("/r/" + v.slug);
        return;
      }
      const key = a || me?.primarySolanaWallet || "";
      checkWallet(key);
      const v = await api<Slip | BalanceSlip>(
        mode === "SOL" ? "receipts/sol" : "receipts",
        {
          wallet: key,
          hideUsd,
          all: !!me?.primarySolanaWallet && all,
          ...(mode === "SOL" ? {} : { timeframe }),
        },
      );
      if (hall && mode === "P&L" && v.decor?.verified && !hideUsd) {
        try {
          await api("hall/submit", { slug: v.slug });
        } catch {
          notify.error("Receipt saved. Hall submission unavailable.");
        }
      }
      router.push("/r/" + v.slug);
    });
  return (
    <main className="wrap page split">
      <div className="stack">
        <small className="eyebrow">
          {mode === "USDT" ? "MULTI-CHAIN / USDT" : "SOLANA / MAINNET"}
        </small>
        <h1>{t("Чек кошелька", "Wallet receipt")}</h1>
        {retired && (
          <p role="status">
            {t(
              "Старый пример снят с публикации. Введите адрес, чтобы напечатать актуальный баланс SOL.",
              "This preview has been retired. Enter a wallet address to print a current SOL balance.",
            )}
          </p>
        )}
        {slip && (
          <div className="box stack">
            <b>{t("Поделиться", "Share this snapshot")}</b>
            <CopyText
              text={origin + "/r/" + slip.slug}
              label={t("Ссылка на чек", "Copy public link")}
            />
            <div className="row">
              <DownloadLink kind="receipt" id={slip.slug}>
                X · 1200×630
              </DownloadLink>
              <DownloadLink kind="receipt" id={slip.slug} format="story">
                Story · 1080×1350
              </DownloadLink>
            </div>
          </div>
        )}
        <form
          className="box stack"
          onSubmit={(e) => {
            e.preventDefault();
            void print();
          }}
        >
          <Tabs
            items={
              pnl
                ? (["USDT", "SOL", "P&L"] as const)
                : (["USDT", "SOL"] as const)
            }
            value={mode}
            set={(v) => {
              choose(v);
              set("");
              setNetwork("");
              setFamily("AUTO");
            }}
          />
          {mode === "USDT" ? (
            <>
              {config.data?.demo && <small className="tag">DEMO DATA</small>}
              {me && (
                <Tabs
                  items={["Single", "All wallets"] as const}
                  value={all ? "All wallets" : "Single"}
                  set={(v) => {
                    setAll(v === "All wallets");
                    set("");
                    setNetwork("");
                    setFamily("AUTO");
                  }}
                />
              )}
              {(!me || !all) && (
                <>
                  {me && (
                    <div className="row">
                      {linked.data?.all.map((k) => (
                        <button
                          type="button"
                          key={k.walletAddress}
                          onClick={() => {
                            set(k.displayAddress);
                            setFamily(k.chainFamily);
                            setNetwork("");
                          }}
                        >
                          {k.chainFamily} · {short(k.displayAddress)}
                        </button>
                      ))}
                    </div>
                  )}
                  <input
                    aria-label="Public address"
                    placeholder={
                      me ? short(me.walletAddress) : "Public address · LOOKUP"
                    }
                    value={a}
                    required={!me}
                    maxLength={100}
                    onChange={(e) => {
                      set(e.target.value);
                      setFamily("AUTO");
                      setNetwork("");
                    }}
                  />
                  <select
                    aria-label="Address format"
                    value={family}
                    onChange={(e) => {
                      setFamily(e.target.value);
                      setNetwork("");
                    }}
                  >
                    {["AUTO", "SOLANA", "EVM", "TON", "TRON", "BITCOIN"].map(
                      (f) => (
                        <option key={f}>{f}</option>
                      ),
                    )}
                  </select>
                  <select
                    value={network}
                    aria-label="Network"
                    onChange={(e) => setNetwork(e.target.value)}
                  >
                    <option value="">All networks</option>
                    {config.data?.chains
                      .filter(
                        (c) =>
                          c.supportsValuation &&
                          (family === "AUTO" || c.chainFamily === family),
                      )
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </>
              )}
            </>
          ) : (
            <>
              {me?.primarySolanaWallet && (
                <WalletSelector all={all} setAll={setAll} select={set} />
              )}
              {(!me?.primarySolanaWallet || !all) && (
                <WalletInput
                  value={a}
                  set={set}
                  required={!me?.primarySolanaWallet}
                  label={
                    !a && me?.primarySolanaWallet
                      ? short(me.primarySolanaWallet)
                      : t("Адрес Solana", "Solana wallet address")
                  }
                />
              )}
            </>
          )}
          {mode === "P&L" && me && !hideUsd && (
            <label>
              <input
                type="checkbox"
                checked={hall}
                onChange={(e) => submitHall(e.target.checked)}
              />
              Submit my verified print to this week’s Hall
            </label>
          )}
          {mode === "P&L" && (
            <Tabs items={frames} value={timeframe} set={period} />
          )}
          <label>
            <input
              type="checkbox"
              checked={hideUsd}
              onChange={(e) => hide(e.target.checked)}
            />
            {t("Скрыть суммы в чеке", "Hide amounts on this receipt")}
          </label>
          <p>
            {t(
              "Каждая печать создаёт публичную ссылку. Адреса подтверждённых кошельков скрыты. Суммы видны, если вы их не скрыли.",
              "Each print creates a public link. Verified wallet addresses are private. Amounts are public unless hidden.",
            )}
          </p>
          <button disabled={busy} className="primary">
            <Printer />
            {busy
              ? t("Печать…", "Printing…")
              : t("Напечатать чек", "Print receipt")}
          </button>
          <State error={error} retry={print} />
        </form>
        <Link href="/band4band" className="btn">
          <Sword /> Band4Band →
        </Link>
      </div>
      <div className={slip ? "desk printed" : "desk"}>
        {slip ? (
          <>
            <div
              className={
                slip.decor?.rank?.key === "GOAT"
                  ? "goldFrame"
                  : slip.decor?.frameKey
                    ? "seasonFrame"
                    : ""
              }
            >
              <PrinterUnit key={slip.slug} job={slip.slug}>
                {"kind" in slip ? (
                  <BalancePaper slip={slip} origin={origin} />
                ) : (
                  <Paper slip={slip} origin={origin} />
                )}
              </PrinterUnit>
            </div>
            <ReceiptSocial
              key={slip.slug}
              slug={slip.slug}
              decor={slip.decor}
            />
          </>
        ) : (
          <div className="empty">
            <Printer />
            <h2>{t("Готов к печати", "Ready to print")}</h2>
            <p>{t("Здесь появится чек", "Your receipt will appear here.")}</p>
          </div>
        )}
      </div>
    </main>
  );
}
function fighterData(b: Match, side: "A" | "B") {
  const end = side === "A" ? b.endSnapshotA : b.endSnapshotB,
    start = side === "A" ? b.startSnapshotA : b.startSnapshotB;
  if (end && start && b.type !== "INSTANT" && b.startsAt !== b.endsAt)
    return { ...end, roi: round(end.roi - start.roi) };
  return end ?? start;
}
export function Arena({ b, compact = false }: { b: Match; compact?: boolean }) {
  const { t, me, login } = useApp(),
    x = fighterData(b, "A"),
    y = fighterData(b, "B"),
    { busy, error, run } = useSubmit();
  const enter = () =>
    !me
      ? login()
      : run(async () => {
          await api("battles/join", { slug: b.slug });
          location.reload();
        });
  const fighter = (a: string | null, m: Metrics | null, n: number | null) => (
    <div className="fighter">
      {a ? (
        <>
          <Avatar address={a} />
          <div>
            <b>{b.names?.[a] || short(a)}</b>
            {b.names?.[a] && <small>{short(a)}</small>}
            <small>{m?.source ?? b.mode.replaceAll("_", " ")}</small>
          </div>
          <strong className={b.winnerWallet === a ? "lime" : ""}>
            {n?.toFixed(1) ?? "—"}
          </strong>
        </>
      ) : (
        <b>{t("Открытый вызов", "Open challenge")}</b>
      )}
    </div>
  );
  return (
    <div className="arena box stack">
      <div className="between">
        <span className="tag">
          {b.status} · {b.timeframe} · {b.mode.replaceAll("_", " ")}
        </span>
        {b.winnerWallet && (
          <span className="row lime">
            <Trophy />
            {short(b.winnerWallet)}
          </span>
        )}
      </div>
      <div className="fighters">
        {fighter(b.walletA, x, b.scoreA)}
        <em>VS</em>
        {fighter(b.walletB, y, b.scoreB)}
      </div>
      {x && y && (
        <>
          {[
            b.startSnapshotA && b.status === "FINISHED" ? "Δ ROI" : "ROI",
            t("Победы", "Win rate"),
            t("Стабил.", "Consistency"),
            t("Сделки", "Trades"),
            t("Топ токен", "Best token"),
          ].map((label, i) => {
            const val = (m: Metrics) =>
              i === 0
                ? pct(m.roi, true)
                : i === 1
                  ? pct(m.win)
                  : i === 2
                    ? (m.consistency?.toFixed(1) ?? "—")
                    : i === 3
                      ? String(m.trades)
                      : pct(m.coins[0]?.roi ?? null, true);
            const power = (m: Metrics) =>
              i === 4
                ? Math.min(100, Math.max(0, m.coins[0]?.roi ?? 0))
                : (bars(m, b.mode)[i] ?? 0);
            if (i === 4 && !x.coins.length && !y.coins.length) return null;
            return (
              <div className="versus" key={label}>
                <b>{val(x)}</b>
                <i>
                  <u style={{ width: power(x) + "%" }} />
                </i>
                <span>{label}</span>
                <i>
                  <u style={{ width: power(y) + "%" }} />
                </i>
                <b>{val(y)}</b>
              </div>
            );
          })}
          <small>
            {t("Средняя сделка", "Avg. trade")} · {usd(x.avg, true)} /{" "}
            {usd(y.avg, true)} · {x.basis}
          </small>
        </>
      )}
      {b.flagsJson?.length > 0 && (
        <p className="warn">{b.flagsJson.join(" · ")}</p>
      )}
      {b.status === "ACTIVE" && (
        <p>
          {t("Завершение", "Ends")} {date(b.endsAt)} ·{" "}
          {t(
            "Счёт учитывает изменение ROI.",
            "The score uses the change in ROI.",
          )}
        </p>
      )}
      {b.status === "PENDING" && me?.walletAddress !== b.walletA && (
        <button className="primary" onClick={enter} disabled={busy}>
          {t("Принять вызов", "Accept challenge")}
        </button>
      )}
      <State error={error} />
      <div className="row">
        {compact ? (
          <>
            <Link className="primary btn" href="/battles">
              {t("Сравнить свои адреса", "Try your wallets")}
              <ArrowRight />
            </Link>
            <Link className="btn" href={"/battles/" + b.slug}>
              {t("Подробнее", "View battle")}
            </Link>
          </>
        ) : (
          <>
            {b.arena && (
              <Link href={"/b4b/" + b.arena} className="btn">
                Band4Band TV ↗
              </Link>
            )}
            {b.status === "FINISHED" && (
              <DownloadLink kind="battle" id={b.slug}>
                {t("Скачать постер", "Download VS poster")}
              </DownloadLink>
            )}
            <CopyText
              text={
                typeof window === "undefined"
                  ? ""
                  : location.origin + "/battles/" + b.slug
              }
              label={t("Ссылка", "Copy link")}
            />
          </>
        )}
      </div>
    </div>
  );
}
export function Battles({ wallet = "", id }: { wallet?: string; id?: string }) {
  const router = useRouter(),
    { t, me, login } = useApp(),
    [a, set] = useState(wallet),
    [b, setB] = useState(""),
    [timeframe, period] = useState<"24h" | "7d" | "30d">("7d"),
    [mode, pick] = useState<Mode>("STANDARD"),
    [tab, switchTab] = useState<"Instant" | "Challenge">("Instant");
  const challenge = tab === "Challenge",
    q = useData<Home>("home", true),
    { busy, error, run } = useSubmit();
  const match = useQuery({
    queryKey: ["battle", id],
    queryFn: () => api<Match>("battles/" + id),
    enabled: !!id,
    retry: 1,
    refetchInterval: (query) =>
      ["ACTIVE", "PENDING"].includes(query.state.data?.status ?? "")
        ? 20000
        : false,
  });
  const go = () =>
    run(async () => {
      if (challenge && !me) {
        login();
        return;
      }
      if (!challenge) checkWallet(a);
      if (!challenge || b) checkWallet(b);
      const result = await api<Match>(
        challenge ? "battles/create" : "battles",
        challenge
          ? { walletB: b || undefined, timeframe, mode }
          : { walletA: a, walletB: b, timeframe },
      );
      router.push("/battles/" + result.slug);
    });
  return (
    <main className="wrap page stack">
      <small className="eyebrow">PVP / MULTI-CHAIN</small>
      <h1>{t("Баттлы кошельков", "Wallet battles")}</h1>
      {id && (
        <>
          <State
            loading={match.isLoading}
            error={match.error}
            retry={match.refetch}
          />
          {match.data && <Arena b={match.data} />}
        </>
      )}
      <section className="box">
        <h2>Band4Band</h2>
        <p>
          {t(
            "Два кошелька. Синхронное раскрытие баланса SOL или USDT. Раунд длится 30 секунд.",
            "Two verified wallets. One synchronized SOL or USDT reveal. Each round lasts 30 seconds.",
          )}
        </p>
        <Link href="/band4band" className="btn primary">
          {t("Войти на арену", "Enter live arena")} →
        </Link>
      </section>
      {q.data?.pnl && (
        <section className="box stack">
          <div className="between">
            <Tabs
              items={["Instant", "Challenge"] as const}
              value={tab}
              set={(k) => {
                switchTab(k);
                period("7d");
              }}
              label={(x) =>
                x === "Instant"
                  ? t("Сравнение", "Instant")
                  : t("Вызов", "Challenge")
              }
            />
            <Tabs
              items={challenge ? periods.slice(0, 2) : periods}
              value={timeframe}
              set={period}
            />
          </div>
          <p>
            {challenge
              ? t(
                  "После принятия вызова фиксируются два стартовых снимка. Победителю начисляются XP и Elo.",
                  "The clock starts when your rival accepts. Win XP and Elo. No wagers or entry fee.",
                )
              : t(
                  "Два адреса, один период. Вход не требуется.",
                  "Two wallets, one timeframe. No sign-in required.",
                )}
          </p>
          <div className="split tight">
            {challenge ? (
              <select
                aria-label="Mode"
                value={mode}
                onChange={(e) => pick(e.target.value as Mode)}
              >
                {modes
                  .filter((v) => v !== "MEME_ONLY")
                  .map((v) => (
                    <option key={v} value={v}>
                      {v.replaceAll("_", " ")}
                    </option>
                  ))}
              </select>
            ) : (
              <WalletInput
                label={t("Кошелёк A", "Wallet A")}
                value={a}
                set={set}
              />
            )}
            <WalletInput
              label={
                challenge
                  ? t("Соперник или пусто для всех", "Opponent or leave open")
                  : t("Кошелёк Б", "Wallet B")
              }
              value={b}
              set={setB}
            />
          </div>
          <div className="row">
            <button disabled={busy} className="primary" onClick={go}>
              <Sword />
              {busy
                ? t("Сравнение…", "Working…")
                : challenge
                  ? me
                    ? t("Создать вызов", "Create challenge")
                    : t("Подключить кошелёк", "Connect wallet")
                  : t("Сравнить", "Compare wallets")}
            </button>
          </div>
          <State error={error} retry={go} />
        </section>
      )}
      <h2>{t("Арена", "Arena")}</h2>
      <State
        error={q.error}
        retry={q.refetch}
        loading={q.isLoading}
        empty={!q.data?.recent.length ? t("Нет баттлов", "No battles yet") : ""}
      />
      {q.data?.recent.map((m) => (
        <Link className="listline" key={m.slug} href={"/battles/" + m.slug}>
          <Avatar address={m.walletA} />
          <b>
            {m.title ||
              short(m.walletA) +
                " vs " +
                (m.walletB ? short(m.walletB) : "OPEN")}
          </b>
          <small>
            {m.timeframe} · {m.status}
          </small>
          <ArrowRight />
        </Link>
      ))}
    </main>
  );
}
function Countries({
  rows,
  choose,
}: {
  rows: Ranked[];
  choose?: (c: string) => void;
}) {
  const { t } = useApp();
  const list = regions
    .map((country) => {
      const v = rows.filter((r) => r.country === country);
      return { country, n: v.length, score: v.reduce((a, b) => a + b.xp, 0) };
    })
    .filter((x) => x.n)
    .sort((a, b) => b.score - a.score);
  if (!list.length) return <p>{t("Нет данных", "No regions yet")}</p>;
  return (
    <div>
      {list
        .slice(0, choose ? list.length : 5)
        .map(({ country, n, score }, i) => (
          <Link
            key={country}
            className="listline"
            href={"/leaderboard?country=" + country}
            onClick={(e) => {
              if (choose) {
                e.preventDefault();
                choose(country);
              }
            }}
          >
            <small>{String(i + 1).padStart(2, "0")}</small>
            <Flag country={country} />
            <b>
              {country} · {n} {t("уч.", "wallets")}
            </b>
            <span>{fmt(score, 0)} XP</span>
            <ArrowRight />
          </Link>
        ))}
    </div>
  );
}
export function Leaders({ initial }: { initial: string }) {
  const { t } = useApp(),
    [frame, period] = useState<(typeof periods)[number]>("7d"),
    [tab, set] = useState("ROI"),
    [min, change] = useState(10),
    [country, pick] = useState(initial),
    [bots, hide] = useState(true);
  const q = useData<Ranked[]>("leaderboard?frame=" + frame);
  const rows = (q.data ?? [])
    .filter(
      (r) =>
        r.trades >= min &&
        (!bots || !r.bot) &&
        (!country || r.country === country),
    )
    .sort((a, b) =>
      tab === "Wins"
        ? b.wins - a.wins
        : tab === "Consistency"
          ? (b.consistency ?? -1) - (a.consistency ?? -1)
          : b.roi - a.roi,
    );
  return (
    <main className="wrap page stack">
      <h1>{t("Рейтинг", "Leaderboard")}</h1>
      <div className="between">
        <Tabs
          items={["ROI", "Wins", "Consistency", "Regions"]}
          label={(x) =>
            t(
              (
                {
                  ROI: "ROI",
                  Wins: "Победы",
                  Consistency: "Стабил.",
                  Regions: "Регионы",
                } as Record<string, string>
              )[x],
              x,
            )
          }
          value={tab}
          set={(k) => {
            set(k);
            pick("");
          }}
        />
        <Tabs items={periods} value={frame} set={period} />
      </div>
      <div className="row">
        <select
          value={min}
          aria-label="Minimum trades"
          onChange={(e) => change(+e.target.value)}
        >
          {[10, 50, 100].map((n) => (
            <option value={n} key={n}>
              {n}+ {t("сделок", "trades")}
            </option>
          ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={bots}
            onChange={(e) => hide(e.target.checked)}
          />
          {t("Без ботов", "Hide flagged bots")}
        </label>
        {country && <button onClick={() => pick("")}>{country} ×</button>}
      </div>
      <State
        loading={q.isLoading}
        error={q.error}
        retry={q.refetch}
        empty={
          !rows.length
            ? t("Нет подходящих кошельков", "No wallets meet these filters")
            : ""
        }
      />
      {tab === "Regions" ? (
        <Countries
          rows={rows}
          choose={(c) => {
            set("ROI");
            pick(c);
          }}
        />
      ) : (
        !!rows.length && (
          <div className={"scroll rankings " + tab}>
            <table>
              <thead>
                <tr>
                  {[
                    "#",
                    t("Кошелёк", "Wallet"),
                    "ROI",
                    t("Победы", "Wins"),
                    t("Стабил.", "Consistency"),
                    t("Сделки", "Trades"),
                    "XP",
                    "Elo",
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.wallet}>
                    <td>{i + 1}</td>
                    <td>
                      <div className="row">
                        <Avatar address={r.wallet} />
                        <Flag country={r.country} />
                        {r.handle ? (
                          <Link href={"/u/" + r.handle}>
                            {r.name || short(r.wallet)}
                          </Link>
                        ) : (
                          r.name || short(r.wallet)
                        )}
                      </div>
                    </td>
                    <td className={r.roi >= 0 ? "lime" : "loss"}>
                      {pct(r.roi, true)}
                    </td>
                    <td>{r.wins}</td>
                    <td>{r.consistency ?? "—"}</td>
                    <td>{r.trades}</td>
                    <td>{r.xp}</td>
                    <td>{r.elo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </main>
  );
}
