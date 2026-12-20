"use client";
import { useState } from "react";
import NumberFlow from "@number-flow/react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useApp } from "@/components/shell";
import { Tabs } from "@/components/ui/pixel";
import { lab, usd, pct } from "@/lib/model";
export default function Lab() {
  const { t } = useApp(),
    [method, select] = useState("FIFO"),
    [s, setS] = useState(0.5),
    [p, setP] = useState(0.05),
    [tr, setTr] = useState(25),
    [dex, setDex] = useState(0.25);
  const calc = (n: number, fifo = method === "FIFO") => lab(s, p, n, dex, fifo);
  const data = Array.from({ length: tr + 1 }, (_, i) => ({
      n: i,
      gross: calc(i).gross,
      net: calc(i).net,
      fees: calc(i).fees,
    })),
    v = calc(tr);
  const slider = (
    text: string,
    value: number,
    set: (v: number) => void,
    min: number,
    max: number,
    step: number,
    unit: string,
  ) => (
    <div>
      <label className="between">
        {text}
        <b className="lime">
          <NumberFlow value={value} suffix={unit} />
        </b>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => set(+e.target.value)}
          aria-label={text}
        />
      </label>
    </div>
  );
  return (
    <main className="wrap page stack">
      <div className="eyebrow">P&L / {t("Симулятор", "Simulation")}</div>
      <h1>{t("Лаборатория комиссий", "Fee lab")}</h1>
      <p>
        {t(
          "Два лота по 100 токенов куплены за $1 и $1.60 за токен. Продаём по 120 токенов за $1.90. Каждый цикл повторяет эти условия.",
          "Buy 100 tokens at $1 and another 100 at $1.60. Sell 120 at $1.90. Each trade repeats this example with fresh lots.",
        )}
      </p>
      <div className="split tight">
        <div className="box stack">
          <Tabs items={["FIFO", "WAC"]} value={method} set={select} />
          {slider(t("Слиппедж", "Slippage"), s, setS, 0.1, 5, 0.1, "%")}
          {slider(t("Приоритет", "Priority fee"), p, setP, 0, 5, 0.01, " USD")}
          {slider(
            t("Сделок в день", "Trades per day"),
            tr,
            setTr,
            1,
            200,
            1,
            "",
          )}
          {slider(t("Комиссия DEX", "DEX fee"), dex, setDex, 0, 2, 0.01, "%")}
          <div className="between">
            <span>{t("Себестоимость продажи", "Cost basis per sale")}</span>
            <b>{usd(v.cost)}</b>
          </div>
          <p>
            {method === "FIFO"
              ? t(
                  "Сначала списываем старые токены.",
                  "FIFO sells the oldest tokens first.",
                )
              : t(
                  "Списываем по средневзвешенной цене.",
                  "WAC uses the weighted average price of both lots.",
                )}
          </p>
        </div>
        <div className="box stack">
          <div className="between">
            <span>{t("Чистая прибыль за день", "Daily net profit")}</span>
            <b className="lime">{pct(v.roi, true)} ROI</b>
          </div>
          <h2 className="lime">
            <NumberFlow
              value={v.net}
              format={{ style: "currency", currency: "USD" }}
            />
          </h2>
          <div className="chart">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <LineChart data={data}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis
                  dataKey="n"
                  minTickGap={26}
                  tick={{ fill: "var(--muted)", fontSize: 11 }}
                />
                <YAxis
                  width={48}
                  tick={{ fill: "var(--muted)", fontSize: 10 }}
                />
                <Tooltip
                  contentStyle={{
                    background: "var(--surface)",
                    borderColor: "var(--line)",
                  }}
                  formatter={(n) => usd(Number(n))}
                />
                {["gross", "net", "fees"].map((key, i) => (
                  <Line
                    key={key}
                    dataKey={key}
                    name={
                      [
                        t("До комиссий", "Gross"),
                        t("После", "Net"),
                        t("Расходы", "Fees"),
                      ][i]
                    }
                    isAnimationActive={false}
                    strokeWidth={2}
                    dot={false}
                    stroke={["var(--muted)", "var(--accent)", "#e98736"][i]}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="between">
            <span>
              {t("До комиссий", "Gross")} {usd(v.gross)}
            </span>
            <span className="warn">
              {t("Расходы", "Est. costs")} {usd(v.fees)}
            </span>
          </div>
          <p>
            {pct((v.fees / v.gross) * 100)}{" "}
            {t(
              "прибыли уходит на расходы по продаже.",
              "of gross profit goes to estimated selling costs.",
            )}
          </p>
        </div>
      </div>
      <div className="box">
        <div className="between">
          {["FIFO", "WAC"].map((m) => (
            <div key={m} className="stack">
              <small>
                {m} / {t("После расходов", "After costs")}
              </small>
              <b className="mono">
                {usd(calc(tr, m === "FIFO").net)} ·{" "}
                {pct(calc(tr, m === "FIFO").roi)}
              </b>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
