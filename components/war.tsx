"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { WarInfo } from "@/lib/wars/engine";
import type { Player } from "@/lib/wars/classes";
import { lanes } from "@/lib/game-config";
import { pct } from "@/lib/model";
import { play } from "@/lib/sfx";
import { api, useApp, useAction } from "./shell";
import { Crest } from "./squads";
import { Avatar, Tabs } from "./ui/pixel";
import { State, Modal, useMobile } from "./ui";
import { Sound } from "./account";
function Clock({ w }: { w: WarInfo }) {
  const end = w.status === "LIVE" ? w.endsAt : w.turnExpiresAt,
    [clock, set] = useState(w.now);
  useEffect(() => {
    if (!end) return;
    const start = Date.now();
    const tick = () => set(w.now + Date.now() - start);
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [end, w.now]);
  const n = end
    ? Math.max(0, Math.ceil((+new Date(end) - clock) / 1000))
    : null;
  useEffect(() => {
    if (n && n <= 5) play("timerWarn");
  }, [n]);
  return (
    <strong className={n !== null && n < 10 ? "hurry" : ""}>
      {n == null
        ? "—"
        : (n >= 3600 ? Math.floor(n / 3600) + ":" : "") +
          String(Math.floor(n / 60) % 60).padStart(2, "0") +
          ":" +
          String(n % 60).padStart(2, "0")}
    </strong>
  );
}
function PlayerCard({ p }: { p: Player }) {
  return (
    <>
      <Avatar address={p.avatar} />
      <div className="playerLines">
        <b>{p.name}</b>
        <small>
          {p.autoClass} · {p.rank ?? "—"} {p.streak}
        </small>
        <small>
          {pct(p.roi)} ROI · {pct(p.win)} WR · {p.trades ?? "—"} TX
        </small>
      </div>
    </>
  );
}
export function WarPage({ slug }: { slug: string }) {
  const q = useQuery({
      queryKey: ["wars/" + slug],
      queryFn: () => api<WarInfo>("wars/" + slug),
      refetchInterval: (q) =>
        ["FINISHED", "CANCELLED"].includes(q.state.data?.status ?? "")
          ? false
          : 2700,
      retry: 1,
    }),
    w = q.data;
  const { me, login, t } = useApp(),
    { busy, run } = useAction(),
    [tab, change] = useState("Pool"),
    [filter, choose] = useState("ALL"),
    [pick, select] = useState(""),
    [peek, preview] = useState(""),
    [lane, set] = useState(""),
    mobile = useMobile(),
    prev = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!w) return;
    if (prev.current !== undefined && prev.current !== w.revision) {
      select("");
      set("");
      preview("");
      const event = w.eventsLogJson.at(-1) ?? "";
      if (event.startsWith("BAN")) play("draftBan");
      if (event.startsWith("PICK")) play("draftPick");
      if (w.status === "FINISHED") play("warVictory");
    }
    prev.current = w.revision;
  }, [w]);
  if (!w)
    return (
      <main className="wrap page">
        <State error={q.error} retry={q.refetch} loading={q.isLoading} />
      </main>
    );
  const [a, b] = [w.squadA, w.squadB],
    turn = w.currentTurnSquadId,
    acting = turn === a.id ? a : b,
    ban = w.status === "BAN_PHASE",
    draft = w.status === "PICK_PHASE",
    team = ban ? (turn === a.id ? b : a) : acting;
  const banned = [w.banPlayerAId, w.banPlayerBId],
    locked =
      w.status === "LIVE" || w.status === "FINISHED" || w.status === "LOCKED",
    end = w.status === "FINISHED",
    mine = w.captain && turn === w.captain,
    ready = w.captain === a.id ? w.readyA : w.readyB;
  const player = (id?: string | null) => w.roster.find((x) => x.id === id);
  const size = Math.min(
    5,
    ...[a, b].map(
      (team) => w.roster.filter((x) => x.squadId === team.id).length,
    ),
  );
  const avail = lanes
      .slice(0, size)
      .filter((l) => !w.slots.some((s) => s.squadId === turn && s.lane === l)),
    chosen = lane || avail[0];
  const slots = (s: typeof a) =>
    lanes.map((l, i) => {
      const slot = w.slots.find((r) => r.lane === l && r.squadId === s.id),
        highlight = draft && turn === s.id && l === chosen;
      const p = player(slot?.userId ?? (highlight ? peek || pick : null));
      return (
        <button
          key={l}
          disabled={!mine || !draft || s.id !== turn || !!slot || i >= size}
          onClick={() => set(l)}
          className={
            "slotCard " +
            (slot
              ? slot.isWinner == null
                ? "locked"
                : slot.isWinner
                  ? "won"
                  : "lost"
              : highlight
                ? "picking"
                : "idle")
          }
        >
          <span className="between">
            <small>
              0{i + 1} / {l}
            </small>
            <small>
              {slot?.giantSlayerBonus
                ? "+15%"
                : slot
                  ? slot.isWinner == null
                    ? "VERIFIED"
                    : slot.isWinner
                      ? "WIN"
                      : "LOSS"
                  : highlight
                    ? "PICKING NOW"
                    : "OPEN"}
            </small>
          </span>
          <span className="slotBody">
            {p ? (
              <PlayerCard p={p} />
            ) : (
              <span className="hatch">
                {i >= size ? "—" : highlight ? "SELECT PLAYER" : "EMPTY SLOT"}
              </span>
            )}
          </span>
        </button>
      );
    });
  const submit = (op: string) =>
    run("wars", {
      op,
      slug,
      ...(op === "ban" || op === "pick"
        ? { userId: pick, lane: op === "pick" ? chosen : undefined }
        : {}),
    });
  const controls = (
    <div className="row">
      {draft && mine && (
        <select
          aria-label="Lane"
          value={chosen}
          onChange={(e) => set(e.target.value)}
        >
          {avail.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      )}
      {mine && (ban || draft) && (
        <button
          disabled={!pick || busy}
          className="primary"
          onClick={() => submit(ban ? "ban" : "pick")}
        >
          {ban ? "Ban player" : "Lock pick"}
        </button>
      )}
    </div>
  );
  const candidates = w.roster.filter(
    (p) =>
      ((!draft && !ban) || p.squadId === team.id) &&
      !banned.includes(p.id) &&
      !w.slots.some((s) => s.userId === p.id) &&
      (filter === "ALL" || p.autoClass === filter),
  );
  return (
    <main className="warPage stack">
      <div className="warTop">
        <Link href={"/squad/" + a.handle}>
          <Crest data={a.emblemJson} />[{a.tag}] <b>{w.scoreA}</b>
        </Link>
        <div>
          <small>
            {draft
              ? "PICK " + (w.currentPhaseStep + 1) + "/" + size * 2
              : w.status.replaceAll("_", " ")}
          </small>
          {end ? (
            <strong>
              {w.scoreA} : {w.scoreB}
            </strong>
          ) : w.status === "LOBBY" ? (
            <strong>VS</strong>
          ) : (
            <Clock w={w} />
          )}
        </div>
        <Link href={"/squad/" + b.handle}>
          <b>{w.scoreB}</b> [{b.tag}]<Crest data={b.emblemJson} />
        </Link>
      </div>
      <div className="between warMeta">
        <small>
          {w.practice ? "PRACTICE · NO REWARDS" : "RANKED"} / {size}×{size} ·{" "}
          {w.timeframe === "H24" ? "24H" : "7D"}
        </small>
        <b>
          {end
            ? w.winnerSquadId
              ? (w.winnerSquadId === a.id ? a.tag : b.tag) + " WINS"
              : "DRAW"
            : turn && (draft || ban)
              ? "[" + acting.tag + "] TO " + (ban ? "BAN" : "PICK")
              : w.status === "LOBBY"
                ? "WAITING FOR CAPTAINS"
                : w.status.replaceAll("_", " ")}
        </b>
        <Sound />
      </div>
      <div className="warTabs">
        <Tabs items={["Team A", "Pool", "Team B"]} value={tab} set={change} />
      </div>
      <State error={q.error} retry={q.refetch} />
      <div className="draftGrid" data-tab={tab}>
        <aside>{slots(a)}</aside>
        <section className="pool box stack">
          <div className="between bans">
            <small>BANNED</small>
            {banned.map((x, i) => (
              <span key={i} className={x ? "crossed" : ""}>
                {x ? "× " + player(x)?.name : "—"}
              </span>
            ))}
          </div>
          {locked ? (
            <>
              <div className="warResult">
                <small>
                  {end
                    ? w.winnerSquadId
                      ? "WINNER · " +
                        (w.winnerSquadId === a.id ? a.name : b.name)
                      : "DRAW"
                    : w.status === "LOCKED"
                      ? "READING OPENING SNAPSHOTS"
                      : "FINAL SCORE AT CLOSE"}
                </small>
                <h1>
                  {w.scoreA} : {w.scoreB}
                </h1>
              </div>
              {lanes.slice(0, size).map((l) => {
                const [x, y] = [a, b].map((s) =>
                    w.slots.find(
                      (slot) => slot.lane === l && slot.squadId === s.id,
                    ),
                  ),
                  u = x?.duelScore ?? 0,
                  v = y?.duelScore ?? 0;
                return (
                  <div className="duelBar" key={l}>
                    <div className="between">
                      <b>{x?.duelScore ?? "—"}</b>
                      <small>{l}</small>
                      <b>{y?.duelScore ?? "—"}</b>
                    </div>
                    <div className="meter">
                      <i
                        style={{
                          width: (u + v ? (100 * u) / (u + v) : 50) + "%",
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </>
          ) : (
            <>
              <div className="between">
                <h2>{ban ? "Ban pool" : draft ? "Pick pool" : "Roster"}</h2>
                <select
                  aria-label="Class"
                  value={filter}
                  onChange={(e) => choose(e.target.value)}
                >
                  {["ALL", "GOAT", "WHALE", "SNIPER", "DEGEN", "BROKE"].map(
                    (x) => (
                      <option key={x}>{x}</option>
                    ),
                  )}
                </select>
              </div>
              <div className="poolList">
                {candidates.map((p) => (
                  <button
                    key={p.id}
                    disabled={!mine || (!draft && !ban)}
                    className="candidate"
                    aria-pressed={p.id === pick}
                    onMouseEnter={() => preview(p.id)}
                    onMouseLeave={() => preview("")}
                    onFocus={() => preview(p.id)}
                    onBlur={() => preview("")}
                    onClick={() => select(p.id)}
                  >
                    <PlayerCard p={p} />
                  </button>
                ))}
              </div>
              {!candidates.length && <p>No players in this class.</p>}
            </>
          )}
        </section>
        <aside>{slots(b)}</aside>
      </div>
      <div className="commandBar">
        <span>
          {a.tag} {w.readyA ? "✓" : "…"} / {b.tag} {w.readyB ? "✓" : "…"}
        </span>
        <div className="eventTape">
          {w.eventsLogJson
            .slice(-3)
            .reverse()
            .map((v, i) => (
              <small key={i}>{v}</small>
            ))}
        </div>
        {!me && !end && <button onClick={login}>Connect wallet</button>}
        {w.status === "LOBBY" && w.captain === b.id && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => submit("open")}
          >
            Accept challenge
          </button>
        )}
        {w.status === "READY_CHECK" && w.captain && (
          <button
            className="primary"
            disabled={ready || busy}
            onClick={() => submit("ready")}
          >
            {ready ? "Ready ✓" : t("Готов", "Ready")}
          </button>
        )}
        {w.captain && ["LOBBY", "READY_CHECK"].includes(w.status) && (
          <button disabled={busy} onClick={() => submit("cancel")}>
            Cancel
          </button>
        )}
        {!mobile && controls}
        {end && (
          <a className="btn primary" href={"/api/og/war/" + slug} download>
            {size}×{size} PNG ↓
          </a>
        )}
      </div>
      {mobile && pick && mine && (
        <Modal title={player(pick)?.name ?? "Player"} close={() => select("")}>
          {controls}
        </Modal>
      )}
    </main>
  );
}
