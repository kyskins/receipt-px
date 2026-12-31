"use client";
import Link from "next/link";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, useApp, CopyText } from "./shell";
import { Tabs, Avatar } from "./ui/pixel";
import { State } from "./ui";
import { Sword } from "pixelarticons/react/Sword.js";
import { Lock } from "pixelarticons/react/Lock.js";
import { Printer } from "pixelarticons/react/Printer.js";
import { ArrowRight } from "pixelarticons/react/ArrowRight.js";
import { short } from "@/lib/model";
import {
  roomPattern,
  compare,
  formatSol,
  type Room,
  type BalanceSlip,
} from "@/lib/live";
function useRooms() {
  const [busy, set] = useState(false),
    [error, fail] = useState<Error | null>(null);
  const { me, login } = useApp(),
    router = useRouter(),
    client = useQueryClient();
  async function send(
    op: "create" | "join" | "ready" | "cancel" | "print",
    code?: string,
    currency: "SOL" | "USD" = "SOL",
  ) {
    if (!me) {
      login();
      return;
    }
    if (busy) return;
    set(true);
    fail(null);
    try {
      if (op === "print") {
        const r = await api<BalanceSlip>("rooms", { op, code });
        router.push("/r/" + r.slug);
        return;
      }
      const room = await api<Room>(
        "rooms",
        op === "create" ? { op, currency } : { op, code },
      );
      client.setQueryData(["live", room.code, me.id], room);
      if (op === "create") router.push("/band4band/" + room.code);
    } catch (e) {
      fail(e as Error);
    } finally {
      set(false);
    }
  }
  return { busy, error, send };
}
function Badge() {
  return (
    <div className="eyebrow">
      <span className="solmark">
        <i />
        <i />
        <i />
      </span>{" "}
      LIVE <span className="hair" /> BAND4BAND / 1V1
    </div>
  );
}
function Locked({ name, currency }: { name: string; currency: string }) {
  return (
    <div className="duelPlayer">
      <div className="emptyPlayer">
        <Lock />
      </div>
      <b>{name}</b>
      <small>••• {currency}</small>
    </div>
  );
}
export function Lobby({ join }: { join: boolean }) {
  const { t, me, login, busy: signing } = useApp(),
    [mode, set] = useState<"create" | "join">(join ? "join" : "create"),
    [selection, setCurrency] = useState<"SOL" | "USD">(),
    currency = selection ?? (me && !me.primarySolanaWallet ? "USD" : "SOL"),
    [field, edit] = useState(""),
    [invalid, report] = useState(false);
  const { busy, error, send } = useRooms(),
    router = useRouter();
  return (
    <main className="wrap page stack livePage">
      <div className="between">
        <Badge />
        <div className="row">
          <Link className="btn" href="/watch">
            Watch ↗
          </Link>
          <Link className="btn" href="/stakes">
            Stakes ↗
          </Link>
        </div>
      </div>
      <h1>Band4Band</h1>
      <div className="split tight">
        <div className="box stack">
          <Tabs
            items={["create", "join"] as const}
            value={mode}
            set={set}
            label={(x) =>
              x === "create"
                ? t("Новая комната", "Create room")
                : t("Ввести код", "Join with code")
            }
          />
          {mode === "create" ? (
            <>
              <Tabs
                items={["SOL", "USD"] as const}
                value={currency}
                set={setCurrency}
                label={(v) =>
                  v === "SOL"
                    ? t("Основной · SOL", "Primary · SOL")
                    : t("Портфель · USDT", "Portfolio · USDT")
                }
              />
              <h2>{t("Позовите соперника", "Invite a rival")}</h2>
              <p>
                {currency === "USD"
                  ? t(
                      "Поделитесь ссылкой. После подтверждения оба увидят только суммы в USDT без адресов.",
                      "Share the invite link. Once both players are ready, only USDT totals are revealed. Addresses stay private.",
                    )
                  : t(
                      "Подключите кошелёк и поделитесь ссылкой на приватную комнату. После подтверждения готовности вы оба увидите балансы SOL.",
                      "Connect a wallet and share your private room link. Once you both press Ready, the balances appear together.",
                    )}
              </p>
              {me?.primarySolanaWallet && currency === "SOL" && (
                <div className="row">
                  <Avatar address={me.primarySolanaWallet} />
                  <CopyText text={me.primarySolanaWallet} />
                  <small className="lime">SIWS ✓</small>
                </div>
              )}
              <button
                className="primary"
                disabled={busy || signing}
                onClick={() =>
                  me ? send("create", undefined, currency) : login()
                }
              >
                <Sword />
                {me
                  ? t("Создать комнату", "Create private room")
                  : t("Подключить кошелёк", "Connect wallet")}
              </button>
            </>
          ) : (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const code = field
                  .trim()
                  .replace(/\/$/, "")
                  .split("/")
                  .at(-1)!
                  .toUpperCase();
                if (!roomPattern.test(code)) {
                  report(true);
                  return;
                }
                router.push("/band4band/" + code);
              }}
            >
              <label className="formfield">
                {t("Код или ссылка", "Room code or invitation link")}
                <input
                  required
                  autoComplete="off"
                  value={field}
                  onChange={(e) => {
                    edit(e.target.value);
                    report(false);
                  }}
                  maxLength={250}
                  placeholder={t("Вставить приглашение", "Paste an invite")}
                />
              </label>
              {invalid && (
                <p className="error">
                  {t(
                    "Проверьте код из 16 символов",
                    "Enter a 16-character invite code.",
                  )}
                </p>
              )}
              <button className="primary">
                {t("Открыть комнату", "Open room")}
                <ArrowRight />
              </button>
            </form>
          )}
          <State error={error} />
          <small>
            {t(
              "Только подпись сообщения. Без ставок и переводов.",
              "Message signature only. No bets, deposits or transfers.",
            )}
          </small>
        </div>
        <div className="box arena stack">
          <div className="between">
            <b>1 VS 1</b>
            <span className="tag">30 SEC</span>
          </div>
          <div className="duelGrid">
            <Locked currency={currency} name={t("Вы", "You")} />
            <em>VS</em>
            <Locked currency={currency} name={t("Соперник", "Rival")} />
          </div>
          <div className="meter">
            <i style={{ width: "50%" }} />
          </div>
          <p>
            {currency === "USD"
              ? t(
                  "30 секунд. Учитываем поддерживаемые активы подтверждённых адресов. Адреса для наблюдения исключены. Без полных данных победителя нет.",
                  "30 seconds. Only supported assets at verified addresses count. Watch-only addresses are excluded. No winner if final data is incomplete.",
                )
              : t(
                  "Раунд длится 30 секунд. Побеждает больший баланс SOL на финальном слоте. Оба адреса видны участникам. Токены, стейкинг и WSOL исключены.",
                  "The higher native SOL balance at the final slot wins. Both players can see each other’s addresses. Tokens, staked SOL and wrapped SOL are excluded.",
                )}
          </p>
        </div>
      </div>
    </main>
  );
}
function Clock({ room }: { room: Room }) {
  const { t } = useApp();
  const [server, set] = useState(room.now);
  useEffect(() => {
    const base = performance.now();
    const update = () => set(room.now + performance.now() - base);
    update();
    const timer = setInterval(update, 150);
    return () => clearInterval(timer);
  }, [room.now]);
  const live = room.state === "LIVE",
    count = room.state === "COUNTDOWN";
  const until =
    (count ? room.startsAt : live ? room.endsAt : room.expiresAt) ?? 0;
  const sec = Math.max(0, Math.ceil((until - server) / 1000));
  return (
    <div className="roundTimer">
      {count
        ? t("Раскрытие", "Reveal")
        : live
          ? t("До финиша", "Time left")
          : t("Приглашение", "Invite expires")}{" "}
      <b>
        {String(Math.floor(sec / 60)).padStart(2, "0")}:
        {String(sec % 60).padStart(2, "0")}
      </b>
    </div>
  );
}
export function LiveRound({ code, origin }: { code: string; origin: string }) {
  const { me, t, login, busy: signing } = useApp(),
    { busy, send, error } = useRooms();
  const q = useQuery({
    queryKey: ["live", code, me?.id],
    enabled: !!me,
    queryFn: () => api<Room>("rooms/" + code),
    retry: 1,
    refetchInterval: (x) => {
      const r = x.state.data;
      return !r ||
        r.side === null ||
        ["EXPIRED", "CANCELLED", "FINISHED"].includes(r.state)
        ? false
        : r.state === "WAITING"
          ? 2200
          : 1100;
    },
    gcTime: 0,
  });
  const r = q.data,
    s = r?.sample,
    score = s ? compare(s) : null,
    done = r?.state === "FINISHED",
    open = r?.state === "WAITING" || r?.state === "READY";
  const invite = origin + "/band4band/" + code;
  return (
    <main className="wrap page stack livePage">
      <Badge />
      {r?.show && (
        <Link className="btn" href={"/b4b/" + r.show}>
          Anonymous arena ↗
        </Link>
      )}
      <div className="between">
        <h1>Band4Band</h1>
        <Link className="link" href="/band4band">
          {t("Лобби", "Lobby")} →
        </Link>
      </div>
      {!me ? (
        <section className="box stack">
          <h2>{t("Приглашение на дуэль", "You’re invited")}</h2>
          <p>
            {t(
              "Войдите с кошельком, чтобы открыть комнату. Перед вступлением проверьте режим сравнения.",
              "Sign in to open this private room. Review the comparison mode before joining.",
            )}
          </p>
          <button
            className="primary"
            disabled={signing || me === undefined}
            onClick={login}
          >
            {t("Подключить кошелёк", "Connect wallet")}
          </button>
        </section>
      ) : (
        <State loading={q.isLoading} error={q.error} retry={q.refetch} />
      )}
      {r && me && (
        <section className="box arena stack">
          <div className="between">
            <span className="tag">
              {r.currency} · {r.state}
            </span>
            {(open || r.state === "COUNTDOWN" || r.state === "LIVE") && (
              <Clock room={r} />
            )}
          </div>
          {r.state === "EXPIRED" || r.state === "CANCELLED" ? (
            <>
              <h2>{t("Комната закрыта", "Room closed")}</h2>
              {r.state === "EXPIRED" && r.currency === "USD" && r.endsAt && (
                <p>
                  {t(
                    "Не удалось подтвердить обе итоговые суммы. Победителя нет.",
                    "Could not verify both final totals. No winner.",
                  )}
                </p>
              )}
              <Link href="/band4band" className="btn primary">
                {t("Создать новую", "Start a new room")}
              </Link>
            </>
          ) : r.side === null ? (
            <>
              <h2>{t("Принять вызов?", "Accept the challenge?")}</h2>
              <p>
                {r.currency === "USD"
                  ? t(
                      "Сравним в USDT поддерживаемые активы всех подтверждённых адресов. Соперник увидит только сумму.",
                      "Compare supported assets across all verified addresses. Your rival sees only the USDT total.",
                    )
                  : t(
                      "Соперник увидит адрес вашего кошелька. Сравниваем только нативный SOL, без переводов.",
                      "Your rival will see your wallet address. We compare only native SOL. No funds move.",
                    )}
              </p>
              <button
                className="primary"
                disabled={busy}
                onClick={() => send("join", code)}
              >
                {t("Войти в комнату", "Join room")} ·{" "}
                {r.currency === "USD"
                  ? "USDT"
                  : short(me.primarySolanaWallet ?? "")}
              </button>
            </>
          ) : (
            <>
              <div className="duelGrid">
                {r.players.map((player, i) => (
                  <div key={i} className="duelSeat">
                    {i === 1 && <em>VS</em>}
                    {player ? (
                      <div className="duelPlayer">
                        <Avatar address={player.wallet || code + i} />
                        {player.label && (
                          <b className="seatLabel">{player.label}</b>
                        )}
                        {player.wallet && <CopyText text={player.wallet} />}
                        {player.streak && (
                          <small className="lime">{player.streak}</small>
                        )}
                        <small>
                          {r.side === i
                            ? t("Вы", "You")
                            : t("Соперник", "Rival")}{" "}
                          ·{" "}
                          {open
                            ? player.ready
                              ? t("Готов", "Ready")
                              : t("Ожидание", "Waiting")
                            : "VERIFIED ✓"}
                        </small>
                        <strong className={score?.winner === i ? "lime" : ""}>
                          {s
                            ? "cents" in s
                              ? (Number(s.cents[i]) / 100).toFixed(2) + " USDT"
                              : formatSol(s.lamports[i]) + " SOL"
                            : "••• " + r.currency}
                        </strong>
                      </div>
                    ) : (
                      <Locked
                        currency={r.currency}
                        name={t("Ждём соперника", "Waiting for rival")}
                      />
                    )}
                  </div>
                ))}
              </div>
              <div className="meter">
                <i style={{ width: (score?.share ?? 50) + "%" }} />
              </div>
              {s && (
                <div className="between mono">
                  <small>
                    {"slot" in s
                      ? "SLOT " +
                        s.slot.toLocaleString("en-US") +
                        " · CONFIRMED"
                      : "USDT · PORTFOLIO"}
                  </small>
                  <small>
                    {new Date(s.time).toISOString().slice(11, 19)} UTC
                  </small>
                </div>
              )}
              {r.state === "WAITING" && (
                <>
                  <p>
                    {t(
                      "Поделитесь ссылкой или кодом. Для второго кошелька нужен другой браузер или профиль.",
                      "Send this link or code to your rival. A second wallet needs its own browser or browser profile.",
                    )}
                  </p>
                  <div className="row invitation">
                    <CopyText
                      text={invite}
                      label={t("Скопировать ссылку", "Copy invite link")}
                    />
                    <CopyText text={code} label={code} />
                  </div>
                  {origin.startsWith("http://localhost") && (
                    <small>
                      {t(
                        "Этот адрес доступен только на данном компьютере.",
                        "Local room. This link works on this computer only.",
                      )}
                    </small>
                  )}
                </>
              )}
              {r.state === "READY" && (
                <>
                  <p>
                    {t(
                      "Нажмите «Готов», чтобы показать баланс второму участнику. Отсчёт начнётся, когда оба подтвердят готовность.",
                      "Press Ready to reveal your balance to the other player. The countdown begins once both players agree.",
                    )}
                  </p>
                  <button
                    className="primary"
                    disabled={busy || r.players[r.side]?.ready}
                    onClick={() => send("ready", code)}
                  >
                    {r.players[r.side]?.ready
                      ? t("Ждём соперника", "Waiting for your rival")
                      : t("Готов", "Ready")}
                  </button>
                </>
              )}
              {open && (
                <button
                  className="link"
                  disabled={busy}
                  onClick={() => send("cancel", code)}
                >
                  {t("Закрыть комнату", "Cancel room")}
                </button>
              )}
              {r.state === "COUNTDOWN" && (
                <p role="status">
                  {t(
                    "Балансы появятся одновременно.",
                    "Both balances unlock together.",
                  )}
                </p>
              )}
              {r.currency === "USD" && !open && !done && (
                <small>
                  {t(
                    "Проверяем балансы и котировки. Без полного расчёта раунд завершится без победителя.",
                    "Checking balances and prices. Incomplete final data ends the round without a winner.",
                  )}
                </small>
              )}
              {s && score && (
                <>
                  <h2 aria-live="polite">
                    {score.winner === null
                      ? t("Ничья", "Tie")
                      : done
                        ? score.winner === r.side
                          ? t("Вы победили", "You win")
                          : t("Победил соперник", "Your rival wins")
                        : score.winner === r.side
                          ? t("Вы лидируете", "You lead")
                          : t("Соперник впереди", "Your rival leads")}
                  </h2>
                  <span className="mono">
                    Δ {score.gap} {r.currency === "USD" ? "USDT" : "SOL"}
                  </span>
                </>
              )}
              {done && (
                <>
                  <p>
                    {r.currency === "USD"
                      ? t(
                          "Финальные суммы в USDT. Адреса скрыты.",
                          "Final USDT totals · Addresses private.",
                        )
                      : t(
                          "Чек подтвердит финальный слот. Балансы и адреса останутся в комнате.",
                          "Print a receipt for the final slot. Both balances and addresses stay in this room.",
                        )}
                  </p>
                  <div className="row">
                    {r.currency === "SOL" && (
                      <button
                        disabled={busy}
                        className="primary"
                        onClick={() => send("print", code)}
                      >
                        <Printer />
                        {t("Напечатать мой чек", "Print my receipt")}
                      </button>
                    )}
                    <button
                      disabled={busy}
                      onClick={() => send("create", undefined, r.currency)}
                    >
                      {t("Новый раунд", "New round")}
                    </button>
                  </div>
                </>
              )}
            </>
          )}
          <State error={error} />
        </section>
      )}
    </main>
  );
}
