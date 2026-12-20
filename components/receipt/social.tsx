"use client";
import Link from "next/link";
import type { Social } from "@/lib/social";
import type { Decorations } from "@/lib/ranks";
import { reacts } from "@/lib/game-config";
import { useState } from "react";
import { useApp, useData, useAction, api } from "../shell";
import { State } from "../ui";
import { BossRevealOverlay } from "./BossRevealOverlay";
import { Trophy } from "pixelarticons/react/Trophy.js";
import { Sword } from "pixelarticons/react/Sword.js";
import { Heart } from "pixelarticons/react/Heart.js";
import { Flag } from "pixelarticons/react/Flag.js";
export function ReceiptSocial({
  slug,
  decor,
}: {
  slug: string;
  decor?: Decorations;
}) {
  const { t, toast } = useApp(),
    path = "receipts/" + slug + "/react",
    q = useData<Social>(path),
    [pending, set] = useState<Social>(),
    { busy, run } = useAction(),
    v = pending ?? q.data;
  async function vote(i: number) {
    if (!v || pending) return;
    const type = reacts[i],
      mine = type === v.mine ? undefined : type;
    set({
      ...v,
      mine,
      counts: v.counts.map(
        (n, k) => n + Number(reacts[k] === mine) - Number(reacts[k] === v.mine),
      ),
    });
    try {
      await api(path, { type });
      await q.refetch();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      set(undefined);
    }
  }
  return (
    <div className="stack receiptMeta">
      {decor && (
        <>
          <div className="between">
            <b>
              {decor.author || "UNVERIFIED / LOOKUP"}{" "}
              {decor.multi ? " · MULTI-WALLET" : ""}
            </b>
            <span className="tag">
              {decor.verified ? "VERIFIED" : "LOOKUP ONLY"}
            </span>
          </div>
          {decor.rank && (
            <div
              className="rankStamp"
              style={{ borderColor: decor.rank.colorHex }}
            >
              <strong>{t(decor.rank.label, decor.rank.key)}</strong>{" "}
              {decor.streak} {decor.frameKey}
            </div>
          )}
          <BossRevealOverlay d={decor} job={slug} />
        </>
      )}
      <State error={q.error} retry={q.refetch} loading={q.isLoading} />
      {v && (
        <div className="reactions">
          {[Flag, Trophy, Sword, Heart].map((Icon, i) => (
            <button
              key={reacts[i]}
              aria-pressed={v.mine === reacts[i]}
              disabled={!!pending}
              onClick={() => vote(i)}
            >
              <Icon className="pixel-icon" />
              {reacts[i]} <b>{v.counts[i]}</b>
            </button>
          ))}
        </div>
      )}
      {v?.eligible && !v.submitted && (
        <button disabled={busy} onClick={() => run("hall/submit", { slug })}>
          {t("Отправить в Зал недели", "Submit to this week’s Hall")}
        </button>
      )}
      {v?.submitted && (
        <Link href="/hall">{t("Зал недели", "Weekly Hall")} →</Link>
      )}
    </div>
  );
}
