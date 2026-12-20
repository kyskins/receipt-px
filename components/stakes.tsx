"use client";
import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TestTokens } from "./test-tokens";
import { api, useApp, useAction } from "./shell";
import { State } from "./ui";
import { Tabs } from "./ui/pixel";
import { amounts, modes, type Action } from "@/lib/stakes/settings";
import type { Transaction } from "@solana/web3.js";

type Match = {
  id: string;
  slug: string;
  mode: string;
  creator: string | null;
  opponent: string | null;
  network: string;
  status: string;
  amount: string;
  fee: number;
  outcome: string | null;
  reason: string | null;
  min: number | null;
  max: number | null;
  joinDeadline: string;
  resolveDeadline: string;
  endsAt: string | null;
  actions: Action[];
  join: boolean;
  recent: string[];
};
type Lobby = {
  network: string;
  feeBps: number;
  paused: boolean;
  credits: number;
  devnetMint: string | null;
  faucetEnabled: boolean;
  minStake: number;
  maxStake: number;
  matches: Match[];
};
type Phantom = {
  connect: () => Promise<{ publicKey: { toString: () => string } }>;
  signAndSendTransaction: (tx: Transaction) => Promise<{ signature: string }>;
};
async function sendDevnet(m: Match, action: Action) {
  const base = "stakes/" + m.id + "/",
    key = "receipt-px:" + base + action;
  let txSignature = sessionStorage.getItem(key);
  if (!txSignature) {
    const prepared = await api<{ transaction: string; wallet: string }>(
      base + "prepare",
      { action },
    );
    txSignature = await phantomDevnet(prepared);
    sessionStorage.setItem(key, txSignature);
  }
  for (let i = 0; i < 8; i++) {
    try {
      await api(base + "verify-tx", { action, txSignature });
      sessionStorage.removeItem(key);
      return;
    } catch (e) {
      if (i === 7 || !(e instanceof Error) || e.message !== "TX_NOT_CONFIRMED")
        throw e;
      await new Promise((resolve) => setTimeout(resolve, 1800));
    }
  }
}
const names: Record<Action, [string, string]> = {
  CREATOR: ["Внести депозит", "Deposit"],
  OPPONENT: ["Внести депозит", "Deposit"],
  CANCEL: ["Отменить", "Cancel entry"],
  CLAIM_CREATOR: ["Забрать выплату", "Claim payout"],
  CLAIM_OPPONENT: ["Забрать выплату", "Claim payout"],
  CLAIM_TREASURY: ["Забрать комиссию", "Claim fee"],
  TIMEOUT_REFUND: ["Запросить возврат", "Trigger refund"],
  RESOLVE: ["Итог", "Resolve"],
};
export function VerifiedBalance() {
  const { t, me } = useApp();
  const v = useQuery({
    queryKey: ["valuation", me?.id],
    queryFn: () =>
      api<{
        at: string;
        totalVerifiedUsdt: number;
        usdtUsd: number;
        estimated: boolean;
        addresses: string[];
        excludedTokens: { mint: string; reason: string }[];
      }>("valuation"),
    enabled: !!me && !me.viewAs,
    staleTime: 60000,
    retry: false,
  });
  const { busy, run } = useAction();
  if (!me || me.viewAs) return null;
  const d = v.data;
  return (
    <section className="box stack">
      <div className="between">
        <small>VERIFIED / SOLANA</small>
        <button
          disabled={busy || v.isFetching}
          onClick={() => void run("valuation/refresh", {})}
        >
          {t("Обновить", "Refresh")} · 60s
        </button>
      </div>
      <State loading={v.isLoading} error={v.error} retry={v.refetch} />
      {d && (
        <>
          <strong className="pxNumber">
            {d.totalVerifiedUsdt.toLocaleString("en-US", {
              maximumFractionDigits: 2,
            })}{" "}
            USDT {d.estimated ? "est." : ""}
          </strong>
          <small>
            {d.addresses.length} × SOLANA · USDT/USD {d.usdtUsd.toFixed(4)} ·{" "}
            {new Date(d.at).toLocaleTimeString()}
          </small>
          {!!d.excludedTokens.length && (
            <details>
              <summary>
                {t("Не учтено", "Excluded")} · {d.excludedTokens.length}
              </summary>
              {d.excludedTokens.map((v, i) => (
                <p key={i}>
                  {v.mint} · {v.reason}
                </p>
              ))}
            </details>
          )}
        </>
      )}
      <p>
        {t(
          "Проверена сеть Solana (SOL + SPL/Token-2022). Биржи и другие сети в эту сумму не входят.",
          "Solana only (SOL + SPL/Token-2022). Exchanges and other networks are excluded.",
        )}
      </p>
    </section>
  );
}
export function Stakes({
  invite = "",
  slug,
}: {
  invite?: string;
  slug?: string;
}) {
  const { me, t, link, login } = useApp(),
    client = useQueryClient(),
    { busy, run } = useAction();
  const [mode, choose] = useState<(typeof modes)[number]>("STACK_BRACKET"),
    [stake, set] = useState(20),
    [confirm, agree] = useState(false),
    [pending, wait] = useState(false),
    [error, fail] = useState<Error | null>(null);
  const q = useQuery({
    queryKey: ["stakes", me?.id],
    queryFn: () => api<Lobby>("stakes"),
    enabled: !!me,
    refetchInterval: 4000,
    retry: false,
  });
  const d = q.data,
    rows = d?.matches.filter((m) => !slug || m.slug === slug) ?? [];
  async function execute(m: Match, action: Action) {
    if (m.network === "SANDBOX")
      return run("stakes/" + m.id + "/claim", { action });
    wait(true);
    fail(null);
    try {
      await sendDevnet(m, action);
      void client.invalidateQueries({ queryKey: ["devnet-grant", me?.id] });
      await q.refetch();
    } catch (e) {
      fail(e as Error);
    } finally {
      wait(false);
    }
  }
  if (slug && !rows.length) return null;
  const content = (
    <>
      {!slug && (
        <>
          <div className="between">
            <h1>Band4Band / Stakes</h1>
            <Link className="btn" href="/watch">
              Watch ↗
            </Link>
          </div>
          <p>
            {d?.network === "DEVNET"
              ? t(
                  "Имена игроков и результат видны на арене. В Phantom выберите Solana Devnet. Для взноса нужны тестовые SPL-токены, для комиссий — тестовые SOL.",
                  "Player names and results are public. Select Solana Devnet in Phantom. Entries use test SPL tokens. Network fees use Devnet SOL.",
                )
              : t(
                  "Соперники и исход видны на арене. Тестовые кредиты нельзя обменять или вывести.",
                  "Player names and results are public. Test credits have no cash value and cannot be withdrawn.",
                )}
          </p>
          {!me ? (
            <button className="primary" onClick={login}>
              {t("Подключить кошелёк", "Connect wallet")}
            </button>
          ) : (
            <div className="row">
              {d && (
                <span className="tag">
                  {d.network}
                  {d.network === "SANDBOX" && ` · ${d.credits} TEST`}
                </span>
              )}
              {d?.devnetMint && (
                <a
                  className="btn"
                  href={`https://explorer.solana.com/address/${d.devnetMint}?cluster=devnet`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t("Тестовый токен", "Test token")} ↗
                </a>
              )}
              <button onClick={link}>
                + {t("Ещё кошелёк", "Link wallet")}
              </button>
            </div>
          )}
          {me && d?.network === "DEVNET" && d.devnetMint && d.faucetEnabled && (
            <TestTokens
              key={me.walletAddress}
              wallet={me.walletAddress}
              mint={d.devnetMint}
            />
          )}
          <State loading={q.isLoading} error={q.error} retry={q.refetch} />
          {d && (
            <div className="split tight">
              <form
                className="box stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const bound = (key: string) =>
                    mode === "STACK_BRACKET" && f.get(key)
                      ? Number(f.get(key))
                      : undefined;
                  void run(
                    "stakes",
                    {
                      mode,
                      stake,
                      min: bound("min"),
                      max: bound("max"),
                      invite:
                        String(f.get("invite")).trim().replace(/^@/, "") ||
                        undefined,
                      confirm,
                    },
                    () => agree(false),
                  );
                }}
              >
                <Tabs
                  items={modes}
                  value={mode}
                  set={choose}
                  label={(x) =>
                    x === "ROI_DUEL" ? "ROI · 60s" : "Stack · 30s"
                  }
                />
                <p>
                  {mode === "ROI_DUEL"
                    ? t(
                        "Доходность по Modified Dietz. Спорные потоки проверяются вручную.",
                        "Modified Dietz return. Suspicious transfers go to review.",
                      )
                    : t(
                        "Сравниваем проверенный баланс в USDT на момент входа второго игрока.",
                        "Verified USDT at the second player's entry decides the winner.",
                      )}
                </p>
                <div className="row">
                  {amounts.map((x) => (
                    <button
                      type="button"
                      key={x}
                      aria-pressed={x === stake}
                      disabled={x < d.minStake || x > d.maxStake}
                      onClick={() => set(x)}
                    >
                      {x}
                    </button>
                  ))}
                  <small>
                    {d.network === "SANDBOX" ? "TEST" : "TEST SPL"} ·{" "}
                    {d.feeBps / 100}% fee
                  </small>
                </div>
                {mode === "STACK_BRACKET" && (
                  <div className="split tight">
                    {["min", "max"].map((k) => (
                      <label key={k}>
                        {k} USDT
                        <input
                          name={k}
                          type="number"
                          step="any"
                          min="0"
                          placeholder="Open"
                        />
                      </label>
                    ))}
                  </div>
                )}
                <label>
                  {t("Соперник или открытый вызов", "Opponent or open entry")}
                  <input
                    name="invite"
                    defaultValue={invite}
                    placeholder="@username"
                    maxLength={21}
                  />
                </label>
                <button
                  className="primary"
                  disabled={
                    busy ||
                    !confirm ||
                    d.paused ||
                    stake < d.minStake ||
                    stake > d.maxStake
                  }
                >
                  {d.paused ? "Paused" : t("Создать вызов", "Create match")}
                </button>
              </form>
              <div className="stack">
                <VerifiedBalance />
                <label className="box">
                  <input
                    type="checkbox"
                    checked={confirm}
                    onChange={(e) => agree(e.target.checked)}
                  />{" "}
                  {t(
                    "Мне есть 18 лет. Принимаю правила выбранного матча и публикацию результата. При ничьей оба игрока забирают свой взнос.",
                    "I am 18+ and accept the match rules and public result. A draw returns both entries.",
                  )}
                </label>
              </div>
            </div>
          )}
        </>
      )}
      <State error={error} />
      {rows.map((m) => (
        <article key={m.id} className="box stack">
          <div className="between">
            <strong>
              {m.creator || "Player A"} / {m.opponent || "—"}
            </strong>
            <span className="tag">
              {m.status} · {m.network}
            </span>
          </div>
          <div className="mono">
            {m.mode} · {m.amount} × 2 · {m.fee / 100}% fee {m.outcome}{" "}
            {m.reason}
          </div>
          {m.mode === "STACK_BRACKET" && (
            <small>
              {m.min ?? 0} — {m.max ?? "∞"} USDT
            </small>
          )}
          <small>
            {t("Вход до", "Join by")}{" "}
            {new Date(m.joinDeadline).toLocaleString()} ·{" "}
            {t("Возврат после", "Refund after")}{" "}
            {new Date(m.resolveDeadline).toLocaleString()}
          </small>
          {m.recent.some((r) => r !== "OK") && (
            <p>
              {t("Поступления за 2 часа", "Inflows over 2h")} ·{" "}
              {m.recent.join(" / ")}
            </p>
          )}
          {m.network === "DEVNET" && (
            <p>
              Phantom · Solana Devnet · Confirm transaction. Retry verifies the
              saved signature.
            </p>
          )}
          <div className="row">
            {m.join && !slug && (
              <button
                className="primary"
                disabled={!confirm || busy}
                onClick={() =>
                  void run("stakes/" + m.id + "/join", { confirm }, () =>
                    agree(false),
                  )
                }
              >
                {t("Войти за", "Join for")} {m.amount}
              </button>
            )}
            {m.actions.map((a) => (
              <button
                key={a}
                disabled={busy || pending}
                onClick={() => void execute(m, a)}
              >
                {t(...names[a])}
                {m.network === "DEVNET" ? " · Phantom" : ""}
              </button>
            ))}
            {m.endsAt && !slug && (
              <Link className="btn" href={"/b4b/" + m.slug}>
                Arena ↗
              </Link>
            )}
          </div>
        </article>
      ))}
      {d && !rows.length && <p>{t("Вызовов пока нет.", "No matches yet.")}</p>}
    </>
  );
  return slug ? (
    <section className="stack">{content}</section>
  ) : (
    <main className="wrap page stack">{content}</main>
  );
}

export async function phantomDevnet(prepared: {
  transaction: string;
  wallet: string;
}) {
  const wallet = (window as unknown as { phantom?: { solana?: Phantom } })
    .phantom?.solana;
  if (!wallet)
    throw Error("Open this page in Phantom and select Solana Devnet");
  const signer = await wallet.connect();
  if (signer.publicKey.toString() !== prepared.wallet)
    throw Error("Select the primary account in Phantom");
  const [{ Transaction }, { Buffer }] = await Promise.all([
    import("@solana/web3.js"),
    import("buffer"),
  ]);
  const tx = Transaction.from(Buffer.from(prepared.transaction, "base64"));
  if (tx.feePayer?.toBase58() !== prepared.wallet)
    throw Error("Unexpected fee payer");
  return (await wallet.signAndSendTransaction(tx)).signature;
}
