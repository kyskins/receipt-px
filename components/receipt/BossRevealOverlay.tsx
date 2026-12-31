"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useReducedMotion } from "motion/react";
import { useApp } from "../shell";
import type { Decorations } from "@/lib/ranks";
import { playRank } from "@/lib/sfx";
import { fmt, usd } from "@/lib/model";
function Sparks() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!,
      g = c.getContext("2d");
    if (!g) return;
    c.width = innerWidth;
    c.height = innerHeight;
    const start = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const t = (now - start) / 1000;
      g.clearRect(0, 0, c.width, c.height);
      for (let i = 1; i < 112; i++) {
        const angle = i * 2.4,
          d = (120 + (i % 17) * 34) * t,
          s = i % 3 ? 4 : 8;
        g.fillStyle = ["#facc15", "#fff0a9", "#bd8024"][i % 3];
        g.fillRect(
          4 * Math.floor((c.width / 2 + Math.sin(angle) * d) / 4),
          4 *
            Math.floor((c.height / 2 + Math.cos(angle) * d + 110 * t * t) / 4),
          s,
          s,
        );
      }
      if (t < 2.6) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={ref} aria-hidden />;
}
export function BossRevealOverlay({ d, job }: { d: Decorations; job: string }) {
  const formatted = (v: number | null) =>
    d.rankCurrency === "USDT" && v !== null ? fmt(v) + " USDT" : usd(v);
  const { t } = useApp(),
    reduce = useReducedMotion(),
    [run, start] = useState(0),
    [amount, set] = useState(0),
    rank = d.rank,
    boss = rank?.isBossBanner,
    mini = rank?.key === "WHALE";
  useEffect(() => {
    if (!rank) return;
    const reveal = () => {
      playRank(rank.key);
      if (boss && !reduce) start((n) => n + 1);
    };
    let id = setTimeout(reveal, reduce ? 0 : 1740);
    const replay = () => {
      clearTimeout(id);
      id = setTimeout(reveal, reduce ? 0 : 1740);
    };
    window.addEventListener("px-rank", replay);
    return () => {
      clearTimeout(id);
      window.removeEventListener("px-rank", replay);
    };
  }, [job, boss, rank, reduce]);
  useEffect(() => {
    if (!run || !boss || reduce) return;
    const down = (e: KeyboardEvent) => {
      if (e.key === "Escape") start(0);
    };
    window.addEventListener("keydown", down);
    const id = setTimeout(() => start(0), mini ? 1200 : 2500),
      a = performance.now();
    let f = 0;
    const step = (n: number) => {
      const x = Math.min(1, Math.max(0, (n - a - 300) / (mini ? 380 : 950)));
      set((d.balanceUsd ?? 0) * (1 - (1 - x) ** 3));
      if (x < 1) f = requestAnimationFrame(step);
    };
    f = requestAnimationFrame(step);
    return () => {
      clearTimeout(id);
      cancelAnimationFrame(f);
      window.removeEventListener("keydown", down);
    };
  }, [run, boss, reduce, mini, d.balanceUsd]);
  if (!rank) return null;
  const replayButton = (
    <button
      className="link"
      onClick={() => {
        playRank(rank.key, true);
        if (boss && !reduce) start((n) => n + 1);
      }}
    >
      {t("Повторить со звуком", "Replay with sound")} ↻
    </button>
  );
  if (!boss) return replayButton;
  const subtitle = d.verified ? "BALANCE TIER UNLOCKED" : "CHALLENGER PREVIEW";
  if (reduce)
    return (
      <div className="staticBoss">
        {subtitle} · {rank.label} · {formatted(d.balanceUsd)} {replayButton}
      </div>
    );
  return (
    <>
      {replayButton}
      {!!run &&
        createPortal(
          <div
            className={"bossStage" + (mini ? " mini" : "")}
            key={run}
            role="dialog"
            aria-label={subtitle}
            onClick={() => start(0)}
          >
            {!mini && <Sparks />}
            <div className="goldBand">
              <small>{subtitle}</small>
              <strong>{rank.key}</strong>
              <b>{formatted(amount)}</b>
              <span>
                {t(
                  rank.tagline,
                  rank.key === "GOAT"
                    ? "MARKET LEGEND · BOSS DEFEATED"
                    : rank.key === "WHALE"
                      ? "ONE SWAP MOVES THE MARKET"
                      : rank.tagline,
                )}
              </span>
            </div>
            <button autoFocus onClick={() => start(0)}>
              {t("Пропустить", "Skip")} · ESC
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
