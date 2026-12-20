"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { phantomDevnet } from "./stakes";
import { api, useAction, useApp, useData } from "./shell";
import { State } from "./ui";
import type { staffData } from "@/lib/arena-admin";
import type { Rules } from "@/lib/stakes/settings";
type Data = Awaited<ReturnType<typeof staffData>>;
export function ArenaAdmin({ page, level }: { page: string; level: number }) {
  const path = "admin/" + page,
    q = useData<Data>(path),
    { run, busy } = useAction(),
    { t, toast } = useApp(),
    router = useRouter();
  const [reason, set] = useState(""),
    [username, user] = useState("");
  const [syncing, sync] = useState(false);
  async function applyDevnet(
    control: "paused" | "mintEnabled",
    enabled: boolean,
  ) {
    const route = "admin/stakes/devnet",
      cmd = { reason, control, enabled },
      key = route + control + enabled;
    sync(true);
    try {
      let signature = sessionStorage.getItem(key);
      if (!signature) {
        const prepared = await api<{ wallet: string; transaction: string }>(
          route,
          cmd,
        );
        signature = await phantomDevnet(prepared);
        sessionStorage.setItem(key, signature);
      }
      for (let i = 0; i < 7; i++) {
        try {
          await api(route, { ...cmd, signature });
          sessionStorage.removeItem(key);
          toast("Confirmed · Devnet");
          break;
        } catch (e) {
          if (
            i === 6 ||
            !(e instanceof Error) ||
            e.message !== "TX_NOT_CONFIRMED"
          )
            throw e;
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      sync(false);
    }
  }
  const d = q.data,
    locked = syncing || busy || reason.trim().length < 3;
  function submit(c: Record<string, unknown>) {
    void run<{ slug?: string }>(path, { ...c, reason }, (res) => {
      set("");
      if (res.slug) router.push("/b4b/" + res.slug);
    });
  }
  if (!d)
    return <State loading={q.isLoading} error={q.error} retry={q.refetch} />;
  const r = d.rules;
  const fields: (keyof Rules)[] =
    page === "stakes"
      ? [
          "network",
          "paused",
          "feeBps",
          "minStake",
          "maxStake",
          "minPoolLiquidityUsd",
          "minEffectiveCapitalUsd",
          "drawBandPct",
          "disputeOnLargeMidMatchFlow",
          "blockedRegions",
          "mintEnabled",
          "audit",
          "multisig",
          "legal",
        ]
      : ["featured", "chatEnabled", "chatSlowModeSec"];
  return (
    <section className="stack">
      <label>
        {t("Причина для журнала", "Audit reason")}
        <input
          value={reason}
          maxLength={240}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {page === "stakes" && (
        <div className="box stack">
          <b>MAINNET LOCKED · ENV {d.mainnet ? "ON" : "OFF"}</b>
          <p>
            Independent audit / multisig for admin and treasury / legal review
            in each region. This build cannot open Mainnet matches.
          </p>
          <p>
            Devnet USDC · {d.mint || "Unconfigured"} · Classic SPL only.
            Token-2022 extensions are rejected.
          </p>
          <p>
            Save rules first. The program admin can then synchronize each saved
            setting in Phantom on Devnet. Claims and refunds stay available.
          </p>
          {d.mint && level >= 4 && (
            <div className="row">
              {(["paused", "mintEnabled"] as const).map((k) => (
                <button
                  key={k}
                  disabled={locked}
                  onClick={() => void applyDevnet(k, r[k])}
                >
                  Devnet / {k} · {r[k] ? "ON" : "OFF"} ↗ Phantom
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {page !== "leaderboard" && (
        <form
          className="box stack"
          key={JSON.stringify(r)}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget),
              next = { ...r };
            for (const k of fields)
              Object.assign(next, {
                [k]:
                  typeof r[k] === "boolean"
                    ? f.has(k)
                    : typeof r[k] === "number"
                      ? Number(f.get(k))
                      : k === "blockedRegions"
                        ? String(f.get(k))
                            .toUpperCase()
                            .split(/[,\s]+/)
                            .filter(Boolean)
                        : String(f.get(k)).trim(),
              });
            submit({ op: "settings", rules: next, previous: r });
          }}
        >
          <div className="adminFields">
            {fields.map((k) => (
              <label key={k}>
                {k}
                {k === "network" ? (
                  <select name={k} defaultValue={r[k]}>
                    <option>SANDBOX</option>
                    <option>DEVNET</option>
                    <option disabled>MAINNET</option>
                  </select>
                ) : typeof r[k] === "boolean" ? (
                  <input type="checkbox" name={k} defaultChecked={!!r[k]} />
                ) : (
                  <input
                    name={k}
                    defaultValue={String(r[k])}
                    type={typeof r[k] === "number" ? "number" : "text"}
                    step="any"
                  />
                )}
              </label>
            ))}
          </div>
          <button disabled={locked || level < 4}>
            {level < 4 ? "SUPER_ADMIN required" : "Save rules"}
          </button>
        </form>
      )}
      {page === "stakes" && (
        <>
          <h2>Disputes</h2>
          {!d.disputes.length && <p>Queue empty</p>}
          {d.disputes.map((m) => (
            <div key={m.id} className="box stack">
              <b>
                {m.network} / {m.mode} / {m.reason}
              </b>
              <details>
                <summary>Locked and final snapshots</summary>
                <pre>
                  {JSON.stringify(
                    [m.lockedValuationJson, m.finalJson],
                    null,
                    2,
                  )}
                </pre>
              </details>
              {!m.outcome ? (
                <div className="row">
                  {["CreatorWins", "OpponentWins", "Draw"].map((outcome) => (
                    <button
                      key={outcome}
                      disabled={locked || level < 4}
                      onClick={() =>
                        submit({ op: "dispute", id: m.id, outcome })
                      }
                    >
                      {outcome}
                    </button>
                  ))}
                </div>
              ) : (
                <p>
                  Awaiting Devnet resolver · {m.outcome} · Refund{" "}
                  {new Date(m.resolveDeadline).toLocaleString()}
                </p>
              )}
            </div>
          ))}
        </>
      )}
      {page === "b4b" && (
        <>
          <button disabled={locked} onClick={() => submit({ op: "demo" })}>
            GOAT vs BROKE · Start demo / 10s
          </button>
          <h2>Reactions</h2>
          {[...d.emotes, { key: "", label: "", enabled: true }].map((v) => (
            <form
              className="row"
              key={v.key + v.label}
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                submit({
                  op: "emote",
                  key: f.get("key"),
                  label: f.get("label"),
                  enabled: f.has("enabled"),
                });
              }}
            >
              <input
                name="key"
                placeholder="KEY"
                required
                readOnly={!!v.key}
                defaultValue={v.key}
              />
              <input
                name="label"
                required
                maxLength={18}
                placeholder="Label"
                defaultValue={v.label}
              />
              <label>
                <input
                  name="enabled"
                  type="checkbox"
                  defaultChecked={v.enabled}
                />{" "}
                ON
              </label>
              <button disabled={locked}>Save</button>
            </form>
          ))}
          <h2>Chat</h2>
          {d.messages.map((m) => (
            <div key={m.id} className="box between">
              <span>
                @{m.user.username} · {m.body}
              </span>
              <div className="row">
                <button
                  disabled={locked}
                  onClick={() => submit({ op: "delete", id: m.id })}
                >
                  Delete
                </button>
                <button
                  disabled={locked}
                  onClick={() => submit({ op: "mute", id: m.id })}
                >
                  Mute 1h
                </button>
              </div>
            </div>
          ))}
        </>
      )}
      {page === "leaderboard" && (
        <>
          <div className="row">
            <button disabled={locked} onClick={() => submit({ op: "refresh" })}>
              Rebuild snapshot
            </button>
            <button disabled={locked} onClick={() => submit({ op: "purge" })}>
              Clear valuation cache
            </button>
          </div>
          <div className="row">
            <input
              placeholder="@username"
              value={username}
              onChange={(e) => user(e.target.value)}
            />
            {[true, false].map((exclude) => (
              <button
                key={String(exclude)}
                disabled={locked || !username}
                onClick={() =>
                  submit({
                    op: "exclude",
                    id: username.replace(/^@/, ""),
                    exclude,
                  })
                }
              >
                {exclude ? "Exclude" : "Restore"}
              </button>
            ))}
          </div>
          <h2>Latest cache entries</h2>
          {!d.cache.length && <p>Empty</p>}
          {d.cache.map((v) => (
            <p key={v.walletAddress}>
              {v.walletAddress} · {new Date(v.expiresAt).toLocaleString()}
            </p>
          ))}
        </>
      )}
    </section>
  );
}
