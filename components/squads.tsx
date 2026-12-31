"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useApp, useData, useAction, CopyText } from "./shell";
import { Avatar, Flag, Tabs } from "./ui/pixel";
import { State, Modal } from "./ui";
import { preset, type Emblem, events } from "@/lib/game-config";
import { regions, usd, date } from "@/lib/model";
import type { SquadInfo, SquadDirectory } from "@/lib/squads";
type Team = SquadDirectory[number];
export function Crest({ data }: { data: unknown }) {
  const e = data as Emblem;
  return (
    <svg
      viewBox="0 0 8 8"
      width={48}
      height={48}
      className="pixel-icon crest"
      aria-hidden
    >
      {e.pixels.map((v, i) =>
        v ? (
          <rect
            key={i}
            x={i % 8}
            y={i >> 3}
            width={1}
            height={1}
            fill={v === 1 ? e.primary : e.secondary}
          />
        ) : null,
      )}
    </svg>
  );
}
const policies = ["OPEN", "APPROVAL", "INVITE_ONLY"] as const;
const tier = (n: number) =>
  ["WOOD", "IRON", "SILVER", "PLATINUM", "GOAT SQUAD"][
    Math.min(4, Math.floor((n - 1) / 5))
  ];
function values(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
}
function Editor({ s }: { s?: SquadInfo }) {
  const router = useRouter(),
    [art, set] = useState(s ? (s.emblemJson as Emblem) : preset(0)),
    { run, busy } = useAction(),
    { t } = useApp();
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        const data = values(e);
        void run<{ handle: string }>(
          "squads",
          {
            op: s ? "update" : "create",
            id: s?.id,
            form: { ...data, emblemJson: art },
          },
          (r) => router.push("/squad/" + r.handle),
        );
      }}
    >
      <div className="row">
        <div className="emblemEditor">
          {art.pixels.map((v, i) => (
            <button
              aria-label={"Pixel " + (i + 1)}
              key={i}
              type="button"
              style={{
                background:
                  v === 1
                    ? art.primary
                    : v === 2
                      ? art.secondary
                      : "var(--line)",
              }}
              onClick={() =>
                set({
                  ...art,
                  pixels: art.pixels.map((n, k) => (i === k ? (n + 1) % 3 : n)),
                })
              }
            />
          ))}
        </div>
        <div className="stack">
          <small>8 × 8 / EMBLEM</small>
          <div className="row">
            {["primary", "secondary"].map((k, i) => (
              <input
                key={k}
                aria-label={k}
                type="color"
                value={i ? art.secondary : art.primary}
                onChange={(e) => set({ ...art, [k]: e.target.value })}
              />
            ))}
          </div>
          <div className="presets">
            {Array.from({ length: 6 }, (_, i) => (
              <button
                type="button"
                key={i}
                onClick={() => set(preset(i))}
                aria-label={"Preset " + (i + 1)}
              >
                <Crest data={preset(i)} />
              </button>
            ))}
          </div>
        </div>
      </div>
      <label>
        Name
        <input
          required
          minLength={2}
          maxLength={36}
          name="name"
          defaultValue={s?.name}
        />
      </label>
      <div className="split tight">
        <label>
          @handle
          <input
            required
            minLength={3}
            maxLength={20}
            name="handle"
            defaultValue={s?.handle}
          />
        </label>
        <label>
          [TAG]
          <input
            pattern="[a-zA-Z0-9]{2,6}"
            required
            maxLength={6}
            name="tag"
            defaultValue={s?.tag}
          />
        </label>
      </div>
      <div className="split tight">
        <label>
          Region
          <select name="countryCode" defaultValue={s?.countryCode ?? "US"}>
            {regions.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        <label>
          Access
          <select name="joinPolicy" defaultValue={s?.joinPolicy}>
            {policies.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Description
        <input
          name="description"
          maxLength={280}
          defaultValue={s?.description ?? ""}
        />
      </label>
      <label>
        Message of the day
        <input maxLength={140} name="motd" defaultValue={s?.motd ?? ""} />
      </label>
      <button className="primary" disabled={busy}>
        {s ? t("Сохранить", "Save squad") : t("Создать сквад", "Create squad")}
      </button>
    </form>
  );
}
export function Directory() {
  const { t, login, me } = useApp(),
    q = useData<SquadDirectory>("squads"),
    [open, show] = useState(false),
    [find, search] = useState(""),
    [country, region] = useState(""),
    [policy, filter] = useState(""),
    [level, min] = useState(1),
    [size, max] = useState(200);
  const [sort, by] = useState("Weekly XP"),
    rank = (s: Team) =>
      sort === "Level"
        ? s.level
        : sort === "Balance"
          ? (s.balance ?? -1)
          : sort === "War wins"
            ? s.winsCount
            : s.weekly;
  const rows = q.data
    ?.filter(
      (s) =>
        (!policy || s.joinPolicy === policy) &&
        (!country || country === s.countryCode) &&
        s.level >= level &&
        s._count.members <= size &&
        [s.name, s.tag, s.handle].some((x) =>
          x.toLowerCase().includes(find.toLowerCase().replace(/[@[\]]/g, "")),
        ),
    )
    .sort((a, b) => rank(b) - rank(a) || b.totalXp - a.totalXp);
  return (
    <main className="wrap page stack">
      <small className="eyebrow">RECEIPT.PX / CLAN DRAFT</small>
      <div className="between">
        <h1>{t("Сквады", "Squads")}</h1>
        <button className="primary" onClick={() => (me ? show(true) : login())}>
          + {t("Создать сквад", "Create squad")}
        </button>
      </div>
      <section className="box stack">
        <div className="filters">
          <label>
            Search
            <input
              type="search"
              placeholder="@handle, [TAG] or name"
              value={find}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <label>
            Region
            <select value={country} onChange={(e) => region(e.target.value)}>
              <option value="">All regions</option>
              {regions.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label>
            Access
            <select value={policy} onChange={(e) => filter(e.target.value)}>
              <option value="">Any</option>
              {policies.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label>
            Min. level
            <input
              type="number"
              min="1"
              value={level}
              onChange={(e) => min(+e.target.value)}
            />
          </label>
          <label>
            Max. size
            <input
              type="number"
              min="1"
              max="200"
              value={size}
              onChange={(e) => max(+e.target.value)}
            />
          </label>
        </div>
        <div className="between">
          <Tabs
            items={["Weekly XP", "Level", "Balance", "War wins"]}
            value={sort}
            set={by}
          />
          <small>{rows?.length ?? "—"} SQUADS</small>
        </div>
        <div className="stack squadResults">
          <State loading={q.isLoading} error={q.error} retry={q.refetch} />
          {rows?.map((s, i) => (
            <Link key={s.id} className="squadRow" href={"/squad/" + s.handle}>
              <small>#{i + 1}</small>
              <Crest data={s.emblemJson} />
              <div>
                <b>
                  [{s.tag}] {s.name}
                </b>
                <small>
                  @{s.handle} · <Flag country={s.countryCode} /> {s.countryCode}
                </small>
              </div>
              <span>
                LV {s.level} · {tier(s.level)}
              </span>
              <span>
                {s._count.members}/{s.maxMembers} · {s.joinPolicy}
              </span>
              <b className="lime">
                {sort === "Balance"
                  ? usd(s.balance)
                  : rank(s).toLocaleString("en-US")}
              </b>
            </Link>
          ))}
          {rows && !rows.length && (
            <div className="emptyLeague">
              <Crest data={preset(0)} />
              <h2>{q.data?.length ? "No matches" : "Start the first squad"}</h2>
              <p>
                {q.data?.length
                  ? "Try a different handle or region."
                  : "Choose a tag, draw an emblem and invite your team to a 5×5 draft."}
              </p>
            </div>
          )}
        </div>
        {sort === "Balance" && (
          <small>
            Latest visible, verified single-wallet SOL snapshots · each address
            counted once
          </small>
        )}
      </section>
      {open && (
        <Modal
          title={t("Создать сквад", "Create squad")}
          close={() => show(false)}
        >
          {!me?.username ? (
            <Link className="btn" href="/profile">
              Choose your @username first →
            </Link>
          ) : (
            <Editor />
          )}
        </Modal>
      )}
    </main>
  );
}
function Hooks({ s }: { s: SquadInfo }) {
  const [provider, choose] = useState("DISCORD"),
    { run, busy } = useAction();
  return (
    <div className="stack">
      <h2>Integrations</h2>
      {s.hooks.map((h) => (
        <div className="box stack" key={h.id}>
          <b>
            {h.label} · {h.targetMasked}
          </b>
          <small>
            {h.provider} · {h.lastError || h.lastStatus || "No attempts yet"}{" "}
            {h.lastSentAt ? date(h.lastSentAt) : ""}
          </small>
          <div className="row">
            {["test", "toggle", "removeHook"].map((op, i) => (
              <button
                key={op}
                disabled={busy || (i === 0 && !h.isEnabled)}
                onClick={() => run("squads", { op, id: s.id, target: h.id })}
              >
                {
                  [
                    "Send test message",
                    h.isEnabled ? "Disable" : "Enable",
                    "Remove",
                  ][i]
                }
              </button>
            ))}
          </div>
        </div>
      ))}
      <form
        autoComplete="off"
        className="box stack"
        onSubmit={(e) => {
          const el = e.currentTarget,
            f = new FormData(el),
            data = values(e);
          void run(
            "squads",
            {
              op: "hook",
              id: s.id,
              label: data.label,
              events: f.getAll("events"),
              destination:
                provider === "DISCORD"
                  ? { provider, url: data.url }
                  : { provider, botToken: data.botToken, chatId: data.chatId },
            },
            () => el.reset(),
          );
        }}
      >
        <Tabs items={["DISCORD", "TELEGRAM"]} value={provider} set={choose} />
        <label>
          Label
          <input name="label" maxLength={36} required />
        </label>
        {provider === "DISCORD" ? (
          <label>
            Discord webhook URL
            <input type="password" name="url" required />
          </label>
        ) : (
          <>
            <label>
              Bot token
              <input type="password" name="botToken" required />
            </label>
            <label>
              Chat ID
              <input name="chatId" pattern="-?[0-9]+" required />
            </label>
          </>
        )}
        <div className="row">
          {events.map((k) => (
            <label key={k}>
              <input type="checkbox" name="events" value={k} defaultChecked />
              {k}
            </label>
          ))}
        </div>
        <p>
          Selected events will post to this chat. Anyone in the chat may see
          squad milestones.
        </p>
        <button className="primary" disabled={busy}>
          Enable webhook
        </button>
      </form>
    </div>
  );
}
export function SquadPage({
  handle,
  invite,
  origin,
}: {
  handle: string;
  invite?: string;
  origin: string;
}) {
  const router = useRouter(),
    { me, login, t } = useApp(),
    q = useData<SquadInfo>("squads/" + encodeURIComponent(handle), true),
    s = q.data,
    [tab, set] = useState("Overview"),
    [confirm, ask] = useState(""),
    { run, busy } = useAction();
  if (!s)
    return (
      <main className="wrap page">
        <State error={q.error} retry={q.refetch} loading={q.isLoading} />
      </main>
    );
  const leader = s.role === "LEADER",
    staff = leader || s.role === "OFFICER",
    cmd = (op: string, target?: string) =>
      run("squads", { op, id: s.id, target });
  return (
    <main className="wrap page stack">
      <Link href="/squads" className="eyebrow">
        ← SQUADS / {tier(s.level)}
      </Link>
      <section className="squadHeader box">
        <Crest data={s.emblemJson} />
        <div>
          <h1>
            [{s.tag}] {s.name}
          </h1>
          <div className="row">
            <Flag country={s.countryCode} />
            <CopyText
              text={origin + "/squad/" + s.handle}
              label={"@" + s.handle}
            />
            <small>{s.joinPolicy}</small>
          </div>
        </div>
        <div>
          <small>
            LV {s.level} · {s.totalXp} XP
          </small>
          <div className="meter">
            <i style={{ width: (s.totalXp % 1000) / 10 + "%" }} />
          </div>
        </div>
      </section>
      <div className="row squadTabs">
        <Tabs
          items={[
            "Overview",
            "Members",
            ...(staff ? ["Requests"] : []),
            "Wars",
            ...(leader ? ["Integrations", "Settings"] : []),
          ]}
          value={tab}
          set={set}
        />
      </div>
      <State error={q.error} retry={q.refetch} />
      {tab === "Overview" && (
        <>
          <div className="split tight">
            <section className="box stack">
              <small>MESSAGE OF THE DAY</small>
              <h2>{s.motd || s.name}</h2>
              <p>{s.description}</p>
              <div className="between">
                <strong>{usd(s.balance)}</strong>
                <span>
                  {s.members.length} / {s.maxMembers}
                </span>
                <span>
                  {s.winsCount} W · {s.lossesCount} L
                </span>
              </div>
              <small>
                Verified public SOL snapshots · members · war record
              </small>
              {!s.role && (
                <form
                  className="stack"
                  onSubmit={(e) => {
                    const data = values(e);
                    if (!me) login();
                    else void run("squads", { op: "join", id: s.id, ...data });
                  }}
                >
                  {s.joinPolicy !== "OPEN" && (
                    <label>
                      Invite code
                      <input name="invite" defaultValue={invite} />
                    </label>
                  )}
                  {s.joinPolicy === "APPROVAL" && (
                    <input name="message" placeholder="Message to captains" />
                  )}
                  <button className="primary" disabled={busy}>
                    {!me
                      ? "Connect wallet"
                      : s.joinPolicy === "APPROVAL"
                        ? "Request access"
                        : "Join squad"}
                  </button>
                </form>
              )}
            </section>
            <section className="box stack">
              <small>WEEKLY CONTRACTS</small>
              {s.contracts.map((c) => (
                <div key={c.id}>
                  <div className="between">
                    <b>{c.template.title}</b>
                    <small>
                      {c.currentCount}/{c.targetCount} · +{c.template.xpReward}{" "}
                      XP
                    </small>
                  </div>
                  <div className="meter">
                    <i
                      style={{
                        width:
                          Math.min(
                            100,
                            (c.currentCount * 100) / c.targetCount,
                          ) + "%",
                      }}
                    />
                  </div>
                  <small>
                    {c.template.description} {c.template.rewardFrameKey}
                  </small>
                </div>
              ))}
            </section>
          </div>
          <section className="box stack">
            <h2>Activity</h2>
            {s.activities.map((x, i) => (
              <div key={i} className="between lineItem">
                <span>
                  {x.type.replaceAll("_", " ")}{" "}
                  {x.actorUser?.username && "@" + x.actorUser.username}
                </span>
                <small>{date(x.createdAt)}</small>
              </div>
            ))}
            {!s.activities.length && <p>No squad activity yet.</p>}
          </section>
        </>
      )}
      {tab === "Members" && (
        <section className="box stack">
          {s.members.map((m) => (
            <div key={m.id} className="between lineItem">
              <div className="row">
                <Avatar address={m.avatar} />
                <Link href={"/u/" + m.username}>{m.name}</Link>
                <small>
                  {m.role} · {m.autoClass} · {m.rank} {m.streak} ·{" "}
                  {m.contributed} XP
                </small>
              </div>
              {staff && m.role !== "LEADER" && me?.id !== m.id && (
                <div className="row">
                  {(leader
                    ? [
                        m.role === "MEMBER" ? "promote" : "demote",
                        "transfer",
                        "kick",
                      ]
                    : m.role === "MEMBER"
                      ? ["kick"]
                      : []
                  ).map((op) => (
                    <button
                      key={op}
                      disabled={busy}
                      onClick={() => {
                        if (confirm !== op + m.id) ask(op + m.id);
                        else {
                          void cmd(op, m.id);
                          ask("");
                        }
                      }}
                    >
                      {confirm === op + m.id ? "Confirm " + op : op}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
          {s.role && !leader && (
            <button
              onClick={() =>
                confirm === "leave" ? cmd("leave") : ask("leave")
              }
            >
              {confirm === "leave" ? "Confirm leave" : "Leave squad"}
            </button>
          )}
        </section>
      )}
      {staff && tab === "Requests" && (
        <div className="box stack">
          <div className="row">
            <CopyText
              text={origin + "/squad/" + s.handle + "?invite=" + s.invite}
              label="Copy invite"
            />
            <button onClick={() => cmd("rotate")}>Rotate invite</button>
          </div>
          {!s.requests.length && <p>No pending requests.</p>}
          {s.requests.map((r) => (
            <div key={r.id} className="between">
              <b>@{r.user.username}</b>
              {r.message}
              <button onClick={() => cmd("approve", r.id)}>Approve</button>
              <button onClick={() => cmd("reject", r.id)}>Reject</button>
            </div>
          ))}
        </div>
      )}
      {tab === "Wars" && (
        <section className="box stack">
          <h2>5×5 Clan Draft</h2>
          {staff && (
            <form
              className="row"
              onSubmit={(e) => {
                const data = values(e);
                void run<{ slug: string }>(
                  "wars",
                  { op: "challenge", ...data },
                  (r) => router.push("/squads/war/" + r.slug),
                );
              }}
            >
              <input name="target" placeholder="@handle or [TAG]" required />
              <select name="timeframe">
                <option value="H24">24H</option>
                <option value="D7">7D</option>
              </select>
              <button disabled={busy} className="primary">
                {t("Бросить вызов", "Challenge squad")}
              </button>
            </form>
          )}
          {!s.wars.length && <p>No challenges yet.</p>}
          {s.wars.map((w) => (
            <Link
              key={w.slug}
              className="between lineItem"
              href={"/squads/war/" + w.slug}
            >
              [{w.squadA.tag}] {w.scoreA} : {w.scoreB} [{w.squadB.tag}]{" "}
              <small>
                {w.status} · {w.practice ? "PRACTICE" : w.timeframe}
              </small>
            </Link>
          ))}
        </section>
      )}
      {tab === "Integrations" && leader && <Hooks s={s} />}
      {tab === "Settings" && leader && (
        <div className="box stack">
          <Editor s={s} />
          <form
            className="row"
            onSubmit={(e) => {
              const x = values(e);
              void run("squads", { op: "disband", id: s.id, ...x }, () =>
                router.push("/squads"),
              );
            }}
          >
            <input
              name="confirm"
              placeholder={"Type " + s.handle + " to disband"}
              required
            />
            <button disabled={busy}>Disband permanently</button>
          </form>
        </div>
      )}
    </main>
  );
}
