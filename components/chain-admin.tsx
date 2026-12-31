"use client";
import { useApp, useAction, useData } from "./shell";
import { State } from "./ui";
import type { FormEvent } from "react";
type Data = {
  chains: {
    id: string;
    name: string;
    chainFamily: string;
    nativeSymbol: string;
    chainIdNumeric?: number;
    isEnabled: boolean;
    supportsAuth: boolean;
    supportsValuation: boolean;
    sortOrder: number;
    cacheTtlSec: number;
    minPoolLiquidityUsd: string;
    stakeMinLiquidityUsd: string;
    stables: {
      symbol: string;
      decimals: number;
      contractOrMint: string;
      isVerified: boolean;
    }[];
  }[];
  assets: {
    chainId: string;
    contractOrMint: string;
    symbol: string;
    status: string;
  }[];
  status: Record<string, { calls: number; hits: number; status: string }>;
  cex: boolean;
  demo: boolean;
};
export function ChainAdmin({ assets }: { assets: boolean }) {
  const { me } = useApp(),
    { busy, run } = useAction(),
    path = assets ? "admin/assets" : "admin/chains",
    q = useData<Data>(path);
  const d = q.data;
  if (!d)
    return <State loading={q.isLoading} error={q.error} retry={q.refetch} />;
  const submit = (op: string) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const fields: Record<string, unknown> = Object.fromEntries(f);
    if (op === "configure")
      for (const k of ["isEnabled", "supportsAuth", "supportsValuation"])
        fields[k] = f.has(k);
    if (op === "stable") fields.isVerified = f.has("isVerified");
    if (!fields.address) delete fields.address;
    void run(path, { op, ...fields });
  };
  const reason = (
    <>
      <input
        required
        name="reason"
        minLength={3}
        maxLength={200}
        placeholder="Audit reason"
        aria-label="Audit reason"
      />
      <button className="primary" disabled={busy || !!me?.viewAs}>
        Apply
      </button>
    </>
  );
  const select = (
    <select aria-label="Network" name="id">
      {d.chains.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
  return (
    <div className="stack chainAdmin">
      <small>
        PRICE FEED /{" "}
        {d.demo ? "MOCK" : (d.status.prices?.status ?? "NOT CHECKED")} · CEX /{" "}
        {d.cex ? "INTERFACE ONLY" : "OFF"}
      </small>
      {!assets && (
        <>
          <form className="box stack" onSubmit={submit("evm")}>
            <b>Add EVM network</b>
            <small>
              First map the network ID to a trusted HTTPS RPC in the server
              configuration.
            </small>
            <div className="row">
              <input name="id" placeholder="Network ID" required />
              <input name="name" placeholder="Name" required />
              <input
                type="number"
                min={1}
                name="chainIdNumeric"
                placeholder="Chain ID"
                required
              />
              <select name="nativeSymbol">
                {["ETH", "BNB", "POL", "AVAX"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
            {reason}
          </form>
          <form className="box row" onSubmit={submit("clear")}>
            <b>Clear valuation cache</b>
            {select}
            <input name="address" placeholder="Address or entire network" />
            {reason}
          </form>
          {d.chains.map((c) => {
            const stat = d.status[c.id];
            return (
              <details key={c.id} className="box">
                <summary>
                  {c.name} /{" "}
                  {c.isEnabled
                    ? d.demo
                      ? "MOCK"
                      : (stat?.status ?? "NOT CHECKED")
                    : "OFF"}{" "}
                  · CACHE{" "}
                  {stat?.calls
                    ? Math.round((100 * stat.hits) / stat.calls) + "%"
                    : "—"}
                </summary>
                <form className="stack" onSubmit={submit("configure")}>
                  <input type="hidden" name="id" value={c.id} />
                  <div className="row">
                    {(
                      [
                        "isEnabled",
                        "supportsAuth",
                        "supportsValuation",
                      ] as const
                    ).map((k, i) => (
                      <label key={k}>
                        <input type="checkbox" name={k} defaultChecked={c[k]} />{" "}
                        {["Network enabled", "Sign-in", "Valuation"][i]}
                      </label>
                    ))}
                  </div>
                  <div className="row">
                    {(
                      [
                        "sortOrder",
                        "cacheTtlSec",
                        "minPoolLiquidityUsd",
                        "stakeMinLiquidityUsd",
                      ] as const
                    ).map((k, i) => (
                      <label key={k}>
                        {
                          [
                            "Order",
                            "TTL (s)",
                            "Liquidity ($)",
                            "Stake liquidity ($)",
                          ][i]
                        }
                        <input
                          name={k}
                          type="number"
                          step={i > 1 ? "0.01" : "1"}
                          required
                          defaultValue={c[k]}
                        />
                      </label>
                    ))}
                  </div>
                  {reason}
                </form>
                {c.stables.map((s) => (
                  <p key={s.contractOrMint}>
                    {s.symbol} · {s.decimals} · {s.isVerified ? "ON" : "OFF"}{" "}
                    <code>{s.contractOrMint}</code>
                  </p>
                ))}
              </details>
            );
          })}
        </>
      )}
      <form
        className="box stack"
        onSubmit={submit(assets ? "moderate" : "stable")}
      >
        <b>
          {assets ? "Token moderation" : "Canonical stablecoin · add or update"}
        </b>
        {select}
        <input required name="address" placeholder="Exact contract / mint" />
        {assets ? (
          <>
            <input name="symbol" placeholder="Symbol" required />
            <select name="status">
              <option>FLAGGED</option>
              <option>HIDDEN</option>
              <option>VERIFIED</option>
            </select>
          </>
        ) : (
          <>
            <select name="symbol">
              <option>USDT</option>
              <option>USDC</option>
              <option>DAI</option>
            </select>
            <label>
              Decimals{" "}
              <input name="decimals" type="number" required defaultValue="6" />
            </label>
            <label>
              <input type="checkbox" name="isVerified" /> Count as canonical
            </label>
          </>
        )}
        {reason}
      </form>
      {assets &&
        d.assets.map((a) => (
          <div key={a.chainId + a.contractOrMint} className="box">
            {a.chainId} · {a.symbol} · {a.status}{" "}
            <code>{a.contractOrMint}</code>
          </div>
        ))}
    </div>
  );
}
