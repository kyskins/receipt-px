"use client";
import { useState } from "react";
import { Receipt } from "pixelarticons/react/Receipt.js";
import { Crown } from "pixelarticons/react/Crown.js";
import { Sword } from "pixelarticons/react/Sword.js";
import { Shield } from "pixelarticons/react/Shield.js";
import { Zap } from "pixelarticons/react/Zap.js";
import { Fire } from "pixelarticons/react/Fire.js";
import { Heart } from "pixelarticons/react/Heart.js";
import { Trophy } from "pixelarticons/react/Trophy.js";
import { Flag } from "pixelarticons/react/Flag.js";
import { Wallet } from "pixelarticons/react/Wallet.js";
import { Users } from "pixelarticons/react/Users.js";
import { Lock } from "pixelarticons/react/Lock.js";
import { playRank, wake } from "@/lib/sfx";
import { usd } from "@/lib/model";
import type { PublicProfile, PublicBalance } from "@/lib/social";
import { useApp, useData } from "./shell";
import { Modal } from "./ui";
type Medal = PublicProfile["achievements"][number];
const art: Record<string, typeof Trophy> = {
  FIRST_PRINT: Receipt,
  GOAT_UNLOCKED: Crown,
  GIANT_SLAYER: Sword,
  SURVIVED_BOTTOM: Shield,
  LOYAL_CLAN: Users,
  MULTI_WALLET: Wallet,
  SPREE_3: Fire,
  GODLIKE_10: Zap,
  HALL_BOLD: Flag,
  WAR_HERO: Trophy,
  CROWD_FAVORITE: Heart,
};
export function CombinedBalance({ handle }: { handle: string }) {
  const { t } = useApp(),
    q = useData<PublicBalance>(
      "users/" + encodeURIComponent(handle) + "/balance",
      true,
    ),
    v = q.data;
  return (
    <div className="balanceStrip">
      <small>
        <Lock className="pixel-icon" aria-hidden />
        {v?.limited
          ? t("ЧАСТИЧНЫЙ БАЛАНС", "PARTIAL BALANCE")
          : t("ОБЩИЙ БАЛАНС", "COMBINED BALANCE")}
      </small>
      {q.isError || (!q.isLoading && v?.usd == null) ? (
        <button className="link" onClick={() => q.refetch()}>
          {t("Нет данных · Повторить", "Unavailable · Retry")}
        </button>
      ) : (
        <>
          <strong>{usd(v?.usd)}</strong>
          <small>
            {v ? v.time.slice(11, 16) + " UTC" : t("Проверка…", "Checking…")}
          </small>
        </>
      )}
      <span>
        {t(
          "Подтверждённые активы · Адреса скрыты",
          "Verified portfolio · Addresses private",
        )}
      </span>
    </div>
  );
}
function Print({
  medal,
  owner,
  full = false,
}: {
  medal: Medal;
  owner: string;
  full?: boolean;
}) {
  const { t } = useApp(),
    Icon = art[medal.key] ?? Trophy;
  return (
    <span className={"awardPaper " + medal.rarity + (full ? " expanded" : "")}>
      <span className="awardTop">
        <span>PX / {medal.rarity}</span>
        <span>{medal.pinned ? t("ЗАКР.", "PINNED") : full ? "✓" : "↗"}</span>
      </span>
      <span className="medalArt">
        <Icon className="pixel-icon" aria-hidden />
      </span>
      <b>{medal.title}</b>
      {full && (
        <>
          <span className="awardBody">{medal.description}</span>
          <span className="awardTop">
            <span>{t("ИГРОК", "PLAYER")}</span>
            <strong>{owner}</strong>
          </span>
        </>
      )}
      <span className="awardTop awardDate">
        <span>{t("ПОЛУЧЕНО", "EARNED")}</span>
        <time dateTime={medal.unlockedAt}>{medal.unlockedAt.slice(0, 10)}</time>
      </span>
      {full && (
        <>
          <span className="awardCode" aria-hidden />
          <span className="awardId">RECEIPT.PX / {medal.key}</span>
        </>
      )}
    </span>
  );
}
export function Cabinet({ user }: { user: PublicProfile }) {
  const { t } = useApp(),
    [selected, select] = useState<Medal>();
  return (
    <section className="stack cabinet">
      <div className="between">
        <h2>{t("Достижения", "Achievements")}</h2>
        <small>
          {String(user.achievements.length).padStart(2, "0")} /{" "}
          {t("ПОЛУЧЕНО", "UNLOCKED")}
        </small>
      </div>
      {user.achievements.length ? (
        <div className="awardGrid">
          {user.achievements.map((a) => (
            <button
              type="button"
              key={a.key}
              onClick={() => {
                select(a);
                wake();
                playRank(
                  a.key === "GOAT_UNLOCKED"
                    ? "GOAT"
                    : a.rarity === "EPIC"
                      ? "WHALE"
                      : "DECENT",
                );
              }}
            >
              <Print owner={user.name} medal={a} />
            </button>
          ))}
        </div>
      ) : (
        <p>{t("Пока нет достижений.", "No achievements unlocked yet.")}</p>
      )}
      {selected && (
        <Modal
          title={t("Чек достижения", "Achievement receipt")}
          close={() => select(undefined)}
        >
          <Print medal={selected} owner={user.name} full />
        </Modal>
      )}
    </section>
  );
}
