"use client";
import Link from "next/link";
import { Account } from "./account";
import { useState, type ReactNode, type FormEvent } from "react";
import type { Profile } from "@/lib/profile";
import { useApp, useData, useAction, CopyText } from "./shell";
import { regions, date, short } from "@/lib/model";
import { Avatar, Flag } from "./ui/pixel";
import { Modal, State } from "./ui";
export function fields(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
}
export function Group({
  name,
  children,
  count,
  open = false,
}: {
  name: string;
  children: ReactNode;
  count: number;
  open?: boolean;
}) {
  const { t } = useApp();
  return (
    <details className="box" open={open}>
      <summary>
        {name} · {count}
      </summary>
      <div className="stack">
        {children}
        {!count && <p>{t("Пока пусто", "No entries yet.")}</p>}
      </div>
    </details>
  );
}
export function History({ u, admin = false }: { u: Profile; admin?: boolean }) {
  const { t } = useApp(),
    { run, busy } = useAction(),
    [key, reveal] = useState("");
  const act = (op: string, id: string) => run("profile", { op, id });
  const active = u.sessions.filter(
    (s) => !s.revokedAt && +new Date(s.expiresAt) > u.asOf,
  );
  return (
    <div className="split tight">
      <div className="stack">
        {!admin && (
          <Group
            name="Band4Band"
            count={u.rooms.length}
            open={u.rooms.length > 0}
          >
            {u.rooms.map((r) => (
              <div key={r.code} className="between">
                <span>{date(r.createdAt)}</span>
                <Link href={"/band4band/" + r.code}>
                  {r.currency} · {r.state} →
                </Link>
              </div>
            ))}
          </Group>
        )}
        <Group name={t("Чеки", "Receipts")} count={u.receipts.length} open>
          {u.receipts.map((r) => (
            <div key={r.slug} className="between">
              <span>
                {short(r.walletAddress)} · {r.timeframe}
              </span>
              {r.isHidden ? (
                <span>{t("Скрыт", "Hidden")}</span>
              ) : (
                <Link href={"/r/" + r.slug}>{r.verdictStamp} →</Link>
              )}
            </div>
          ))}
        </Group>
        <Group name={t("Баттлы", "Battles")} count={u.battles.length}>
          {u.battles.map((b) => (
            <Link key={b.slug} href={"/battles/" + b.slug}>
              {b.title ||
                short(b.walletA) +
                  " vs " +
                  (b.walletB ? short(b.walletB) : "?")}{" "}
              · {b.status}
            </Link>
          ))}
        </Group>
        <Group
          name={
            t("Избранное", "Watchlist") +
            " / " +
            { USER: 1, PRO: 3, VIP: 5 }[u.tier] * 10
          }
          count={u.watched.length}
          open
        >
          {!admin && (
            <form
              className="stack"
              onSubmit={(e) => {
                const form = e.currentTarget;
                void run("profile", { op: "watch", ...fields(e) }, () =>
                  form.reset(),
                );
              }}
            >
              <input
                aria-label="Wallet"
                placeholder={t("Кошелёк Solana", "Solana address")}
                name="walletAddress"
                required
              />
              <input
                name="label"
                aria-label="Label"
                maxLength={40}
                placeholder={t("Метка", "Label")}
              />
              <button
                disabled={
                  busy ||
                  u.watched.length >= { USER: 1, PRO: 3, VIP: 5 }[u.tier] * 10
                }
              >
                {t("Отслеживать", "Watch wallet")}
              </button>
            </form>
          )}
          {u.watched.map((w) => (
            <div className="between" key={w.id}>
              <Link href={"/receipt?wallet=" + w.walletAddress}>
                {w.label || short(w.walletAddress)}
              </Link>
              {!admin && (
                <button disabled={busy} onClick={() => act("unwatch", w.id)}>
                  {t("Удалить", "Remove")}
                </button>
              )}
            </div>
          ))}
        </Group>
        <Group name={t("Начисления", "Points ledger")} count={u.ledger.length}>
          {u.ledger.map((l) => (
            <div key={l.id} className="stack">
              <b>
                {l.asset} · {l.amountDelta > 0 ? "+" : ""}
                {l.amountDelta} → {l.balanceAfter}
              </b>
              <span>{l.reason}</span>
              <small>{date(l.createdAt)}</small>
            </div>
          ))}
        </Group>
      </div>
      <div className="stack">
        <Group name={t("Ключи API", "API keys")} count={u.keys.length} open>
          {!admin && (
            <form
              className="stack"
              onSubmit={(e) => {
                const f = e.currentTarget;
                void run<{ key: string }>(
                  "profile",
                  { op: "key", ...fields(e) },
                  (v) => {
                    f.reset();
                    reveal(v.key);
                  },
                );
              }}
            >
              <input
                name="name"
                required
                maxLength={100}
                aria-label="Key name"
                placeholder={t("Название ключа", "Key name")}
              />
              <button disabled={busy}>
                {t("Создать ключ", "Create API key")}
              </button>
              <Link href="/docs">{t("Как подключить", "API guide")} →</Link>
            </form>
          )}
          {u.keys.map((k) => (
            <div className="between" key={k.id}>
              <span>
                {k.name} · {k.prefix}…
              </span>
              {k.revokedAt ? (
                <small>{t("Отозван", "Revoked")}</small>
              ) : (
                !admin && (
                  <button disabled={busy} onClick={() => act("revoke", k.id)}>
                    {t("Отозвать", "Revoke")}
                  </button>
                )
              )}
            </div>
          ))}
        </Group>
        {key && (
          <Modal
            title={t("Скопируйте ключ сейчас", "Copy your key now")}
            close={() => reveal("")}
          >
            <p>
              {t(
                "Ключ показывается только один раз. Храните его на сервере.",
                "This key is shown once. Keep it on your server.",
              )}
            </p>
            <code style={{ overflowWrap: "anywhere" }}>{key}</code>
            <CopyText text={key} label={t("Скопировать ключ", "Copy key")} />
          </Modal>
        )}
        <Group
          name={
            admin
              ? t("История входов", "Sign-in history")
              : t("Активные сессии", "Active sessions")
          }
          count={admin ? u.sessions.length : active.length}
        >
          {(admin ? u.sessions : active).map((s) => (
            <div key={s.id} className="stack">
              <small>
                {date(s.createdAt)} · {s.ip} {s.revokedAt ? "· Revoked" : ""}
              </small>
              <p>{s.userAgent}</p>
              {!admin && (
                <button disabled={busy} onClick={() => act("session", s.id)}>
                  {t("Завершить", "End session")}
                </button>
              )}
            </div>
          ))}
          {!admin && (
            <button
              disabled={busy}
              onClick={() =>
                run("profile", { op: "logout-all" }, () =>
                  location.replace("/"),
                )
              }
            >
              {t("Выйти на всех устройствах", "Sign out of all devices")}
            </button>
          )}
        </Group>
        {!admin && (
          <Group name={t("Поддержка", "Support")} count={u.tickets.length}>
            <form
              className="stack"
              onSubmit={(e) => {
                const f = e.currentTarget;
                void run("profile", { op: "ticket", ...fields(e) }, () =>
                  f.reset(),
                );
              }}
            >
              <input
                name="subject"
                required
                maxLength={100}
                aria-label="Subject"
                placeholder={t("Тема", "Subject")}
              />
              <textarea
                name="content"
                required
                maxLength={1500}
                aria-label="Message"
                placeholder={t("Сообщение", "Message")}
              />
              <button disabled={busy}>
                {t("Создать запрос", "Open ticket")}
              </button>
            </form>
            {u.tickets.map((x) => (
              <div key={x.id}>
                <b>
                  {x.subject} · {x.status}
                </b>
                {x.messages.map((m) => (
                  <p key={m.id}>{m.content}</p>
                ))}
              </div>
            ))}
          </Group>
        )}
      </div>
    </div>
  );
}
export function ProfileView() {
  const { t, logout, me } = useApp(),
    q = useData<Profile>("profile", true),
    u = q.data,
    { run, busy } = useAction();
  return (
    <main className="wrap page stack">
      <div className="between">
        <h1>
          {me?.viewAs
            ? t("Просмотр профиля", "Profile preview")
            : t("Мой профиль", "My profile")}
        </h1>
        {!me?.viewAs && (
          <button onClick={logout}>{t("Выйти", "Sign out")}</button>
        )}
      </div>
      <State error={q.error} retry={q.refetch} loading={q.isLoading} />
      {u && (
        <>
          <div className="row">
            <Avatar address={u.walletAddress} />
            <CopyText text={u.walletAddress} />
            <Flag country={u.countryCode} />
            <span className="tag">
              {u.xpBalance} XP · {u.eloRating} Elo · {u.scanCredits}{" "}
              {t("сканов", "credits")}
            </span>
            {u.badges.map((b) => (
              <b key={b} className="lime">
                {b}
              </b>
            ))}
            {u.role !== "USER" && (
              <Link href="/admin" className="btn">
                Admin →
              </Link>
            )}
            {!me?.viewAs && u.historyAvailable && (
              <a className="btn" download="history.json" href="/api/history">
                Helius JSON ↓
              </a>
            )}
          </div>
          {me?.viewAs ? (
            <div className="box stack">
              <h2>{u.username ? "@" + u.username : short(u.walletAddress)}</h2>
              <p>
                {u.displayName} · {u.bio}
              </p>
              {u.linkedWallets.map((w) => (
                <div className="row" key={w.id}>
                  <CopyText text={w.walletAddress} />
                  {w.isPrimary && <span className="tag">PRIMARY</span>}
                </div>
              ))}
            </div>
          ) : (
            <Account u={u} />
          )}
          {u.inbox.map((n) => (
            <div key={n.id} className="box">
              {n.content}
            </div>
          ))}
          {!me?.viewAs && (
            <form
              className="box"
              onSubmit={(e) => run("profile", { op: "profile", ...fields(e) })}
            >
              <div className="split tight">
                <label className="formfield">
                  {t("Никнейм", "Display name")}
                  <input
                    name="displayName"
                    required
                    maxLength={32}
                    defaultValue={u.displayName ?? ""}
                  />
                </label>
                <label className="formfield">
                  {t("Регион", "Region")}
                  <select
                    name="countryCode"
                    required
                    defaultValue={u.countryCode ?? ""}
                  >
                    <option disabled value="">
                      {t("Выберите страну", "Choose country")}
                    </option>
                    {regions.map((c) => (
                      <option value={c} key={c}>
                        {new Intl.DisplayNames([t("ru", "en")], {
                          type: "region",
                        }).of(c)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="formfield">
                  X
                  <input
                    name="xHandle"
                    maxLength={33}
                    defaultValue={u.xHandle ?? ""}
                  />
                </label>
                <label className="formfield">
                  Telegram
                  <input
                    name="telegram"
                    maxLength={33}
                    defaultValue={u.telegram ?? ""}
                  />
                </label>
              </div>
              <button className="primary" disabled={busy}>
                {t("Сохранить", "Save profile")}
              </button>
            </form>
          )}
          <History key={u.id} u={u} admin={!!me?.viewAs} />
        </>
      )}
    </main>
  );
}
