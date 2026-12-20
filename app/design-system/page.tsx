"use client";
import { useState } from "react";
import { useApp, CopyText } from "@/components/shell";
import { Avatar, Flag, Tabs, ThemeSwitch } from "@/components/ui/pixel";
import { frames, regions, type Frame } from "@/lib/model";
import { Modal } from "@/components/ui";
export default function Design() {
  const { t } = useApp(),
    [period, set] = useState<Frame>("7d"),
    [open, toggle] = useState(false);
  return (
    <main className="wrap page stack">
      <small>RECEIPT.PX / UI</small>
      <h1>{t("Дизайн-система", "Design system")}</h1>
      <div className="split tight">
        <section className="box">
          <h2>Tiny5 · Чеки</h2>
          <p>Geist Sans / 16</p>
          <div className="mono">Geist Mono · 0123456789</div>
          <div className="row">
            <span className="lime">+$1,024.00</span>
            <span className="loss">−3.20%</span>
            <span className="tag">CONFIRMED</span>
            <ThemeSwitch label="Theme" />
          </div>
          <div className="row">
            {regions.map((c) => (
              <Flag key={c} country={c} />
            ))}
          </div>
        </section>
        <section className="box">
          <Tabs items={frames} value={period} set={set} />
          <div className="row">
            {frames.map((f, i) => (
              <Avatar address={String(i)} key={f} />
            ))}
            <CopyText text="RECEIPT.PX" />
          </div>
          <button className="primary" onClick={() => toggle(true)}>
            {t("Открыть окно", "Open dialog")}
          </button>
          <button disabled>{t("Недоступно", "Disabled")}</button>
        </section>
      </div>
      {open && (
        <Modal close={() => toggle(false)} title={period}>
          <button onClick={() => toggle(false)}>{t("Закрыть", "Close")}</button>
        </Modal>
      )}
    </main>
  );
}
