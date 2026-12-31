"use client";
import Link from "next/link";
import { useState, useDeferredValue } from "react";
import type { Board } from "@/lib/leaderboard";
import { useData, useApp } from "./shell";
import { Flag, Tabs } from "./ui/pixel";
import { State } from "./ui";
const tabs = [
  "balance",
  "roi",
  "stakes",
  "elo",
  "squads",
  "countries",
] as const;
export function Leaders({ initial }: { initial: string }) {
  const { t } = useApp();
  const [tab, choose] = useState<(typeof tabs)[number]>("balance"),
    [family, setFamily] = useState("ALL"),
    [period, time] = useState("All"),
    [network, chain] = useState("SANDBOX"),
    [min, setMin] = useState("10"),
    [size, setSize] = useState("25"),
    [page, go] = useState(1),
    [region, filter] = useState(initial),
    [verified, check] = useState(true),
    [open, only] = useState(false),
    [term, type] = useState("");
  const args = new URLSearchParams({
    tab,
    family,
    period,
    network,
    min,
    size,
    search: useDeferredValue(term),
    country: region,
    verified: verified ? "1" : "0",
    open: open ? "1" : "0",
    ...(page ? { page: String(page) } : { around: "1" }),
  });
  const q = useData<Board>("leaderboard?" + args, true),
    d = q.data;
  const labels = {
    balance: "USDT",
    roi: "ROI %",
    stakes: "Band4Band",
    elo: "ELO",
    squads: t("Сквады", "Squads"),
    countries: t("Страны", "Countries"),
  };
  function row(r: Board["rows"][number]) {
    const content = (
      <>
        <b>#{r.rank}</b>
        <strong>
          {r.country && <Flag country={r.country} />} {r.name}{" "}
          {r.verified && tab !== "countries" && tab !== "squads" ? "✓" : ""}
        </strong>
        <div>
          {r.value.toLocaleString("en-US", { maximumFractionDigits: 3 })}
          <small>{r.detail}</small>
        </div>
      </>
    );
    const cls = "boardLine" + (r.mine ? " yours" : "");
    return r.href ? (
      <Link key={r.href} className={cls} href={r.href}>
        {content}
      </Link>
    ) : (
      <button
        className={cls}
        key={r.name}
        onClick={() => {
          filter(r.name);
          choose("balance");
          go(1);
        }}
      >
        {content}
      </button>
    );
  }
  return (
    <main className="wrap page stack">
      <div className="between boardHeading">
        <h1>{t("Рейтинг", "Leaderboard")}</h1>
        <small>RECEIPT.PX / {d?.total ?? "—"}</small>
      </div>
      {tab === "balance" && (
        <select
          aria-label="Chain family"
          value={family}
          onChange={(e) => {
            setFamily(e.target.value);
            go(1);
          }}
        >
          {["ALL", "SOLANA", "EVM", "TON", "TRON", "BITCOIN"].map((f) => (
            <option key={f} value={f}>
              {f === "ALL" ? t("Все сети", "All networks") : f}
            </option>
          ))}
        </select>
      )}
      <Tabs
        items={tabs}
        value={tab}
        label={(v) => labels[v]}
        set={(v) => {
          choose(v);
          go(1);
          filter("");
        }}
      />
      <section className="box stack" onChange={() => go(1)}>
        <div className="row">
          <input
            aria-label="Search"
            placeholder="@username / [TAG]"
            value={term}
            maxLength={48}
            onChange={(e) => type(e.target.value)}
          />
          {tab !== "elo" && (
            <select
              aria-label="Period"
              value={period}
              onChange={(e) => time(e.target.value)}
            >
              {["24h", "7d", "30d", "All"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          )}
          {tab === "stakes" && (
            <select
              value={network}
              aria-label="Network"
              onChange={(e) => chain(e.target.value)}
            >
              {["SANDBOX", "DEVNET", "MAINNET"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          )}
          {tab === "roi" && (
            <select
              aria-label="Trades"
              value={min}
              onChange={(e) => setMin(e.target.value)}
            >
              {[10, 50, 100].map((v) => (
                <option key={v} value={v}>
                  {v}+ trades
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Page size"
            value={size}
            onChange={(e) => setSize(e.target.value)}
          >
            <option>25</option>
            <option>50</option>
          </select>
        </div>
        <div className="row">
          <label>
            <input
              type="checkbox"
              checked={verified}
              onChange={(e) => check(e.target.checked)}
            />{" "}
            Verified
          </label>
          <label>
            <input
              type="checkbox"
              checked={open}
              onChange={(e) => only(e.target.checked)}
            />{" "}
            {t("Открытые ставки", "Open matches")}
          </label>
          {region && (
            <button
              onClick={() => {
                filter("");
                go(1);
              }}
            >
              {region} ×
            </button>
          )}
        </div>
        {["balance", "countries", "squads"].includes(tab) && (
          <small>
            {t(
              "Публичные оценки портфелей за последние 24 часа. XP и победы за всё время.",
              "Public portfolio valuations from the last 24 hours. XP and wins are lifetime totals.",
            )}
          </small>
        )}
      </section>
      <div className="stack boardResults">
        <State
          error={q.error}
          loading={q.isLoading}
          retry={q.refetch}
          empty={
            d && !d.rows.length
              ? t(
                  "Пока нет подходящих результатов.",
                  "No eligible results yet.",
                )
              : ""
          }
        />
        {d && (
          <>
            <div className="boardTable">{d.rows.map(row)}</div>
            {d.mine && (
              <div className="myPlace">
                {row(d.mine)}
                <button onClick={() => go(0)}>
                  {t("Показать моё место", "Show around me")}
                </button>
              </div>
            )}
            <div className="between">
              <button disabled={d.page <= 1} onClick={() => go(d.page - 1)}>
                ←
              </button>
              <span>
                {d.page} / {d.pages}
              </span>
              <button
                disabled={d.page >= d.pages}
                onClick={() => go(d.page + 1)}
              >
                →
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
