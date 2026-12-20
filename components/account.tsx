"use client";
import Link from "next/link";
import { useState, useEffect } from "react";
import { PortfolioPanel } from "./portfolio";
import { api, useAction, useApp, useData } from "./shell";
import { Avatar, Flag, Tabs } from "./ui/pixel";
import { State } from "./ui";
import { Cabinet, CombinedBalance } from "./achievements";
import { soundPrefs, play, wake } from "@/lib/sfx";
import { nameSchema } from "@/lib/game-config";
import { short, pct, usd } from "@/lib/model";
import { formatSol } from "@/lib/live";
import type { Profile } from "@/lib/profile";
import type { Hall, PublicProfile } from "@/lib/social";
export function Sound() {
  const { me, toast } = useApp(),
    [on, toggle] = useState(false),
    [vol, level] = useState(0.3),
    [open, show] = useState(false);
  useEffect(() => {
    const a = me?.sfxEnabled ?? localStorage.getItem("px-sound") !== "0",
      n = me?.sfxVolume ?? Number(localStorage.getItem("px-volume") ?? 0.3);
    toggle(a);
    level(n);
    soundPrefs(a, n);
    const sync = () => {
      toggle(localStorage.getItem("px-sound") === "1");
      level(Number(localStorage.getItem("px-volume") ?? 0.3));
    };
    const unlock = () => wake();
    document.addEventListener("pointerdown", unlock);
    document.addEventListener("keydown", unlock);
    window.addEventListener("px-audio", sync);
    return () => {
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
      window.removeEventListener("px-audio", sync);
    };
  }, [me?.sfxEnabled, me?.sfxVolume]);
  const save = (v: boolean, n: number) => {
    toggle(v);
    level(n);
    localStorage.setItem("px-sound", v ? "1" : "0");
    localStorage.setItem("px-volume", String(n));
    soundPrefs(v, n);
    window.dispatchEvent(new Event("px-audio"));
    if (v) {
      wake();
      play("rankNormal");
    }
    if (me)
      void api("sfx", { sfxEnabled: v, sfxVolume: n }).catch((e) =>
        toast(e.message),
      );
  };
  return (
    <div className="sound">
      <button
        aria-pressed={on}
        disabled={!!me?.viewAs}
        onClick={() => {
          show(!open);
          save(!on, vol);
        }}
      >
        SFX {on ? "ON" : "OFF"}
      </button>
      {open && (
        <section className="vol">
          <input
            type="range"
            aria-label="Volume"
            min="0"
            max="1"
            step=".05"
            value={vol}
            onChange={(e) => {
              level(+e.target.value);
              soundPrefs(on, +e.target.value);
            }}
            onPointerUp={(e) => save(on, +e.currentTarget.value)}
            onKeyUp={(e) => save(on, +e.currentTarget.value)}
          />
          <button onClick={() => show(false)}>OK</button>
        </section>
      )}
    </div>
  );
}
export function Claim({
  current = "",
  until,
  close,
}: {
  current?: string;
  until?: number;
  close?: () => void;
}) {
  const { t } = useApp(),
    [name, set] = useState(current),
    [ok, check] = useState<boolean>(),
    [failure, fail] = useState(false),
    { busy, run } = useAction();
  const valid = nameSchema.safeParse(name).success;
  useEffect(() => {
    check(undefined);
    fail(false);
    if (!valid || name === current) return;
    let live = true;
    const id = setTimeout(
      () =>
        void api<{ available: boolean }>(
          "username/check?value=" + encodeURIComponent(name),
        )
          .then((x) => {
            if (live) check(x.available);
          })
          .catch(() => {
            if (live) fail(true);
          }),
      300,
    );
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [name, current, valid]);
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) void run("username", { username: name }, () => close?.());
      }}
    >
      <label>
        @username
        <input
          required
          autoComplete="off"
          maxLength={20}
          value={name}
          onChange={(e) => {
            check(undefined);
            set(e.target.value);
          }}
          placeholder="your_handle"
        />
      </label>
      <small aria-live="polite">
        {until
          ? t("Следующая смена ", "Available again ") +
            new Date(until).toLocaleString()
          : !valid
            ? "3–20 · A–Z / 0–9 / _"
            : name === current
              ? "@" + name
              : failure
                ? "Connection failed · try again"
                : ok === undefined
                  ? "…"
                  : ok
                    ? t("Свободно", "Available")
                    : t("Недоступно", "Unavailable")}
      </small>
      <button className="primary" disabled={!!until || !ok || busy}>
        {t("Сохранить ник", "Claim username")}
      </button>
    </form>
  );
}
export function WalletSelector({
  all,
  setAll,
  select,
}: {
  all: boolean;
  setAll: (v: boolean) => void;
  select: (v: string) => void;
}) {
  const q = useData<{ keys: Profile["linkedWallets"] }>("wallets"),
    { t } = useApp();
  return (
    <>
      <Tabs
        items={["One wallet", "All wallets"] as const}
        value={all ? "All wallets" : "One wallet"}
        label={(k) =>
          k === "One wallet" ? t("Один кошелёк", k) : t("Все кошельки", k)
        }
        set={(v) => {
          setAll(v === "All wallets");
          select("");
        }}
      />
      {!all && (
        <div className="row">
          {q.data?.keys.map((k) => (
            <button
              type="button"
              key={k.id}
              onClick={() => select(k.walletAddress)}
            >
              {short(k.walletAddress)}
            </button>
          ))}
        </div>
      )}
      {all && (
        <small>
          MULTI-WALLET · {q.data?.keys.length ?? "…"} ·{" "}
          {t(
            "Публичная сумма и основной адрес",
            "Public sum and primary address",
          )}
        </small>
      )}
      <State error={q.error} retry={q.refetch} />
    </>
  );
}
export function Account({ u }: { u: Profile }) {
  const { t } = useApp(),
    { run, busy } = useAction(),
    [pins, pin] = useState(u.pinnedAchievements),
    [all, mode] = useState(false),
    [key, select] = useState(u.walletAddress),
    q = useData<{
      total: string;
      addresses: string[];
      lamports: string[];
      slot: number;
    }>("wallets/balances", true);
  const until = u.usernameChangedAt
      ? +new Date(u.usernameChangedAt) + u.settings.usernameDays * 86400000
      : 0,
    bal = q.data;
  const amount =
    bal &&
    (all
      ? bal.total
      : bal.lamports[bal.addresses.indexOf(key || u.walletAddress)]);
  return (
    <>
      <section className="split tight">
        <div className="stack">
          <PortfolioPanel />
          <div className="box stack">
            <h2>{t("Чек SOL", "SOL receipt")}</h2>
            <WalletSelector all={all} setAll={mode} select={select} />
            <b className="bigMono">{amount ? formatSol(amount) : "—"} SOL</b>
            <State loading={q.isLoading} error={q.error} retry={q.refetch} />
            <Link
              href={
                "/receipt?" +
                (all ? "all=1" : "wallet=" + (key || u.walletAddress))
              }
            >
              {t("Напечатать чек", "Print a receipt")} →
            </Link>
          </div>
        </div>
        <div className="box stack">
          <h2>
            {u.username ? (
              <Link href={"/u/" + u.username}>@{u.username} ↗</Link>
            ) : (
              t("Публичный профиль", "Public profile")
            )}
          </h2>
          <Claim
            current={u.username ?? ""}
            until={until > u.asOf ? until : undefined}
          />
          {u.squadMember ? (
            <Link
              className="lime"
              href={"/squad/" + u.squadMember.squad.handle}
            >
              [{u.squadMember.squad.tag}] @{u.squadMember.squad.handle} →
            </Link>
          ) : (
            <Link href="/squads">Find a squad →</Link>
          )}
          <p>
            {u.streakLabel} · {u.currentWinStreak} wins · Best {u.bestWinStreak}
          </p>
        </div>
      </section>
      <form
        className="box stack"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          void run("preferences", {
            bio: f.get("bio"),
            equippedFrameKey: f.get("frame") || null,
            pinnedAchievements: pins,
            showBalancePublic: f.has("show"),
          });
        }}
      >
        <div className="between">
          <h2>{t("Витрина", "Showcase")}</h2>
          <small>{pins.length} / 3</small>
        </div>
        <div className="row">
          {u.achievements.map(({ achievement: a }) => (
            <button
              type="button"
              key={a.key}
              title={a.description}
              aria-pressed={pins.includes(a.key)}
              disabled={pins.length >= 3 && !pins.includes(a.key)}
              onClick={() =>
                pin(
                  pins.includes(a.key)
                    ? pins.filter((k) => k !== a.key)
                    : [...pins, a.key],
                )
              }
            >
              {a.title}
            </button>
          ))}
          {!u.achievements.length && (
            <p>Print your first verified receipt to unlock a badge.</p>
          )}
        </div>
        <label>
          Bio
          <input name="bio" defaultValue={u.bio ?? ""} maxLength={180} />
        </label>
        <label>
          Receipt frame
          <select name="frame" defaultValue={u.equippedFrameKey ?? ""}>
            <option value="">Standard</option>
            {u.squadMember?.squad.unlockedFrames.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            defaultChecked={u.showBalancePublic}
            name="show"
          />{" "}
          {t(
            "Показывать сумму в USD по подтверждённым адресам в профиле. Адреса скрыты.",
            "Show only my verified USD total on my profile. Wallet addresses stay private.",
          )}
        </label>
        <button disabled={busy}>
          {t("Сохранить витрину", "Save showcase")}
        </button>
      </form>
    </>
  );
}
export function UserCard({ handle }: { handle: string }) {
  const { t } = useApp(),
    q = useData<PublicProfile>("users/" + encodeURIComponent(handle), true),
    u = q.data;
  return (
    <main className="wrap page stack">
      <State loading={q.isLoading} error={q.error} retry={q.refetch} />
      {u && (
        <>
          <div className="box profileHero">
            <div className="stack">
              <div className="row heroAvatar">
                <Avatar address={u.avatar} />
                <h1>{u.name}</h1>
                <Flag country={u.country} />
              </div>
              <p>{u.bio}</p>
              <div className="row">
                {u.rank && <strong className="lime">{u.rank}</strong>}
                <b>
                  {u.streak || "STREAK"} · {u.wins}
                </b>
                <small>BEST {u.record}</small>
                {u.squad && (
                  <Link href={"/squad/" + u.squad.handle}>
                    @{u.squad.handle} ↗
                  </Link>
                )}
                {u.badges.map((b) => (
                  <span className="tag" key={b}>
                    {b}
                  </span>
                ))}
              </div>
            </div>
            {u.showBalance && <CombinedBalance handle={handle} />}
          </div>
          <Cabinet user={u} />
          <div className="split tight">
            <section className="box stack">
              <h2>{t("Чеки", "Receipts")}</h2>
              {u.receipts.map((r) => (
                <Link key={r.slug} href={"/r/" + r.slug}>
                  {r.timeframe} · {r.rank || "Verified"} ↗
                </Link>
              ))}
              {!u.receipts.length && <p>No verified prints yet.</p>}
            </section>
            <section className="box stack">
              <h2>{t("Дуэли", "Battles")}</h2>
              {u.battles.map((b) => (
                <Link key={b.slug} href={"/battles/" + b.slug}>
                  {b.scoreA} VS {b.scoreB} ↗
                </Link>
              ))}
              {!u.battles.length && <p>No battles yet.</p>}
            </section>
          </div>
        </>
      )}
    </main>
  );
}
export function HallPage() {
  const { t } = useApp(),
    [w, choose] = useState("This week"),
    [metric, change] = useState("ROI %"),
    q = useData<Hall>("hall?week=" + (w === "This week" ? "now" : "last"));
  return (
    <main className="wrap page stack">
      <small className="eyebrow">RECEIPT.PX / WEEKLY</small>
      <div className="between">
        <h1>{t("Зал недели", "Weekly Hall")}</h1>
        <div className="row">
          <Tabs items={["This week", "Last week"]} value={w} set={choose} />
          <Tabs items={["ROI %", "PnL $"]} value={metric} set={change} />
        </div>
      </div>
      <State loading={q.isLoading} error={q.error} retry={q.refetch} />
      <div className="split tight">
        {["FAME", "SHAME"].map((board, i) => {
          const rows = q.data
            ?.filter((x) => x.board === board)
            .sort(
              (a, b) =>
                (i ? -1 : 1) *
                (metric === "ROI %"
                  ? b.roiPercent - a.roiPercent
                  : b.pnlUsd - a.pnlUsd),
            );
          return (
            <section
              className={"box stack board " + (i ? "loss" : "gain")}
              key={board}
            >
              <div className="between">
                <h2>
                  {i
                    ? t("Зал позора", "Hall of Shame")
                    : t("Зал славы", "Hall of Fame")}
                </h2>
                <small>{i ? "PRESS F" : "GG"}</small>
              </div>
              {rows?.map((r, j) => (
                <Link
                  className="between lineItem"
                  href={"/r/" + r.slug}
                  key={r.slug}
                >
                  <span>
                    {String(j + 1).padStart(2, "0")} {r.name}
                  </span>
                  <strong>
                    {metric === "ROI %"
                      ? pct(r.roiPercent, true)
                      : usd(r.pnlUsd, true)}
                  </strong>
                  <small>+{r.reactions}</small>
                </Link>
              ))}
              {rows && !rows.length && (
                <>
                  <p>
                    {t(
                      "Здесь появятся чеки, опубликованные владельцами.",
                      "No receipts submitted by their owners yet.",
                    )}
                  </p>
                  <Link href="/receipt">Print a receipt →</Link>
                </>
              )}
            </section>
          );
        })}
      </div>
    </main>
  );
}
