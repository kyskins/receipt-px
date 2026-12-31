"use client";
import Link from "next/link";
import { ChainAdmin } from "./chain-admin";
import { ArenaAdmin } from "./arena-admin";
import { GameAdmin } from "./game-admin";
import { useState, type ReactNode } from "react";
import {
  BarChart,
  Bar,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  type ColumnDef,
} from "@tanstack/react-table";
import { useData, useApp, useAction, CopyText } from "./shell";
import { Modal, State } from "./ui";
import { History, fields } from "./profile";
import { Flag, Avatar } from "./ui/pixel";
import {
  roles,
  regions,
  modes,
  date,
  short,
  features,
  type Policy,
  type Settings,
} from "@/lib/model";
import type { overview, Directory } from "@/lib/admin";
import type { Profile } from "@/lib/profile";
type Command = Record<string, unknown> & { op: string };
type Send = (cmd: Command, label?: string) => void;
type Props = { level: number; send: Send };
const names: Record<string, [string, string]> = {
  chains: ["Сети", "Chains"],
  assets: ["Активы", "Assets"],
  stakes: ["Ставки", "Stakes"],
  b4b: ["Арена", "Arena"],
  leaderboard: ["Рейтинг", "Leaderboard"],
  squads: ["Сквады", "Squads"],
  wars: ["Войны", "Wars"],
  ranks: ["Ранги", "Ranks"],
  hall: ["Зал", "Hall"],
  usernames: ["Имена", "Usernames"],
  contracts: ["Контракты", "Contracts"],
  achievements: ["Достижения", "Achievements"],
  webhooks: ["Вебхуки", "Webhooks"],
  overview: ["Сводка", "Overview"],
  users: ["Пользователи", "Users"],
  person: ["Карточка пользователя", "User detail"],
  battles: ["Баттлы", "Battles"],
  receipts: ["Чеки", "Receipts"],
  tokens: ["Токены", "Tokens"],
  settings: ["Настройки", "Settings"],
  audit: ["Аудит", "Audit"],
  support: ["Поддержка", "Support"],
  system: ["Система", "System"],
};
function Load<T>({
  url,
  children,
}: {
  url: string;
  children: (data: T) => ReactNode;
}) {
  const q = useData<T>("admin/" + url);
  return (
    <>
      <State error={q.error} retry={q.refetch} loading={q.isLoading} />
      {q.data && children(q.data)}
      {Array.isArray(q.data) && !q.data.length && <p>No records yet.</p>}
    </>
  );
}
export default function Admin({
  page,
  id,
  level,
  nav,
}: {
  page: string;
  id?: string;
  level: number;
  nav: string[];
}) {
  const { t } = useApp(),
    [pending, show] = useState<{ cmd: Command; label: string }>(),
    { busy, run } = useAction();
  const send: Send = (cmd, label = t("Причина", "Reason")) =>
    show({ cmd, label });
  const props = { level, send };
  const title = (key: string) => t(...names[key]);
  return (
    <main className="wrap page stack admin">
      <small>RECEIPT.PX / {roles[level]}</small>
      <h1>{title(page)}</h1>
      <div className="row">
        {nav.map((k) => (
          <Link
            key={k}
            className={
              "btn " +
              (k === page || (page === "person" && k === "users")
                ? "selected"
                : "")
            }
            href={"/admin" + (k === "overview" ? "" : "/" + k)}
          >
            {title(k)}
          </Link>
        ))}
      </div>
      {["chains", "assets"].includes(page) ? (
        <ChainAdmin key={page} assets={page === "assets"} />
      ) : ["stakes", "b4b", "leaderboard"].includes(page) ? (
        <ArenaAdmin key={page} page={page} level={level} />
      ) : (
        <GameAdmin page={page} level={level} id={id} />
      )}
      {[
        "chains",
        "assets",
        "stakes",
        "b4b",
        "leaderboard",
        "squads",
        "wars",
        "ranks",
        "hall",
        "usernames",
        "contracts",
        "achievements",
        "webhooks",
      ].includes(page) ? null : page === "overview" ? (
        <Overview />
      ) : page === "users" ? (
        <Users {...props} />
      ) : page === "person" && id ? (
        <Person {...props} id={id} />
      ) : page === "settings" ? (
        <Config {...props} />
      ) : (
        <Records {...props} page={page} />
      )}
      {pending && (
        <Modal title={pending.label} close={() => show(undefined)}>
          <form
            className="stack"
            onSubmit={(e) => {
              const x = fields(e);
              void run(
                "admin/action",
                {
                  ...pending.cmd,
                  reason: x.reason,
                  ...(x.until
                    ? { until: new Date(x.until).toISOString() }
                    : {}),
                },
                () => show(undefined),
              );
            }}
          >
            <small>
              {String(pending.cmd.action ?? pending.cmd.op)} ·{" "}
              {String(
                pending.cmd.id ??
                  pending.cmd.symbol ??
                  pending.cmd.ids ??
                  "RECEIPT.PX",
              )}
            </small>
            {pending.cmd.action === "suspend" && (
              <label className="formfield">
                Suspend until · local time
                <input type="datetime-local" name="until" required />
              </label>
            )}
            <textarea
              name="reason"
              required
              maxLength={180}
              rows={4}
              aria-label={pending.label}
              placeholder={pending.label}
            />
            <button className="primary" disabled={busy}>
              {t("Подтвердить", "Confirm")}
            </button>
          </form>
        </Modal>
      )}
    </main>
  );
}
function Overview() {
  return (
    <Load<Awaited<ReturnType<typeof overview>>> url="overview">
      {(d) => (
        <>
          <div className="kpi">
            {Object.entries(d.stats).map(([name, v]) => (
              <div key={name}>
                <div>{name}</div>
                <b>{v.toLocaleString("en-US")}</b>
              </div>
            ))}
          </div>
          <section className="box">
            <div className="between">
              <h2>Last 14 days</h2>
              <span className="lime">New users</span>
              <span style={{ color: "#e39d46" }}>Receipts</span>
            </div>
            <div className="chart">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.chart}>
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                  <YAxis width={34} />
                  <Tooltip
                    contentStyle={{ background: "var(--surface)" }}
                    cursor={false}
                  />
                  <Bar dataKey="users" fill="var(--accent)" />
                  <Bar dataKey="receipts" fill="#e39d46" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
          <div className="box">
            Tracker · {d.stats["Tracker requests"]} / {d.quota}
            <progress max={d.quota} value={d.stats["Tracker requests"]} />
            {d.usage.map((x) => (
              <div key={x.key} className="between">
                {x.key}
                <b>{x.count}</b>
              </div>
            ))}
          </div>
        </>
      )}
    </Load>
  );
}
type Row = Directory["rows"][number];
function Users(props: Props) {
  const [args, set] = useState({} as Record<string, string>),
    [selected, mark] = useState<string[]>([]);
  const change = (key: string, value: string) => {
    set((old) => ({ ...old, page: "1", [key]: value }));
    mark([]);
  };
  const query = new URLSearchParams(
    Object.entries(args).filter(([, v]) => v),
  ).toString();
  const page = Number(args.page || 1);
  const filters: Record<string, readonly string[]> = {
    role: roles,
    status: ["ACTIVE", "VIP", "BANNED", "SUSPENDED"],
    country: regions,
    key: ["yes", "no"],
    multi: ["yes", "no"],
  };
  const labels: Record<string, string> = {
    key: "Active API key",
    multi: "Shared IP",
    role: "Role",
    country: "Country",
    status: "Status",
  };
  return (
    <>
      <form className="row" onSubmit={(e) => change("q", fields(e).q)}>
        <input
          name="q"
          maxLength={100}
          placeholder="Name, wallet or email"
          aria-label="Search users"
        />
        <button>Search</button>
        {props.level >= 3 && (
          <a className="btn" href={"/api/admin/csv?" + query}>
            CSV ↓
          </a>
        )}
      </form>
      <div className="row">
        {Object.entries(filters).map(([k, list]) => (
          <select
            key={k}
            aria-label={labels[k]}
            onChange={(e) => change(k, e.target.value)}
            value={args[k] || ""}
          >
            <option value="">{labels[k]}</option>
            {list.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        ))}
      </div>
      {!!selected.length && <UserActions {...props} ids={selected} />}
      <Load<Directory> url={"users?" + query}>
        {(d) => (
          <>
            <Grid
              data={d.rows}
              selected={selected}
              mark={mark}
              sort={(k) => {
                const dir =
                  args.sort === k && args.dir === "desc" ? "asc" : "desc";
                set({ ...args, dir, sort: k, page: "1" });
                mark([]);
              }}
              order={args}
            />
            <div className="between">
              <button
                disabled={page <= 1}
                onClick={() => change("page", String(page - 1))}
              >
                ← Previous
              </button>
              <span>
                {d.total} users · {page} /{" "}
                {Math.max(1, Math.ceil(d.total / 15))}
              </span>
              <button
                disabled={page * 15 >= d.total}
                onClick={() => change("page", String(page + 1))}
              >
                Next →
              </button>
            </div>
          </>
        )}
      </Load>
    </>
  );
}
function Grid({
  data,
  selected,
  mark,
  sort,
  order,
}: {
  data: Row[];
  selected: string[];
  mark: (ids: string[]) => void;
  sort: (key: string) => void;
  order: Record<string, string>;
}) {
  const head = (k: string, label: string) => (
    <button onClick={() => sort(k)}>
      {label}
      {(order.sort || "createdAt") === k
        ? order.dir === "asc"
          ? " ↑"
          : " ↓"
        : " ↕"}
    </button>
  );
  const columns: ColumnDef<Row>[] = [
    {
      id: "select",
      header: () => (
        <input
          type="checkbox"
          aria-label="Select page"
          checked={!!data.length && data.length === selected.length}
          onChange={(e) => mark(e.target.checked ? data.map((r) => r.id) : [])}
        />
      ),
      cell: ({ row: { original: u } }) => (
        <input
          type="checkbox"
          aria-label={"Select " + short(u.walletAddress)}
          checked={selected.includes(u.id)}
          onChange={(e) =>
            mark(
              e.target.checked
                ? [...selected, u.id]
                : selected.filter((v) => v !== u.id),
            )
          }
        />
      ),
    },
    {
      accessorKey: "walletAddress",
      header: () => head("walletAddress", "Wallet"),
      cell: ({ row: { original: u } }) => (
        <Link className="lime" href={"/admin/users/" + u.id}>
          <Flag country={u.countryCode} />{" "}
          {u.displayName || short(u.walletAddress)} ↗
        </Link>
      ),
    },
    { accessorKey: "role", header: "Role" },
    { accessorKey: "status", header: "Status" },
    { accessorKey: "xpBalance", header: () => head("xpBalance", "XP") },
    { accessorKey: "eloRating", header: () => head("eloRating", "Elo") },
    ...(["createdAt", "lastSeenAt"] as const).map((k) => ({
      accessorKey: k,
      header: () => head(k, k === "createdAt" ? "Created" : "Last seen"),
      accessorFn: (u: Row) => date(u[k]),
    })),
  ];
  const table = useReactTable({
    columns,
    data,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    manualPagination: true,
    getRowId: (r) => r.id,
  });
  return (
    <div className="scroll">
      <table>
        <thead>
          {table.getHeaderGroups().map((g) => (
            <tr key={g.id}>
              {g.headers.map((h) => (
                <th key={h.id}>
                  {flexRender(h.column.columnDef.header, h.getContext())}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((r) => (
            <tr key={r.id}>
              {r.getVisibleCells().map((c) => (
                <td key={c.id}>
                  {flexRender(c.column.columnDef.cell, c.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!data.length && <p>No users match these filters.</p>}
    </div>
  );
}
function UserActions({ ids, level, send }: Props & { ids: string[] }) {
  const actions =
    level >= 3
      ? [
          "suspend",
          "ban",
          "unban",
          "revoke",
          "tag",
          "notify",
          "bot",
          "human",
          "pro",
          "free",
        ]
      : level === 2
        ? ["suspend"]
        : [];
  return actions.length ? (
    <div className="row">
      <span>{ids.length} selected</span>
      {actions.map((action) => (
        <button
          key={action}
          onClick={() =>
            send(
              { op: "users", action, ids },
              action === "tag"
                ? "Tag"
                : action === "notify"
                  ? "Notification"
                  : "Reason for " + action,
            )
          }
        >
          {action === "revoke" ? "Revoke all sessions" : action}
        </button>
      ))}
    </div>
  ) : null;
}
function Person({ id, level, send }: Props & { id: string }) {
  return (
    <Load<
      Profile & { shared: number; notes: { id: string; content: string }[] }
    >
      url={"person?id=" + encodeURIComponent(id)}
    >
      {(u) => (
        <>
          <div className="box">
            <div className="row">
              <Avatar address={u.walletAddress} />
              <h2>{u.displayName || short(u.walletAddress)}</h2>
              <Flag country={u.countryCode} />
              <CopyText text={u.walletAddress} />
              <span>
                {u.role} · {u.status} · Tier {u.tier}
              </span>
            </div>
            <span>
              {u.xpBalance} XP · {u.eloRating} Elo · {u.scanCredits} credits ·{" "}
              {u.tags.join(" / ")}
            </span>
            <small>
              {[
                u.email,
                u.xHandle,
                u.telegram,
                u.banReason,
                u.bannedUntil && date(u.bannedUntil),
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
            {!!u.shared && (
              <p className="warn">
                {u.shared} sessions from other accounts share this IP. Review
                before acting.
              </p>
            )}
            <UserActions ids={[id]} level={level} send={send} />
            {level === 4 && (
              <form
                className="row"
                onSubmit={(e) => send({ op: "role", id, ...fields(e) })}
              >
                <select aria-label="Role" name="role" defaultValue={u.role}>
                  {roles.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
                <button>Change role</button>
              </form>
            )}
            {level >= 3 && (
              <form
                className="row"
                onSubmit={(e) => {
                  const f = fields(e);
                  send({
                    op: "ledger",
                    id,
                    amount: Number(f.amount),
                    asset: f.asset,
                  });
                }}
              >
                <select name="asset" aria-label="Asset">
                  <option>XP</option>
                  <option>SCAN_CREDIT</option>
                  <option>ELO</option>
                </select>
                <input
                  type="number"
                  placeholder="Signed amount"
                  aria-label="Signed amount"
                  required
                  name="amount"
                  min={-100000}
                  max={100000}
                />
                <button>Post entry</button>
              </form>
            )}
            <button
              onClick={() => send({ op: "note", id }, "Private staff note")}
            >
              Add staff note
            </button>
            {u.notes.map((n) => (
              <p key={n.id}>{n.content}</p>
            ))}
          </div>
          <History u={u} admin />
        </>
      )}
    </Load>
  );
}
const numeric = {
  ttl: "P&L TTL · min",
  archiveTtl: "All-time TTL · min",
  heliusTtl: "Helius TTL · min",
  priceTtl: "Jupiter TTL · min",
  guest: "Guest / min",
  user: "Member / min",
  pro: "Pro / min",
  god: "GODMODE · ROI %",
  exit: "EXIT LIQUIDITY · ROI %",
  quota: "Tracker / month",
};
function Config({ level, send }: Props) {
  return (
    <Load<Policy> url="settings">
      {(p) => (
        <>
          <form
            className="box"
            key={JSON.stringify(p.config)}
            onSubmit={(e) => {
              const f = fields(e);
              const config: Settings = {
                ...p.config,
                banner: f.banner,
                watermark: f.watermark,
                weights: [+f.w0, +f.w1, +f.w2, +f.w3],
              };
              for (const k of Object.keys(numeric) as (keyof typeof numeric)[])
                config[k] = +f[k];
              send({ op: "settings", config });
            }}
          >
            <h2>Cache, limits & verdicts</h2>
            <div className="split tight">
              {Object.entries(numeric).map(([k, label]) => (
                <label key={k} className="formfield">
                  {label}
                  <input
                    type="number"
                    required
                    name={k}
                    defaultValue={p.config[k as keyof typeof numeric]}
                  />
                </label>
              ))}
            </div>
            <h2>Duel weights · sum must equal 100</h2>
            <div className="split tight">
              {["ROI", "Win rate", "Consistency", "Sample / volume"].map(
                (x, i) => (
                  <label key={x} className="formfield">
                    {x}
                    <input
                      name={"w" + i}
                      type="number"
                      min={0}
                      max={100}
                      required
                      defaultValue={p.config.weights[i]}
                    />
                  </label>
                ),
              )}
            </div>
            <label className="formfield">
              Global banner
              <input
                name="banner"
                maxLength={140}
                defaultValue={p.config.banner}
              />
            </label>
            <label className="formfield">
              PNG watermark
              <input
                maxLength={42}
                name="watermark"
                defaultValue={p.config.watermark}
              />
            </label>
            <button className="primary">Save changes</button>
          </form>
          <div className="box">
            <button
              onClick={() =>
                send({ op: "cache" }, "Reason to clear snapshot cache")
              }
            >
              Clear cache
            </button>
            {features.map((id) => (
              <div key={id} className="between">
                <span>{id}</span>
                <button
                  disabled={level < 4}
                  onClick={() =>
                    send(
                      { op: "flag", id, enabled: !p.flags[id] },
                      "Reason to " +
                        (p.flags[id] ? "disable " : "enable ") +
                        id,
                    )
                  }
                >
                  {p.flags[id] ? "ON" : "OFF"}
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </Load>
  );
}
type Token = {
  mintAddress: string;
  symbol: string;
  name: string;
  status: string;
};
function TokenEditor({ send, token }: { send: Send; token?: Token }) {
  return (
    <form className="row" onSubmit={(e) => send({ op: "token", ...fields(e) })}>
      <input
        placeholder="Mint address"
        name="mintAddress"
        readOnly={!!token}
        required
        defaultValue={token?.mintAddress}
        aria-label="Mint address"
      />
      <input
        name="symbol"
        required
        placeholder="Ticker"
        defaultValue={token?.symbol}
        maxLength={15}
        aria-label="Symbol"
      />
      <input
        name="name"
        required
        maxLength={55}
        defaultValue={token?.name}
        placeholder="Token name"
        aria-label="Token name"
      />
      <select name="status" defaultValue={token?.status} aria-label="Status">
        {["VERIFIED", "FLAGGED", "HIDDEN"].map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
      <button>{token ? "Update" : "Add token"}</button>
    </form>
  );
}
function Records({ page, level, send }: Props & { page: string }) {
  if (page === "battles")
    return (
      <>
        {level >= 3 && (
          <form
            className="box"
            onSubmit={(e) => send({ op: "official", ...fields(e) })}
          >
            <h2>Official duel</h2>
            <input
              required
              maxLength={55}
              name="title"
              placeholder="Title"
              aria-label="Title"
            />
            <input
              required
              name="walletA"
              placeholder="Wallet A"
              aria-label="Wallet A"
            />
            <input
              required
              name="walletB"
              placeholder="Wallet B"
              aria-label="Wallet B"
            />
            <div className="row">
              <select name="mode" aria-label="Mode">
                {modes.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              <select name="timeframe" aria-label="Period">
                <option>24h</option>
                <option>7d</option>
              </select>
              <button>Create duel</button>
            </div>
          </form>
        )}
        <Load<(Profile["battles"][number] & { id: string })[]> url={page}>
          {(rows) =>
            rows.map((b) => (
              <div key={b.id} className="box">
                <div className="between">
                  <Link href={"/battles/" + b.slug}>{b.title || b.slug}</Link>
                  <small>
                    {b.type} · {b.status} {b.isFeatured ? " · FEATURED" : ""}
                  </small>
                </div>
                <span>
                  {short(b.walletA)} / {b.walletB ? short(b.walletB) : "OPEN"} ·{" "}
                  {b.timeframe} · {b.mode}
                </span>
                <small>{b.flagsJson?.join(" · ")}</small>
                {b.status !== "CANCELLED" && (
                  <div className="row">
                    {level >= 3 && !b.isFeatured && (
                      <button
                        onClick={() =>
                          send({ op: "battle", id: b.id, action: "feature" })
                        }
                      >
                        Feature
                      </button>
                    )}
                    {level >= 3 && b.type === "INSTANT" && (
                      <button
                        onClick={() =>
                          send({
                            op: "battle",
                            id: b.id,
                            action: "recalculate",
                          })
                        }
                      >
                        Recalculate
                      </button>
                    )}
                    {level >= 2 &&
                      (b.status !== "FINISHED" || b.type === "INSTANT") && (
                        <button
                          onClick={() =>
                            send({ op: "battle", id: b.id, action: "cancel" })
                          }
                        >
                          Disqualify & cancel
                        </button>
                      )}
                  </div>
                )}
              </div>
            ))
          }
        </Load>
      </>
    );
  if (page === "tokens")
    return (
      <>
        <section className="box">
          <TokenEditor send={send} />
        </section>
        <Load<Token[]> url={page}>
          {(rows) =>
            rows.map((v) => (
              <TokenEditor key={v.mintAddress} send={send} token={v} />
            ))
          }
        </Load>
      </>
    );
  if (page === "receipts")
    return (
      <Load<
        {
          id: string;
          slug: string;
          isHidden: boolean;
          viewsCount: number;
          verdictStamp: string;
          walletAddress: string;
        }[]
      >
        url={page}
      >
        {(rows) =>
          rows.map((r) => (
            <div key={r.id} className="listline">
              <b>
                {r.isHidden ? (
                  r.slug
                ) : (
                  <Link className="lime" href={"/r/" + r.slug}>
                    {r.slug} ↗
                  </Link>
                )}
              </b>
              <span>
                {short(r.walletAddress)} · {r.verdictStamp} · {r.viewsCount}
              </span>
              {level >= 2 && (
                <button
                  onClick={() =>
                    send({ op: "receipt", id: r.id, hidden: !r.isHidden })
                  }
                >
                  {r.isHidden ? "Restore" : "Hide"}
                </button>
              )}
            </div>
          ))
        }
      </Load>
    );
  if (page === "support")
    return (
      <Load<Profile["tickets"]> url={page}>
        {(rows) =>
          rows.map((r) => (
            <section key={r.id} className="box">
              <Link href={"/admin/users/" + r.userId}>
                {r.subject} · {r.status}
              </Link>
              {r.messages.map((m) => (
                <div key={m.id}>
                  <small>
                    {m.authorId === r.userId ? "User" : "Staff"} ·{" "}
                    {date(m.createdAt)}
                  </small>
                  <p>{m.content}</p>
                </div>
              ))}
              {r.status !== "CLOSED" && (
                <div className="row">
                  {[false, true].map((close) => (
                    <button
                      key={String(close)}
                      onClick={() =>
                        send(
                          { op: "reply", id: r.id, close },
                          "Message to user",
                        )
                      }
                    >
                      {close ? "Reply & close" : "Reply"}
                    </button>
                  ))}
                </div>
              )}
            </section>
          ))
        }
      </Load>
    );
  if (page === "audit")
    return (
      <Load<
        {
          id: string;
          actorId: string;
          action: string;
          targetId: string;
          reason: string;
          createdAt: string;
          beforeJson: unknown;
          afterJson: unknown;
        }[]
      >
        url={page}
      >
        {(rows) =>
          rows.map((v) => (
            <details className="box" key={v.id}>
              <summary>
                {date(v.createdAt)} · {v.action} · {v.reason}
              </summary>
              <p>
                {v.actorId} → {v.targetId}
              </p>
              <div className="split tight">
                <pre>
                  Before{"\n"}
                  {JSON.stringify(v.beforeJson, null, 2)}
                </pre>
                <pre>
                  After{"\n"}
                  {JSON.stringify(v.afterJson, null, 2)}
                </pre>
              </div>
            </details>
          ))
        }
      </Load>
    );
  return (
    <Load<Record<string, unknown>> url="system">
      {(data) => (
        <div className="box">
          {Object.entries(data).map(([k, v]) => (
            <div key={k}>
              <b>{k}</b>
              <pre>
                {typeof v === "boolean"
                  ? v
                    ? "Configured"
                    : "No key"
                  : JSON.stringify(v, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      )}
    </Load>
  );
}
