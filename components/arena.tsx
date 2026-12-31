"use client";
import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api, useApp, CopyText } from "./shell";
import { State } from "./ui";
import { Tabs, Avatar } from "./ui/pixel";
import { Stakes } from "./stakes";
import {
  rounds,
  roundAt,
  timeline,
  duration,
  chants,
  type Side,
  type Scores,
} from "@/lib/b4b/engine";
import { play } from "@/lib/sfx";
import type { battleInfo } from "@/lib/b4b/api";
type Info = Awaited<ReturnType<typeof battleInfo>>;
type Burst = { side: Side; emote: string; second: number; count: number };
type Frame = { at: number; combo: number; items: Burst[] };
type Feed = {
  info: Info;
  now: number;
  frames: Frame[];
  chat: boolean;
  messages: { id: string; name: string; body: string }[];
  stats: Burst[];
  predictions: { side: string; _count: number }[];
  emotes: { label: string; key: string }[];
};
function phase(s: Info, now: number) {
  return now < s.starts
    ? "Soon"
    : now < s.starts + duration
      ? "Live"
      : "Replay";
}
function prize(s: Info) {
  return s.prize
    ? (Number(BigInt(s.prize)) / 1e6).toLocaleString("en-US", {
        maximumFractionDigits: 6,
        maximumSignificantDigits: 9,
      }) +
        " " +
        (s.network === "SANDBOX" ? "TEST" : "USDC")
    : "Free";
}
function status(s: Info) {
  return s.demo ? "DEMO DATA" : (s.network ?? "1V1");
}
export function Watch() {
  const { t } = useApp();
  const [tab, select] = useState<"Live" | "Soon" | "Replay">("Live");
  const q = useQuery({
    queryKey: ["b4b"],
    queryFn: () => api<{ items: Info[]; featured: string; now: number }>("b4b"),
    refetchInterval: 5000,
  });
  const d = q.data,
    shows =
      d?.items
        .filter((v) => phase(v, d.now) === tab)
        .sort((a, b) =>
          tab === "Soon" ? a.starts - b.starts : b.online - a.online,
        ) ?? [];
  const hero =
    d?.items.find((v) => v.slug === d.featured) ?? shows[0] ?? d?.items[0];
  return (
    <main className="wrap page stack watchPage">
      <div className="between">
        <div>
          <small>RECEIPT.PX / 05 ROUNDS</small>
          <h1>Band4Band TV</h1>
        </div>
        <Link className="btn primary" href="/stakes">
          {t("Создать матч", "Create match")} ↗
        </Link>
      </div>
      <Link
        className="stadium posterTv"
        href={hero ? "/b4b/" + hero.slug : "/band4band"}
      >
        <small>
          {hero
            ? status(hero) + " · " + phase(hero, d!.now).toUpperCase()
            : "01 / LIVE ARENA"}
        </small>
        <strong>
          {hero ? hero.a + " × " + hero.b : t("Твой выход", "Take the stage")}
        </strong>
        <span>
          {hero
            ? t("Смотреть", "Watch now")
            : t("Начать дуэль", "Start a duel")}{" "}
          ↗
        </span>
      </Link>
      <Tabs
        items={["Live", "Soon", "Replay"] as const}
        value={tab}
        set={select}
        label={(s) =>
          ({
            Live: "LIVE NOW",
            Soon: t("СКОРО", "UP NEXT"),
            Replay: t("ПОВТОРЫ", "REPLAYS"),
          })[s]
        }
      />
      <State
        loading={q.isLoading}
        error={q.error}
        retry={q.refetch}
        empty={
          shows.length
            ? ""
            : t("Здесь пока нет боёв.", "No shows in this channel yet.")
        }
      />
      {shows.map((s) => (
        <Link
          key={s.slug}
          href={"/b4b/" + s.slug}
          className="box between tvListing"
        >
          <div>
            <small>
              {status(s)} / {s.mode ?? "BAND4BAND"}
            </small>
            <h2>
              {s.a} × {s.b}
            </h2>
          </div>
          <span>
            {prize(s)} · {s.online} online ·{" "}
            {new Date(s.starts).toLocaleString()} ↗
          </span>
        </Link>
      ))}
    </main>
  );
}
const symbols: Record<string, string> = {
  BAND: "💵",
  FIRE: "🔥",
  SKULL: "💀",
  CLOWN: "🤡",
  GOAT: "🐐",
  CROWN: "👑",
  POPCORN: "🍿",
  DIAMOND: "💎",
  ICE: "🧊",
  BROKE: "📉",
  SWORDS: "⚔️",
  ROCKET: "🚀",
};
function score(s: Scores, i: number) {
  return [s.stack, s.top, s.accuracy, s.exSol, s.stack][i];
}
function veteran(scores: Scores[], result: string | null) {
  return (scores[result === "A" ? 0 : 1].stack ?? 0) >= 500000;
}
function Show({ s, ms }: { s: Info; ms: number }) {
  const i = roundAt(ms),
    result = ms >= timeline[4] ? s.result : null;
  const points = s.stats.map((v) => score(v, i));
  const max = Math.max(1, ...points.map((n) => Math.abs(n ?? 0)));
  const win = result === "A" ? s.a : result === "B" ? s.b : null;
  const giant =
    win &&
    Number(s.stats[result === "A" ? 0 : 1].stack ?? 0) <
      Number(s.stats[result === "A" ? 1 : 0].stack ?? 0);
  return (
    <>
      <div className="between">
        <small>0{i + 1} / 05</small>
        <b>{ms < 0 ? "READY" : rounds[i].replaceAll("_", " ")}</b>
        <small>
          {ms < 0
            ? Math.ceil(-ms / 1000)
            : Math.ceil(Math.max(0, duration - ms) / 1000)}
          s
        </small>
      </div>
      <div className={"tvFighters phase" + i} key={i}>
        {s.stats.map((v, j) => {
          const x = points[j],
            label = j ? s.b : s.a,
            lost = win && result !== (j ? "B" : "A"),
            ratio = x === null ? 0.45 : Math.max(0.08, Math.abs(x) / max);
          return (
            <div key={j} className={"tvFighter" + (lost ? " defeated" : "")}>
              <b>{label}</b>
              <div className="health">
                <i style={{ width: (lost ? 0 : 100 - i * 9) + "%" }} />
              </div>
              {i === 2 && v.accuracy !== null && (
                <div className="accuracyShots">
                  {Array.from({ length: 10 }, (_, j) => (
                    <i
                      key={j}
                      style={{
                        background:
                          j < Math.round(v.accuracy! / 10)
                            ? "var(--team)"
                            : "#ff4d4f",
                        animationDelay: j * 90 + "ms",
                      }}
                    />
                  ))}
                </div>
              )}
              <div
                className="moneyStack"
                style={{ height: Math.round(12 + ratio * 36) + "%" }}
              >
                <Avatar address={label + (j ? "B" : "A")} />
              </div>
              <strong>
                {ms < 0
                  ? "•••"
                  : x === null
                    ? "—"
                    : x.toLocaleString("en-US", { maximumFractionDigits: 2 }) +
                      (i === 2 ? "%" : i === 1 || i === 3 ? " USD" : " USDT")}
              </strong>
              {i === 2 && (
                <small>
                  {v.trades} trades {v.trades < 10 ? "· LOW SAMPLE" : ""}
                </small>
              )}
            </div>
          );
        })}
      </div>
      {ms < 0 && <span className="ko">{Math.ceil(-ms / 1000)}</span>}
      {i === 4 && (
        <div
          className={"ko" + (win ? " victory" : "")}
          key={result ?? "waiting"}
        >
          {win
            ? giant
              ? "GIANT SLAYER"
              : s.demo || veteran(s.stats, result)
                ? "GOAT KO"
                : "OUTBANDED"
            : (result ?? "VERIFYING")}
          <small>
            {win} {s.prize && win ? " · " + prize(s) : ""}
          </small>
        </div>
      )}
    </>
  );
}
export function Arena({ slug }: { slug: string }) {
  const { me, login, t, toast } = useApp(),
    path = "b4b/" + slug;
  const [side, aim] = useState<Side>("N"),
    [style, swap] = useState<"PIXEL" | "EMOJI">("PIXEL"),
    [frames, show] = useState<Frame[]>([]),
    [timer, tick] = useState(0),
    [speed, rate] = useState(1),
    [replay, seek] = useState<number | null>(null),
    [playing, start] = useState(false),
    [text, edit] = useState(""),
    [panel, open] = useState<"Chat" | "Events">("Chat");
  const last = useRef(0),
    connected = useRef(false);
  const q = useQuery({
    queryKey: [path],
    queryFn: async () => {
      const d = await api<Feed>(path + "/events?since=" + last.current);
      if (!connected.current && d.frames.length) {
        last.current = d.frames.at(-1)!.at;
        show((f) => f.concat(d.frames).slice(-8));
      }
      return d;
    },
    refetchInterval: 2500,
  });
  const d = q.data,
    s = d?.info,
    hasInfo = !!s;
  useEffect(() => {
    if (!hasInfo || !window.EventSource) return;
    const source = new EventSource("/api/" + path + "/stream");
    source.onmessage = (e) => {
      connected.current = true;
      const frame = JSON.parse(e.data) as Frame;
      if (!frame.items.length || frame.at <= last.current) return;
      last.current = frame.at;
      if (frame.combo) play("crowdCombo");
      show((f) => [...f.slice(-7), frame]);
    };
    source.onerror = () => {
      connected.current = false;
    };
    return () => {
      source.close();
      connected.current = false;
    };
  }, [path, hasInfo]);
  useEffect(() => {
    const id = setInterval(() => {
      tick(Date.now());
      if (playing) seek((v) => Math.min(duration, (v ?? 0) + 100 * speed));
    }, 100);
    return () => clearInterval(id);
  }, [playing, speed]);
  const current = d ? d.now + Math.max(0, timer - q.dataUpdatedAt) : 0,
    elapsed = current - (s?.starts ?? 0),
    ms = replay ?? elapsed,
    over = elapsed >= duration,
    round = ms < 0 ? -1 : roundAt(ms),
    active = ms < duration;
  useEffect(() => {
    if (round >= 0 && active)
      play(
        round === 4 ? "outbandedKO" : round === 0 ? "roundBell" : "hitImpact",
      );
  }, [round, active]);
  if (!s || !d)
    return (
      <main className="wrap page">
        <State error={q.error} retry={q.refetch} loading={q.isLoading} />
      </main>
    );
  async function send(body: Record<string, string>) {
    if (!me) return login();
    try {
      await api(path, body);
      if (body.op !== "react") {
        if (body.op === "chat") edit("");
        await q.refetch();
      }
    } catch (e) {
      toast((e as Error).message);
    }
  }
  const count = (a: string) =>
    d.predictions.find((p) => p.side === a)?._count ?? 0;
  const hot = frames.filter((f) => current - f.at < 2300),
    bursts =
      replay === null
        ? hot.flatMap((f) =>
            f.items.map((b, i) => ({ ...b, key: f.at + "-" + i })),
          )
        : d.stats
            .filter((b) => b.second === Math.floor(ms / 1000))
            .map((b, i) => ({ ...b, key: b.second + "-" + i }));
  const emoji = (k: string) => (style === "EMOJI" ? (symbols[k] ?? k) : k);
  const hype = (side: Side) =>
      d.stats.filter((b) => b.side === side).reduce((n, b) => n + b.count, 0),
    a = hype("A"),
    b = hype("B");
  return (
    <main className="wrap page stack">
      <h1 className="sr-only">
        {s.a} vs {s.b}
      </h1>
      <div className="between">
        <Link href="/watch">← Band4Band TV</Link>
        <div className="row">
          <span className="tag">
            {status(s)} / {phase(s, current)}
          </span>
          <small>{s.online} online</small>
          <CopyText
            text={typeof window === "undefined" ? "" : location.href}
            label={t("Поделиться", "Share")}
          />
          <a href={"/api/og/b4b/" + slug}>PNG ↗</a>
        </div>
      </div>
      <div className="arenaGrid">
        <div className="stack">
          <section className="stadium tvRing">
            <Show s={s} ms={ms} />
            {bursts.slice(-80).map((v, i) => (
              <span
                key={v.key}
                className="flying"
                style={{
                  left:
                    (v.side === "A" ? 5 : v.side === "B" ? 63 : 32) +
                    ((i * 17) % 24) +
                    "%",
                }}
              >
                {emoji(v.emote)} {v.count > 1 ? "×" + v.count : ""}
              </span>
            ))}
            {!!hot.at(-1)?.combo && (
              <b className="combo">COMBO ×{hot.at(-1)?.combo}</b>
            )}
          </section>
          <div className="between hypeLabel">
            <small>A {a}</small>
            <small>
              CROWD HYPE ·{" "}
              {t("Не влияет на исход", "Does not affect the result")}
            </small>
            <small>{b} B</small>
          </div>
          <div className="hype">
            <i style={{ width: (a + b ? (a * 100) / (a + b) : 50) + "%" }} />
          </div>
          {elapsed < 0 && (
            <div className="row">
              <b>{t("Твой прогноз", "Call the winner")}</b>
              {!s.demo && (
                <small>
                  {t(
                    "+1 XP за прогноз · до 5 XP в сутки (UTC)",
                    "+1 XP per call · up to 5 XP per day (UTC)",
                  )}
                </small>
              )}
              {["A", "B"].map((side) => (
                <button
                  key={side}
                  onClick={() => void send({ op: "predict", side })}
                >
                  {side} · {count(side)}
                </button>
              ))}
            </div>
          )}
          {over ? (
            <div className="box stack">
              <div className="between">
                <button
                  onClick={() => {
                    if (replay === null || replay >= duration) {
                      seek(0);
                      start(true);
                    } else start(!playing);
                  }}
                >
                  {ms >= duration ? "Replay ↻" : playing ? "Pause" : "Play"}
                </button>
                <button onClick={() => rate(speed === 1 ? 2 : 1)}>
                  {speed}×
                </button>
              </div>
              <div className="peaks">
                {Array.from({ length: 20 }, (_, i) => (
                  <i
                    key={i}
                    style={{
                      height: Math.min(
                        36,
                        2 +
                          d.stats
                            .filter((b) => b.second === i)
                            .reduce((n, b) => n + b.count * 2, 0),
                      ),
                    }}
                  />
                ))}
              </div>
              <input
                aria-label="Replay timeline"
                type="range"
                step={100}
                min={0}
                max={duration}
                value={Math.min(ms, duration)}
                onChange={(e) => {
                  start(false);
                  seek(+e.target.value);
                }}
              />
              <div className="row">
                {rounds.map((r, i) => (
                  <button
                    key={r}
                    aria-pressed={round === i}
                    onClick={() => {
                      seek(timeline[i]);
                      start(false);
                    }}
                  >
                    0{i + 1}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="between">
                <Tabs
                  items={["A", "N", "B"] as const}
                  value={side}
                  set={aim}
                  label={(x) => (x === "N" ? "•" : x)}
                />
                <Tabs
                  items={["PIXEL", "EMOJI"] as const}
                  value={style}
                  set={swap}
                />
              </div>
              <div className="tvScroll">
                {d.emotes.map((v) => (
                  <button
                    key={v.key}
                    title={v.label}
                    onClick={() =>
                      void send({ op: "react", emote: v.key, side })
                    }
                  >
                    {style === "PIXEL" ? v.label : emoji(v.key)}
                  </button>
                ))}
              </div>
            </>
          )}
          {s.network && <Stakes slug={slug} />}
        </div>
        <aside className="box stack chatPanel">
          <Tabs
            items={["Chat", "Events"] as const}
            value={panel}
            set={open}
            label={(s) =>
              s === "Chat"
                ? t("Чат зала", "Floor chat")
                : t("События", "Events")
            }
          />
          {panel === "Chat" ? (
            <>
              <div className="tvChat">
                {!d.messages.length && (
                  <small>
                    {t("Открой обсуждение", "Start the conversation")}
                  </small>
                )}
                {d.messages.map((m) => (
                  <p key={m.id}>
                    <b>{m.name}</b> {m.body}
                  </p>
                ))}
              </div>
              {d.chat ? (
                <>
                  <div className="tvScroll">
                    {chants.map((c) => (
                      <button
                        key={c}
                        onClick={() => void send({ op: "chat", body: c })}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                  <form
                    className="row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void send({ op: "chat", body: text });
                    }}
                  >
                    <input
                      aria-label="Chat"
                      required
                      maxLength={160}
                      placeholder={t("Без ссылок", "No links")}
                      value={text}
                      onChange={(e) => edit(e.target.value)}
                    />
                    <button>{t("Отправить", "Send")} ↗</button>
                  </form>
                </>
              ) : (
                <small>Chat offline</small>
              )}
            </>
          ) : (
            <>
              {rounds.map((r, i) => (
                <p className={i === round ? "lime" : ""} key={r}>
                  0{i + 1} / {r} · {timeline[i] / 1000}s
                </p>
              ))}
              <p>
                Calls {count("A")} / {count("B")}
              </p>
              <p>
                {s.mode} · {prize(s)}
              </p>
            </>
          )}
        </aside>
      </div>
      <State error={q.error} retry={q.refetch} />
    </main>
  );
}
