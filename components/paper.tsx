"use client";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { type Slip, pct, usd, date, short } from "@/lib/model";
import { play } from "@/lib/sfx";
import { useState, useEffect } from "react";
import { type BalanceSlip, type Market, formatSol } from "@/lib/live";
import { useApp, api, useData } from "./shell";
import { useRouter } from "next/navigation";

import { Avatar } from "./ui/pixel";
import { Printer } from "pixelarticons/react/Printer.js";
import { ArrowRight } from "pixelarticons/react/ArrowRight.js";
import { Sword } from "pixelarticons/react/Sword.js";
import { Wallet } from "pixelarticons/react/Wallet.js";
import { useReducedMotion } from "motion/react";
import dynamic from "next/dynamic";
const Screen = dynamic(() => import("./shader"), { ssr: false });
export function Spark({ items }: { items: number[] }) {
  if (!items.length) return null;
  const lo = Math.min(...items),
    d = Math.max(...items) - lo || 1;
  return (
    <svg
      className="spark"
      viewBox="0 0 312 47"
      preserveAspectRatio="none"
      aria-hidden
    >
      {items.map((v, i) => {
        const h = 5 + Math.floor((42 * (v - lo)) / d);
        return (
          <rect
            key={i}
            x={(i * 312) / items.length}
            y={47 - h}
            width={Math.max(1, 312 / items.length - 2)}
            height={h}
            fill={i === 0 || v >= items[i - 1] ? "#22754a" : "#9aa394"}
          />
        );
      })}
    </svg>
  );
}
export function Paper({
  slip,
  preview = false,
  origin = "",
}: {
  slip: Slip;
  preview?: boolean;
  origin?: string;
}) {
  const { t } = useApp(),
    { metricsJson: m, verdictStamp: v, slug, hideUsd: h } = slip;
  const money = (a: number | null, sign = true) => (h ? "$***" : usd(a, sign));
  const coin = (n: number) => {
    const c = m.coins.at(n);
    return c ? c.symbol + " " + pct(c.roi, true) : "—";
  };
  const rows = [
    [t("Реализовано", "Realized P&L"), money(m.realized)],
    [t("Открытый P&L", "Unrealized P&L"), money(m.unrealized)],
    [t("Доходность", "Total ROI"), pct(m.roi, true)],
    [
      t("Доля побед", "Win rate"),
      pct(m.win) +
        (preview || m.wins == null
          ? ""
          : " (" + m.wins + "W / " + m.losses + "L)"),
    ],
    [t("Сделок", "Trades"), String(m.trades)],
    [t("Средняя сделка", "Avg. trade"), money(m.avg)],
  ];
  if (!preview)
    rows.push(
      [t("Лучшая монета", "Best token"), coin(0)],
      [t("Худшая монета", "Worst token"), coin(-1)],
      [t("Без нативного SOL", "P&L excl. native SOL"), money(m.exSol)],
      [t("Расходы, оценка", "Fees & slippage, est."), money(m.fees, false)],
      [t("Просадка", "Drawdown"), pct(m.drawdown)],
      [
        t("Стабильность", "Consistency"),
        m.consistency == null ? "—" : m.consistency.toFixed(1) + "/100",
      ],
    );
  return (
    <article className={"paper " + (preview ? "preview" : "full")}>
      <div className="paperhead">
        <b>RECEIPT.PX</b>
        <span>{m.frame.toUpperCase()} / SOLANA</span>
      </div>
      <div className="address">
        <Avatar address={m.wallet} />
        {short(m.wallet)}
        <span>{m.source}</span>
      </div>
      <div className="dashed headline">
        <small>
          {h ? t("ДОХОДНОСТЬ", "TOTAL ROI") : t("СУММАРНЫЙ P&L", "TOTAL P&L")}
        </small>
        <strong className={(m.total ?? m.roi) < 0 ? "inkLoss" : ""}>
          {h ? pct(m.roi, true) : money(m.total)}
        </strong>
      </div>
      {!h && <Spark items={m.series} />}
      <div className="ticketRows">
        {rows.map(([label, val]) => (
          <div key={label}>
            <span>{label}</span>
            <i />
            <b>{val}</b>
          </div>
        ))}
      </div>
      {!preview && (
        <div className="facts">
          <b>
            {m.trades < 5
              ? t("Мало данных", "Very small sample")
              : m.trades < 50
                ? t("Малая выборка", "Small sample")
                : m.trades < 100
                  ? t("Средняя выборка", "Moderate sample")
                  : t("Большая выборка", "Large sample")}
          </b>{" "}
          · {m.basis}
          <br />
          {date(m.time)}
          <br />
          {m.flags.join(" · ")}
          <p>
            {t(
              "Входящие переводы и подозрительные токены могут исказить результаты.",
              "Incoming transfers and flagged tokens may distort returns.",
            )}
          </p>
        </div>
      )}
      <div className="sealrow dashed">
        <div>
          <div className="barcode" />
          <small>{preview ? "PX · 0001" : slug}</small>
        </div>
        <div className={"stamp " + (m.roi < 0 ? "bad" : "")}>{v}</div>
      </div>
      {!preview && origin && (
        <div className="qr">
          <QRCodeSVG size={84} value={origin + "/r/" + slug} />
          <span>
            {origin}/r/{slug}
          </span>
        </div>
      )}
    </article>
  );
}
export function PrinterUnit({
  children,
  job,
  compact = false,
}: {
  children: React.ReactNode;
  job: string;
  compact?: boolean;
}) {
  const { t } = useApp(),
    [pass, again] = useState(0);
  useEffect(() => {
    let i = 0;
    const id = setInterval(() => {
      play("receiptTick");
      if (++i >= (compact ? 12 : 15)) clearInterval(id);
    }, 105);
    return () => clearInterval(id);
  }, [job, pass, compact]);
  return (
    <div
      className={"machine " + (compact ? "" : "receiptDevice")}
      key={job + pass}
    >
      <div className="device">
        <div className="screws">
          <i />
          <i />
        </div>
        <div className="printerTop">
          <span>
            <b />
            PX–01
          </span>
          <button
            type="button"
            className="rerun"
            onClick={() => again((n) => n + 1)}
            aria-label={t("Повторить печать", "Replay print")}
          >
            <Printer />
            {t("Ещё раз", "Reprint")}
          </button>
          <span className="vents" />
        </div>
        <div className="slot" />
      </div>
      <div className="printout">
        <div
          className="feedStage"
          onAnimationEnd={(e) => {
            if (pass && !compact && e.animationName === "spool")
              window.dispatchEvent(new Event("px-rank"));
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
function Lines({ rows }: { rows: string[][] }) {
  return (
    <div className="ticketRows">
      {rows.map(([k, v]) => (
        <div key={k}>
          <span>{k}</span>
          <i />
          <b>{v}</b>
        </div>
      ))}
    </div>
  );
}
export function BalancePaper({
  slip,
  origin,
}: {
  slip: BalanceSlip;
  origin: string;
}) {
  const { t } = useApp(),
    m = slip.metricsJson,
    q = m.market,
    amount = m.lamports === null ? "••••" : formatSol(m.lamports),
    url = origin + "/r/" + slip.slug;
  const p = slip.portfolio;
  if (p)
    return (
      <article className="paper full solPaper">
        <div className="paperhead">
          <b>RECEIPT.PX</b>
          <span>{p.networks.length > 1 ? "MULTI-CHAIN" : "PORTFOLIO"}</span>
        </div>
        <div className="address">
          {slip.decor?.author ?? "UNVERIFIED / LOOKUP"}
        </div>
        <div className="dashed headline">
          <small>{p.networks.join(" · ").toUpperCase()}</small>
          <strong>
            {p.amount === null
              ? "••••"
              : p.amount.toLocaleString("en-US", {
                  maximumFractionDigits: 2,
                })}{" "}
            USDT
          </strong>
        </div>
        <Lines rows={p.tokens.map((x) => [x.label, x.pct + " %"])} />
        <div className="facts">
          {date(p.time)} · {p.status}
        </div>
        <div className="sealrow dashed">
          <div className="barcode" />
          <div className="stamp">{slip.decor?.rank?.label ?? p.status}</div>
        </div>
        <div className="qr">
          <QRCodeSVG size={88} marginSize={1} value={url} />
          <span>{url}</span>
        </div>
      </article>
    );
  return (
    <article className="paper full solPaper">
      <div className="paperhead">
        <b>RECEIPT.PX</b>
        <span>SOL / MAINNET</span>
      </div>
      <div className="address">
        <Avatar address={m.wallet} />
        {short(m.wallet)}
        <span>
          {m.verified
            ? t("ПОДПИСАНО", "SIWS VERIFIED")
            : t("ПУБЛИЧНЫЙ", "PUBLIC ADDRESS")}
        </span>
      </div>
      <div className="dashed headline">
        <small>{t("БАЛАНС SOL", "NATIVE SOL BALANCE")}</small>
        <strong
          style={{
            fontSize: amount.length > 16 ? 24 : amount.length > 11 ? 32 : 40,
          }}
        >
          {amount} SOL
        </strong>
        {!slip.hideUsd && q && (
          <span>≈ {usd((Number(m.lamports) / 1e9) * q.usd)}</span>
        )}
      </div>
      <Lines
        rows={[
          [t("Сеть", "Network"), "Solana Mainnet"],
          [t("Слот", "Slot"), String(m.slot)],
          [t("Статус", "Commitment"), "Confirmed"],
          ["Lamports", m.lamports ?? "••••"],
          ...(!slip.hideUsd && q
            ? [
                ["SOL / USD", usd(q.usd)],
                ["Jupiter V3", date(q.time).slice(11)],
              ]
            : []),
        ]}
      />
      <div className="facts">
        {date(m.time)} · Solana RPC
        <p>
          {t(
            "Снимок нативного SOL. Токены и стейкинг исключены.",
            "Native SOL at this slot. Excludes staked SOL, wrapped SOL and other tokens.",
          )}
        </p>
      </div>
      <div className="sealrow dashed">
        <div>
          <div className="barcode" />
          <small>{slip.slug}</small>
        </div>
        <div className="stamp">{slip.verdictStamp}</div>
      </div>
      <div className="qr">
        <QRCodeSVG size={88} marginSize={1} value={url} />
        <span>{url}</span>
      </div>
    </article>
  );
}
function PriceSlip() {
  const { t } = useApp(),
    q = useData<Market>("market", true),
    m = q.data;
  return (
    <PrinterUnit job={m ? "market" : "loading"} compact>
      <article className="paper preview spotPaper">
        <div className="paperhead">
          <b>RECEIPT.PX</b>
          <span>SOL / USD</span>
        </div>
        <div className="address">
          <span className="solmark">
            <i />
            <i />
            <i />
          </span>
          Solana Mainnet<span>JUPITER V3</span>
        </div>
        <div className="dashed headline">
          <small>{t("КУРС SOL", "SOL SPOT PRICE")}</small>
          <strong>{m ? usd(m.usd) : "—"}</strong>
        </div>
        <div className="coinArt" aria-hidden>
          <i />
          <svg viewBox="0 0 32 24" width="96" height="72">
            <path
              d="M8 0H24V2H28V6H30V18H28V22H24V24H8V22H4V18H2V6H4V2H8Z"
              fill="#175d3f"
            />
            <path
              d="M8 2H24V4H26V6H28V18H26V20H24V22H8V20H6V18H4V6H6V4H8Z"
              fill="#f6f4ec"
            />
            <path
              fill="#175d3f"
              d="M10 5H24V7H22V9H8V7H10ZM8 10H22V12H24V14H10V12H8ZM10 15H24V17H22V19H8V17H10Z"
            />
          </svg>
          <i />
        </div>
        <Lines
          rows={[
            [t("Изменение за 24ч", "24h change"), pct(m?.change ?? null, true)],
            [
              t("Блок", "Price block"),
              m?.block?.toLocaleString("en-US") ?? "—",
            ],
            [t("Получено", "Retrieved"), m ? date(m.time).slice(11) : "—"],
            [t("Режим", "Duel mode"), "SOL / USDT"],
          ]}
        />
        <div className="sealrow dashed">
          <div>
            <div className="barcode" />
            <small>PX · MULTI-CHAIN</small>
          </div>
          {q.error ? (
            <button className="link" onClick={() => q.refetch()}>
              {t("Повторить", "Retry")}
            </button>
          ) : (
            <div className="stamp">{m ? "SPOT" : "…"}</div>
          )}
        </div>
      </article>
    </PrinterUnit>
  );
}
export function WalletInput({
  value,
  set,
  label,
  required = true,
  multi = false,
}: {
  value: string;
  set: (v: string) => void;
  label: string;
  required?: boolean;
  multi?: boolean;
}) {
  const { t, me } = useApp();
  const mine = multi ? me?.walletAddress : me?.primarySolanaWallet;
  return (
    <div className="walletField">
      <Wallet />
      <input
        spellCheck={false}
        autoComplete="off"
        required={required}
        maxLength={100}
        value={value}
        onChange={(e) => set(e.target.value.trim())}
        aria-label={label}
        placeholder={label}
      />
      {mine && (
        <button type="button" onClick={() => set(mine)}>
          {t("Мой", "Mine")}
        </button>
      )}
    </div>
  );
}
export function Hero() {
  const { t, me, toast } = useApp(),
    [a, set] = useState(""),
    [busy, working] = useState(false),
    router = useRouter(),
    reduced = useReducedMotion();
  const cfg = useData<{ demo: boolean }>("chains");
  const print = async () => {
    const wallet = a || me?.walletAddress;
    if (!wallet) {
      router.push("/receipt");
      return;
    }
    working(true);
    try {
      const v = await api<BalanceSlip>("receipts/multi", {
        wallet,
        all: !!me && !a,
      });
      router.push("/r/" + v.slug);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      working(false);
    }
  };
  return (
    <section className="hero">
      <div className="wrap heroGrid">
        <div className="intro">
          <div className="eyebrow">
            <span className="solmark">
              <i />
              <i />
              <i />
            </span>
            {cfg.data?.demo ? "DEMO DATA" : "MULTI-CHAIN"}{" "}
            <span className="hair" />{" "}
            {t("ЖИВАЯ ДУЭЛЬ 1 НА 1", "LIVE WALLET DUELS")}
          </div>
          <h1>
            Band4Band
            <br />
            <em>{t("без границ.", "across chains.")}</em>
          </h1>
          <p>
            {t(
              "Пригласите друга на дуэль. Сравните баланс SOL или сумму всех подтверждённых активов в USDT за 30 секунд.",
              "Invite a friend to a 30-second duel. Compare your SOL balances or the USDT value of your verified portfolios.",
            )}
          </p>
          <div className="row startRow">
            <Link className="btn primary" href="/band4band">
              <Sword />
              {t("Начать дуэль", "Start Band4Band")}
            </Link>
            <Link className="btn" href="/band4band?join=1">
              {t("Войти по коду", "Join with code")}
              <ArrowRight />
            </Link>
          </div>
          <form
            className="quickPrint"
            onSubmit={(e) => {
              e.preventDefault();
              void print();
            }}
          >
            <WalletInput
              multi
              required={false}
              label={
                me
                  ? short(me.walletAddress)
                  : t("Публичный адрес", "Paste a wallet address")
              }
              value={a}
              set={set}
            />
            <button type="submit" disabled={busy}>
              <Printer />
              {busy ? t("Печать…", "Printing…") : t("Чек USDT", "Print USDT")}
            </button>
          </form>
          <Link className="link" href="/receipt">
            {t("Настройки чека", "Receipt options")}
            <ArrowRight />
          </Link>
        </div>
        <div className="stage">
          {!reduced && <Screen />}
          <span className="cross c1">+</span>
          <span className="cross c2">+</span>
          <PriceSlip />
        </div>
      </div>
    </section>
  );
}
