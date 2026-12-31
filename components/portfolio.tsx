"use client";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, CopyText, useApp, useAction, useData } from "./shell";
import { State } from "./ui";
import type { Chain, Holding, Portfolio } from "@/lib/portfolio";
import { usd } from "@/lib/model";

type WalletList = {
  all: import("@/lib/profile").Profile["linkedWallets"];
  ethereum: { address: string }[];
  extra: Holding[];
  max: number;
};
export function AddAddress({ verify = false }: { verify?: boolean }) {
  const { t, toast } = useApp(),
    client = useQueryClient();
  const [chain, setChain] = useState<Chain>("BTC"),
    [value, setValue] = useState(""),
    [proof, setProof] = useState<{ message: string; nonce: string }>(),
    [signature, setSignature] = useState(""),
    [error, fail] = useState(""),
    [busy, setBusy] = useState(false);
  const address = value.trim();
  return (
    <details className="portfolioAdd">
      <summary>
        {verify
          ? t("Подтвердить адрес Bitcoin", "Verify Bitcoin ownership")
          : t(
              "Добавить для наблюдения · Exodus, Ledger…",
              "Watch address · Exodus, Ledger…",
            )}
      </summary>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          fail("");
          try {
            if (verify && !proof) {
              const data = await api<{ message: string; nonce: string }>(
                "wallets/bitcoin/nonce",
                { address },
              );
              setProof(data);
              return;
            }
            if (verify && proof)
              await api("wallets/bitcoin/verify", {
                address,
                nonce: proof.nonce,
                signature: signature.trim(),
              });
            else await api("wallets/watch/add", { chain, address });
            setProof(undefined);
            setSignature("");
            setValue("");
            await client.invalidateQueries({ queryKey: ["wallets"] });
            void client.invalidateQueries({ queryKey: ["wallets/portfolio"] });
            toast(
              verify
                ? t("Bitcoin подтверждён", "Bitcoin verified")
                : t("Адрес добавлен", "Address added"),
            );
          } catch (err) {
            fail((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>
          {verify
            ? t(
                "Скопируйте сообщение в функцию подписи кошелька. Нужна подпись BIP-322 Simple или BIP-137 в Base64 в течение 5 минут.",
                "Use Sign message in your Bitcoin wallet. Return a BIP-322 Simple or BIP-137 signature in Base64 within 5 minutes.",
              )
            : t(
                "Скопируйте публичный адрес получения. Баланс виден только вам. Для Bitcoin добавляйте каждый адрес отдельно.",
                "Paste a public receive address. Only you can see this balance. Add each Bitcoin address separately.",
              )}
        </p>
        {!verify && (
          <select
            aria-label={t("Сеть", "Network")}
            disabled={busy}
            value={chain}
            onChange={(e) => setChain(e.target.value as Chain)}
          >
            <option value="BTC">Bitcoin</option>
            <option value="ETH">EVM</option>
            <option value="SOL">Solana</option>
          </select>
        )}
        <input
          required
          autoComplete="off"
          spellCheck={false}
          maxLength={90}
          disabled={busy || !!proof}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={chain + " · " + t("Публичный адрес", "Public address")}
          aria-label={t("Публичный адрес", "Public address")}
        />
        {proof && (
          <>
            <pre>{proof.message}</pre>
            <CopyText
              text={proof.message}
              label={t("Скопировать сообщение", "Copy message")}
            />
            <input
              required
              autoComplete="off"
              spellCheck={false}
              maxLength={512}
              placeholder="Base64"
              aria-label="Signature"
              value={signature}
              onChange={(e) => setSignature(e.target.value)}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setProof(undefined);
                setSignature("");
                fail("");
              }}
            >
              {t("Начать заново", "Start over")}
            </button>
          </>
        )}
        <small>
          {t(
            "Никогда не вводите seed-фразу или приватный ключ.",
            "Never enter a seed phrase or private key.",
          )}
        </small>
        {error && (
          <p className="loss" role="alert">
            {error}
          </p>
        )}
        <button disabled={busy || !address || (!!proof && !signature)}>
          {busy
            ? "…"
            : verify
              ? proof
                ? t("Проверить подпись", "Verify signature")
                : t("Получить сообщение", "Get message")
              : t("Наблюдать", "Watch address")}
        </button>
      </form>
    </details>
  );
}
export function PortfolioPanel() {
  const { me, t, link } = useApp(),
    { busy, run } = useAction();
  const [remove, ask] = useState("");
  const wallets = useData<WalletList>("wallets"),
    q = useData<Portfolio>("wallets/portfolio", true);
  const data = wallets.data,
    p = q.data,
    locked = busy || !!me?.viewAs;
  const rows: Holding[] = data
    ? [
        ...[...data.all]
          .sort((a, b) => a.chainFamily.localeCompare(b.chainFamily))
          .map((k) => ({
            address: k.walletAddress,
            verified: true,
            chain: (
              {
                SOLANA: "SOL",
                EVM: "ETH",
                BITCOIN: "BTC",
                TRON: "TRON",
                TON: "TON",
                SUI: "SUI",
              } as const
            )[k.chainFamily],
          })),
        ...data.extra.filter((a) => !a.verified),
      ]
    : [];
  const verified = rows.filter((x) => x.verified),
    watch = rows.filter((x) => !x.verified);
  function row({ chain, address, verified }: Holding) {
    const id = chain + address;
    const k = verified
      ? data?.all.find((k) => k.walletAddress === address)
      : undefined;
    const v = p?.rows.find(
      (r) =>
        r.chain === chain && r.address === address && r.verified === verified,
    );
    const endpoint = !verified
      ? "wallets/watch/unlink"
      : chain === "BTC"
        ? "wallets/bitcoin/unlink"
        : "wallets/ethereum/unlink";
    return (
      <article key={id} className="portfolioRow">
        <div className="between">
          <small>
            {k?.chainFamily ?? chain} {k?.isPrimary ? " / PRIMARY" : ""}
          </small>
          <strong>{usd(v?.usd)}</strong>
        </div>
        <div className="between">
          <CopyText text={k?.displayAddress ?? address} />
          <div className="row">
            {k?.loginEnabled && !k.isPrimary && (
              <button
                disabled={locked}
                onClick={() =>
                  run("wallets", { op: "primary", walletAddress: address })
                }
              >
                {t("Основной", "Set primary")}
              </button>
            )}
            {(!k || (data?.all.length ?? 0) > 1) && (
              <button
                disabled={locked}
                onClick={() => {
                  if (remove !== id) return ask(id);
                  if (k)
                    void run(
                      "wallets",
                      { op: "unlink", walletAddress: address },
                      () => location.reload(),
                    );
                  else
                    void run(
                      endpoint,
                      verified ? { address } : { address, chain },
                      () => ask(""),
                    );
                }}
              >
                {remove === id
                  ? t("Подтвердить", "Confirm")
                  : verified
                    ? t("Отвязать", "Unlink")
                    : t("Убрать", "Remove")}
              </button>
            )}
          </div>
        </div>
        {k && (
          <>
            <div className="netChips">
              <span>VERIFIED</span>
              {k.enabledNetworks.map((n) => (
                <span key={n}>{n}</span>
              ))}
            </div>
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                void run("wallets", {
                  op: "rename",
                  walletAddress: address,
                  label: new FormData(e.currentTarget).get("label"),
                });
              }}
            >
              <input
                name="label"
                maxLength={32}
                aria-label="Wallet label"
                placeholder="Main / Cold / Degen"
                defaultValue={k.label ?? ""}
              />
              <button disabled={locked}>{t("Сохранить", "Save")}</button>
            </form>
            {!k.loginEnabled && (
              <button disabled={locked} onClick={link}>
                {t("Подтвердить для входа", "Sign again to enable login")}
              </button>
            )}
          </>
        )}
        {v?.incomplete && (
          <small className="loss">
            {t("Данные неполные", "Incomplete data")}
          </small>
        )}
        {v && (
          <details>
            <summary>
              {v.assets[0]?.id === chain
                ? v.assets[0].amount.toLocaleString("en-US", {
                    maximumFractionDigits: 12,
                  }) +
                  " " +
                  chain
                : t("Активы", "Assets")}{" "}
              {v.assets.length > 1 ? " +" + (v.assets.length - 1) : ""}
            </summary>
            <code>{address}</code>
            {v.assets.map((a) => (
              <div className="between mono" key={a.id}>
                <span>
                  {a.amount.toLocaleString("en-US", {
                    maximumSignificantDigits: 10,
                  })}{" "}
                  <bdi>{a.symbol}</bdi>{" "}
                  {a.id !== chain && (
                    <small title={a.id}>{a.id.split("/")[0]}</small>
                  )}
                </span>
                <span>
                  {a.usd === null ? t("Вне суммы", "Excluded") : usd(a.usd)}
                </span>
              </div>
            ))}
          </details>
        )}
      </article>
    );
  }
  return (
    <section className="box stack portfolio">
      <div className="between">
        <h2>{t("Портфель", "Portfolio")}</h2>
        <small>
          {p?.demo ? "DEMO DATA · " : ""}
          {verified.length} / {data?.max ?? "…"} · VERIFIED
        </small>
      </div>
      <div className="between">
        <strong className="bigMono lime">
          {p?.limitedUsd != null ? "≈ " : ""}
          {usd(p?.usd ?? p?.limitedUsd)}
        </strong>
        <small>
          {q.isFetching
            ? t("Обновляем…", "Updating…")
            : p
              ? p.time.slice(11, 19) + " UTC"
              : "—"}
        </small>
      </div>
      <State
        loading={wallets.isLoading || q.isLoading}
        error={wallets.error || q.error}
        retry={() => {
          void q.refetch();
          void wallets.refetch();
        }}
      />
      {p?.limitedUsd != null && (
        <p role="status">
          {t(
            "Частичная сумма по всем кошелькам. В EVM учтены нативные монеты и стейблкоины из проверенного списка. Для дуэлей в USD нужна полная оценка.",
            "Partial total across all wallets. EVM coverage includes native coins and listed stablecoins. USD matches require a full valuation.",
          )}
        </p>
      )}
      {p?.usd === null && p.limitedUsd == null && !p.demo && (
        <p role="status">
          {t(
            "Не все данные доступны. Повторим автоматически.",
            "Some balances or prices are unavailable. Retrying automatically.",
          )}
        </p>
      )}
      <button className="primary" onClick={link} disabled={locked}>
        + {t("Привязать кошелёк", "Link another wallet")}
      </button>
      <div className="portfolioList">{verified.map(row)}</div>
      {!me?.viewAs && <AddAddress verify />}
      <details>
        <summary>{t("Что входит в сумму", "Included assets")}</summary>
        <p>
          {t(
            "Только проверенные адреса. Биржи, NFT и наблюдаемые адреса исключены. Публичные адреса передаются индексаторам сетей.",
            "Verified addresses only. Exchanges, NFTs and watched addresses are excluded. Network providers receive public addresses.",
          )}
        </p>
      </details>
      <div className="between">
        <small>{t("НАБЛЮДЕНИЕ · ПРИВАТНО", "WATCH ONLY · PRIVATE")}</small>
        <strong>{usd(p?.watchUsd)}</strong>
      </div>
      {!!watch.length && <div className="portfolioList">{watch.map(row)}</div>}
      {!me?.viewAs && <AddAddress />}
    </section>
  );
}
