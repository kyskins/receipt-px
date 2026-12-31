"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { useAction, useData } from "./shell";
import { State, Modal } from "./ui";
import { regions, date, short } from "@/lib/model";
import { newDefaults } from "@/lib/game-config";
import type { Profile } from "@/lib/profile";
import type { SquadDirectory } from "@/lib/squads";
type Send = (
  id: string,
  payload: Record<string, unknown>,
  route?: string,
) => void;
type Team = SquadDirectory[number] & {
  isFrozen: boolean;
  members: { userId: string; role: string; user: { username: string } }[];
};
type Tier = {
  id: string;
  key: string;
  label: string;
  tagline: string;
  minUsd: string;
  maxUsd: string | null;
  colorHex: string;
  isBossBanner: boolean;
};
type Template = {
  id: string;
  key: string;
  title: string;
  description: string;
  metric: string;
  targetCount: number;
  xpReward: number;
  rewardFrameKey: string | null;
  isActive: boolean;
};
type Hook = {
  id: string;
  provider: string;
  targetMasked: string;
  label: string;
  isEnabled: boolean;
  squad: { tag: string };
  deliveries: {
    id: string;
    eventType: string;
    statusCode: number;
    error: string | null;
    createdAt: string;
  }[];
};
type War = {
  id: string;
  slug: string;
  squadA: Team;
  squadB: Team;
  scoreA: number;
  scoreB: number;
  status: string;
  practice: boolean;
};
type Ach = {
  key: string;
  title: string;
  xpReward: number;
  isActive: boolean;
  _count: { users: number };
};
type Hall = {
  id: string;
  weekKey: string;
  isHidden: boolean;
  board: string;
  receipt: { slug: string };
};
type Words = {
  reserved: { word: string; reason: string }[];
  history: {
    id: string;
    entityType: string;
    oldNormalized: string;
    releasedAt: string;
  }[];
};
function Load<T>({
  src,
  children,
}: {
  src: string;
  children: (v: T) => ReactNode;
}) {
  const q = useData<T>("admin/game/" + src);
  return (
    <>
      <State error={q.error} retry={q.refetch} loading={q.isLoading} />
      {q.data && children(q.data)}
      {Array.isArray(q.data) && !q.data.length && <p>No entries yet.</p>}
    </>
  );
}
function read(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
}
function Entry({
  name,
  value,
  kind = "text",
  options,
  optional = false,
}: {
  name: string;
  value?: string | number | null;
  kind?: string;
  options?: readonly string[];
  optional?: boolean;
}) {
  return (
    <label>
      {name.replace(/([A-Z])/g, " $1")}
      {options ? (
        <select name={name} defaultValue={value ?? undefined}>
          {options.map((k) => (
            <option key={k} value={k}>
              {k || "—"}
            </option>
          ))}
        </select>
      ) : (
        <input
          name={name}
          defaultValue={value ?? ""}
          required={!optional}
          type={kind}
          step={kind === "number" ? "any" : undefined}
        />
      )}
    </label>
  );
}
function Bool({ name, on }: { name: string; on: boolean }) {
  return (
    <label>
      <input type="checkbox" name={name} defaultChecked={on} />
      {name}
    </label>
  );
}
function RankForm({ r, send }: { r: Tier; send: Send }) {
  const [label, set] = useState(r.label),
    [color, tint] = useState(r.colorHex);
  return (
    <form
      className="box stack"
      onSubmit={(e) => {
        const f = read(e);
        send(r.id, {
          ...f,
          maxUsd: f.maxUsd || null,
          isBossBanner: !!f.isBossBanner,
        });
      }}
    >
      <div className="between">
        <h3>{r.key}</h3>
        <span className="rankStamp" style={{ borderColor: color, color }}>
          {label}
        </span>
      </div>
      <div className="adminGrid">
        <label>
          Label
          <input
            name="label"
            value={label}
            maxLength={20}
            onChange={(e) => set(e.target.value)}
            required
          />
        </label>
        <Entry name="tagline" value={r.tagline} />
        <Entry name="minUsd" kind="number" value={r.minUsd} />
        <Entry name="maxUsd" kind="number" optional value={r.maxUsd} />
        <label>
          Color
          <input
            name="colorHex"
            type="color"
            value={color}
            onChange={(e) => tint(e.target.value)}
          />
        </label>
        <Bool name="isBossBanner" on={r.isBossBanner} />
        <button>Save tier</button>
      </div>
    </form>
  );
}
function Contract({ r, send }: { r?: Template; send: Send }) {
  return (
    <form
      className="box stack"
      onSubmit={(e) => {
        const f = read(e);
        send(r?.id ?? "new", {
          ...f,
          isActive: !!f.isActive,
          rewardFrameKey: f.rewardFrameKey || null,
        });
      }}
    >
      <b>{r?.title ?? "New contract"}</b>
      <div className="adminGrid">
        <Entry name="key" value={r?.key} />
        <Entry name="title" value={r?.title} />
        <Entry name="description" value={r?.description} />
        <Entry
          name="metric"
          value={r?.metric}
          options={[
            "VERIFIED_RECEIPTS",
            "BATTLES_WON",
            "RANK_5K_PULLS",
            "GOAT_PULLS",
            "WARS_WON",
          ]}
        />
        <Entry name="targetCount" value={r?.targetCount ?? 1} kind="number" />
        <Entry name="xpReward" value={r?.xpReward ?? 100} kind="number" />
        <Entry optional name="rewardFrameKey" value={r?.rewardFrameKey} />
        <Bool name="isActive" on={r?.isActive ?? true} />
      </div>
      <div className="row">
        <button>Save template</button>
        {r && (
          <button type="button" onClick={() => send(r.id, { op: "delete" })}>
            Delete or archive
          </button>
        )}
      </div>
    </form>
  );
}
function Limits({ send }: { send: Send }) {
  return (
    <Load<typeof newDefaults> src="settings">
      {(cfg) => (
        <form
          className="box stack"
          key={JSON.stringify(cfg)}
          onSubmit={(e) =>
            send(
              "game",
              Object.fromEntries(
                Object.entries(read(e)).map(([k, v]) => [k, +v]),
              ),
              "settings",
            )
          }
        >
          <h2>Wallet caps, streaks & draft</h2>
          <div className="adminGrid">
            {Object.entries(cfg).map(([k, v]) => (
              <Entry name={k} key={k} kind="number" value={v} />
            ))}
          </div>
          <button>Save game settings</button>
        </form>
      )}
    </Load>
  );
}
function PersonTools({
  u,
  send,
  level,
}: {
  u: Omit<Profile, "receipts"> & {
    blocked?: string[];
    receipts: { id: string; slug: string; removedAt: string | null }[];
  };
  send: Send;
  level: number;
}) {
  const act = (op: string, target?: string) => send(u.id, { op, target });
  return (
    <section className="box stack">
      <div className="between">
        <h2>Account controls</h2>
        {level === 4 && (
          <button onClick={() => send(u.id, {}, "view")}>Read-only view</button>
        )}
      </div>
      <form
        className="stack"
        onSubmit={(e) => {
          const f = read(e);
          send(u.id, { op: "identity", ...f, quarantine: !!f.quarantine });
        }}
      >
        <div className="adminGrid">
          <Entry optional name="username" value={u.username} />
          <Entry optional name="displayName" value={u.displayName} />
          <Entry optional name="bio" value={u.bio} />
          <Entry
            name="countryCode"
            options={["", ...regions]}
            value={u.countryCode}
          />
          <Entry name="tier" options={["USER", "PRO", "VIP"]} value={u.tier} />
          <Bool name="quarantine" on />
        </div>
        <button>Save identity</button>
      </form>
      <div className="row">
        <button onClick={() => act("reset")}>Reset avatar, bio & titles</button>
        <button
          onClick={() =>
            act(u.status === "SHADOWBANNED" ? "restore" : "shadow")
          }
        >
          {u.status === "SHADOWBANNED" ? "Restore visibility" : "Shadowban"}
        </button>
        <button onClick={() => act("clearReactions")}>Clear reactions</button>
      </div>
      <h3>Linked wallets</h3>
      {[...u.linkedWallets]
        .sort((a, b) => a.chainFamily.localeCompare(b.chainFamily))
        .map((k) => (
          <div className="between lineItem" key={k.id}>
            <b title={k.displayAddress}>
              <small>
                {k.chainFamily} · {k.isVerified ? "VERIFIED" : "UNVERIFIED"} ·{" "}
                {k.verifiedAt
                  ? new Date(k.verifiedAt).toLocaleDateString()
                  : "—"}
              </small>
              <span className="netChips">
                {k.enabledNetworks.map((n) => (
                  <span key={n}>{n}</span>
                ))}
              </span>
              {short(k.walletAddress)} {k.isPrimary ? "PRIMARY" : ""}
            </b>
            <div className="row">
              {(u.blocked?.includes(k.walletAddress)
                ? ["unblock"]
                : ["primary", "unlink", "block"]
              ).map((op) => (
                <button
                  key={op}
                  disabled={
                    (op === "primary" && k.isPrimary) ||
                    (op === "unlink" && u.linkedWallets.length < 2)
                  }
                  onClick={() =>
                    send(u.id, { op, walletAddress: k.walletAddress })
                  }
                >
                  {op}
                </button>
              ))}
            </div>
          </div>
        ))}
      <form
        className="row"
        onSubmit={(e) => send(u.id, { op: "streak", ...read(e) })}
      >
        <Entry name="current" kind="number" value={u.currentWinStreak} />
        <Entry name="best" kind="number" value={u.bestWinStreak} />
        <button>Save streak</button>
      </form>
      <form className="row" onSubmit={(e) => act("title", read(e).title)}>
        <Entry name="title" />
        <button>Add or remove title</button>
      </form>
      <Load<Ach[]> src="achievements">
        {(list) => (
          <div className="row">
            {list.map((a) => {
              const has = u.achievements.some(
                (k) => k.achievementKey === a.key,
              );
              return (
                <button
                  key={a.key}
                  aria-pressed={has}
                  onClick={() => act(has ? "revokeBadge" : "grant", a.key)}
                >
                  {has ? "− " : "+ "}
                  {a.title}
                </button>
              );
            })}
          </div>
        )}
      </Load>
      <h3>Squad</h3>
      {u.squadMember && (
        <div className="row">
          <b>{u.squadMember.role}</b>
          {["promote", "demote", "transfer", "kick"].map((op) => (
            <button key={op} onClick={() => act(op)}>
              {op}
            </button>
          ))}
        </div>
      )}
      <Load<Team[]> src="squads">
        {(teams) =>
          !!teams.length && (
            <form className="row" onSubmit={(e) => act("move", read(e).id)}>
              <select name="id">
                {teams.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button>Move to squad</button>
            </form>
          )
        }
      </Load>
      <details>
        <summary>Remove public receipts</summary>
        {u.receipts.map((r) => (
          <div className="between" key={r.slug}>
            {r.slug}
            <button
              disabled={!!r.removedAt}
              onClick={() => act("deleteReceipt", r.id)}
            >
              Remove
            </button>
          </div>
        ))}
      </details>
    </section>
  );
}
export function GameAdmin({
  page,
  id,
  level,
}: {
  page: string;
  id?: string;
  level: number;
}) {
  const { run, busy } = useAction(),
    router = useRouter(),
    [pending, ask] = useState<{
      id: string;
      payload: Record<string, unknown>;
      section: string;
    }>(),
    [week, weekSet] = useState("");
  const send: Send = (id, payload, section = page) =>
    ask({ id, payload, section });
  if (level < 3) return null;
  return (
    <div className="stack gameAdmin">
      {(page === "settings" || page === "wars") && <Limits send={send} />}
      {page === "person" && id && (
        <Load<Parameters<typeof PersonTools>[0]["u"]>
          src={"person?id=" + encodeURIComponent(id)}
        >
          {(u) => (
            <PersonTools
              key={JSON.stringify(u)}
              u={u}
              send={send}
              level={level}
            />
          )}
        </Load>
      )}
      {page === "ranks" && (
        <>
          <p>
            Saving a boundary adjusts the adjacent tier. Existing receipts keep
            their original stamp.
          </p>
          <Load<Tier[]> src={page}>
            {(rows) =>
              rows.map((r) => (
                <RankForm r={r} key={JSON.stringify(r)} send={send} />
              ))
            }
          </Load>
        </>
      )}
      {page === "usernames" && (
        <Load<Words> src={page}>
          {(v) => (
            <>
              <form
                className="row"
                onSubmit={(e) => {
                  const f = read(e);
                  send(f.word, { op: "reserve", ...f });
                }}
              >
                <Entry name="word" />
                <button>Reserve or edit reason</button>
              </form>
              <div className="box row">
                {v.reserved.map((r) => (
                  <button
                    key={r.word}
                    title={r.reason}
                    onClick={() =>
                      send(r.word, { op: "release", word: r.word })
                    }
                  >
                    {r.word} ×
                  </button>
                ))}
              </div>
              <h2>Quarantine history</h2>
              {v.history.map((h) => (
                <p key={h.id}>
                  {h.entityType} · @{h.oldNormalized} · {date(h.releasedAt)}
                </p>
              ))}
            </>
          )}
        </Load>
      )}
      {page === "contracts" && (
        <>
          <button onClick={() => send("week", { op: "weekly" })}>
            Generate this week
          </button>
          <Contract send={send} />
          <Load<Template[]> src={page}>
            {(rows) =>
              rows.map((r) => (
                <Contract key={JSON.stringify(r)} r={r} send={send} />
              ))
            }
          </Load>
        </>
      )}
      {page === "hall" && (
        <Load<Hall[]> src={page}>
          {(rows) => (
            <>
              <select value={week} onChange={(e) => weekSet(e.target.value)}>
                <option value="">All weeks</option>
                {[...new Set(rows.map((r) => r.weekKey))].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              {rows
                .filter((r) => !week || r.weekKey === week)
                .map((r) => (
                  <div className="between box" key={r.id}>
                    <Link href={"/r/" + r.receipt.slug}>
                      {r.weekKey} / {r.board} · {r.receipt.slug}
                    </Link>
                    <button onClick={() => send(r.id, { hidden: !r.isHidden })}>
                      {r.isHidden ? "Restore" : "Hide"}
                    </button>
                  </div>
                ))}
            </>
          )}
        </Load>
      )}
      {page === "webhooks" && (
        <Load<Hook[]> src={page}>
          {(rows) =>
            rows.map((h) => (
              <div className="box stack" key={h.id}>
                <div className="between">
                  <b>
                    [{h.squad.tag}] {h.provider} · {h.label} · {h.targetMasked}
                  </b>
                  <button
                    disabled={!h.isEnabled}
                    onClick={() => send(h.id, { op: "disable" })}
                  >
                    {h.isEnabled ? "Disable" : "Disabled"}
                  </button>
                </div>
                {h.deliveries.map((d) => (
                  <small key={d.id}>
                    {date(d.createdAt)} · {d.eventType} ·{" "}
                    {d.error || d.statusCode}
                  </small>
                ))}
              </div>
            ))
          }
        </Load>
      )}
      {page === "achievements" && (
        <Load<Ach[]> src={page}>
          {(rows) =>
            rows.map((a) => (
              <form
                className="box between"
                key={JSON.stringify(a)}
                onSubmit={(e) => {
                  const f = read(e);
                  send(a.key, { xpReward: f.xpReward, isActive: !!f.isActive });
                }}
              >
                <b>
                  {a.title} · {a._count.users} unlocked
                </b>
                <Entry kind="number" name="xpReward" value={a.xpReward} />
                <Bool name="isActive" on={a.isActive} />
                <button>Save</button>
              </form>
            ))
          }
        </Load>
      )}
      {page === "squads" && (
        <Load<Team[]> src={page}>
          {(rows) =>
            rows.map((s) => (
              <section key={JSON.stringify(s)} className="box stack">
                <h3>
                  {s.name} · {s.totalXp} XP
                </h3>
                <form
                  className="adminGrid"
                  onSubmit={(e) => send(s.id, { op: "save", ...read(e) })}
                >
                  <Entry name="name" value={s.name} />
                  <Entry name="tag" value={s.tag} />
                  <Entry name="handle" value={s.handle} />
                  <Entry name="maxMembers" kind="number" value={s.maxMembers} />
                  <button>Save</button>
                </form>
                <div className="row">
                  <form
                    className="row"
                    onSubmit={(e) => send(s.id, { op: "xp", ...read(e) })}
                  >
                    <Entry name="delta" kind="number" />
                    <button>Adjust XP</button>
                  </form>
                  <form
                    className="row"
                    onSubmit={(e) => send(s.id, { op: "leader", ...read(e) })}
                  >
                    <select name="target">
                      {s.members.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.user.username} · {m.role}
                        </option>
                      ))}
                    </select>
                    <button>Transfer leadership</button>
                  </form>
                </div>
                <div className="row">
                  {["reset", "freeze", "disband"].map((op, i) => (
                    <button key={op} onClick={() => send(s.id, { op })}>
                      {
                        [
                          "Reset emblem",
                          s.isFrozen ? "Unfreeze" : "Freeze",
                          "Disband",
                        ][i]
                      }
                    </button>
                  ))}
                </div>
              </section>
            ))
          }
        </Load>
      )}
      {page === "wars" && (
        <>
          <Load<Team[]> src="squads">
            {(teams) =>
              teams.length >= 2 ? (
                <form
                  className="box row"
                  onSubmit={(e) => {
                    const f = read(e);
                    send("new", {
                      ...f,
                      op: "challenge",
                      practice: !!f.practice,
                    });
                  }}
                >
                  <label>
                    From
                    <select name="from">
                      {teams.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Entry name="target" />
                  <Entry name="timeframe" options={["H24", "D7"]} />
                  <Bool name="practice" on />
                  <button>Create war</button>
                </form>
              ) : (
                <p>Two squads required.</p>
              )
            }
          </Load>
          <Load<War[]> src="wars">
            {(rows) =>
              rows.map((w) => (
                <div className="box stack" key={w.id}>
                  <Link href={"/squads/war/" + w.slug}>
                    {w.squadA.tag} {w.scoreA} : {w.scoreB} {w.squadB.tag} ·{" "}
                    {w.status} {w.practice ? "· PRACTICE" : ""}
                  </Link>
                  {!["FINISHED", "CANCELLED"].includes(w.status) && (
                    <div className="row">
                      {[
                        ...(w.status === "LOCKED"
                          ? []
                          : [w.status === "LIVE" ? "finish" : "step"]),
                        "cancel",
                        "dqA",
                        "dqB",
                      ].map((op) => (
                        <button
                          key={op}
                          onClick={() => send(w.id, { op, slug: w.slug })}
                        >
                          {op === "step" ? "Advance one turn" : op}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))
            }
          </Load>
        </>
      )}
      {pending && (
        <Modal
          title={"Confirm · " + (pending.payload.op || pending.section)}
          close={() => ask(undefined)}
        >
          <form
            className="stack"
            onSubmit={(e) => {
              const reason = read(e).reason,
                view = pending.section === "view";
              void run(
                view ? "admin/view/enter" : "admin/game/" + pending.section,
                { id: pending.id, reason, payload: pending.payload },
                () => {
                  ask(undefined);
                  if (view) router.push("/profile");
                },
              );
            }}
          >
            <small>
              {pending.section} / {pending.id}
            </small>
            <pre>{JSON.stringify(pending.payload, null, 2)}</pre>
            <label>
              Reason
              <input required name="reason" maxLength={180} />
            </label>
            <button className="primary" disabled={busy}>
              Confirm
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
