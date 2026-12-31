import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { type BalanceSlip, formatSol } from "./live";
import QRCode from "qrcode";
import { env } from "./env";
import { date, short, pct, usd, type Match, type Slip } from "./model";
const lime = "#c8ff3e",
  ink = "#101214",
  gray = "#b3b7bd",
  paper = "#f6f4ec";
const font = async (file: string) =>
  new Uint8Array(await readFile(join(process.cwd(), "public", "fonts", file)))
    .buffer;
let files: Promise<ArrayBuffer[]> | undefined;
const col = { display: "flex", flexDirection: "column" } as const;
const row = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
} as const;
export async function poster(
  v: Slip | Match | BalanceSlip,
  story: boolean,
  watermark: string,
) {
  const sol = "kind" in v ? v.metricsJson : null,
    slip = "metricsJson" in v ? v : null,
    b = "walletA" in v ? v : null,
    m = slip && !("kind" in slip) ? slip.metricsJson : null;
  const [tiny, mono] = await (files ??= Promise.all([
    font("Tiny5-Regular.ttf"),
    font("GeistMono-Regular.ttf"),
  ]));
  const url = env().APP_ORIGIN + (slip ? "/r/" : "/battles/") + v.slug;
  const qr = await QRCode.toDataURL(url, {
    width: 200,
    margin: 3,
    errorCorrectionLevel: "M",
  });
  const money = (n: number | null) => (slip?.hideUsd ? "$***" : usd(n, true));
  const portfolio = "kind" in v ? v.portfolio : null;
  const metrics = portfolio
    ? [
        ["Status", portfolio.status],
        ["Networks", String(portfolio.networks.length)],
        ...portfolio.tokens.map((t) => [t.label, t.pct + "%"]),
      ]
    : sol
      ? [
          ["Wallet", short(sol.wallet)],
          ["Network", "Solana Mainnet"],
          ["Slot", String(sol.slot)],
          ["Lamports", sol.lamports ?? "***"],
          ["Commitment", "Confirmed"],
          ["Signature", sol.verified ? "SIWS" : "Public scan"],
          ...(!slip?.hideUsd && sol.market
            ? [
                ["SOL / USD", usd(sol.market.usd)],
                [
                  "Value (est.)",
                  usd((Number(sol.lamports) / 1e9) * sol.market.usd),
                ],
              ]
            : []),
        ]
      : m
        ? [
            ["Realized P&L", money(m.realized)],
            ["Unrealized P&L", money(m.unrealized)],
            ["Total ROI", pct(m.roi, true)],
            ["Win rate", pct(m.win)],
            ["Trades", String(m.trades)],
            ["Avg. trade", money(m.avg)],
            ["P&L excl. SOL", money(m.exSol)],
            ["Fees (est.)", slip?.hideUsd ? "$***" : usd(m.fees)],
            [
              "Best token",
              m.coins.length
                ? m.coins[0].symbol.slice(0, 10) +
                  " " +
                  pct(m.coins[0].roi, true)
                : "—",
            ],
            [
              "Worst token",
              m.coins.length
                ? m.coins.at(-1)!.symbol.slice(0, 10) +
                  " " +
                  pct(m.coins.at(-1)!.roi, true)
                : "—",
            ],
          ]
        : b
          ? [
              [short(b.walletA), short(b.walletB!)],
              ...(["roi", "win", "trades", "avg", "consistency"] as const).map(
                (k, i) => {
                  const sides = [b.endSnapshotA, b.endSnapshotB].map((s, j) => {
                    const n = s?.[k] ?? null;
                    return n === null
                      ? "—"
                      : k === "avg"
                        ? usd(n)
                        : k === "roi"
                          ? pct(
                              n -
                                ((j ? b.startSnapshotB : b.startSnapshotA)
                                  ?.roi ?? 0),
                              true,
                            )
                          : k === "win"
                            ? pct(n)
                            : String(n);
                  });
                  return [
                    sides[0],
                    ["ROI", "Win %", "Trades", "Avg.", "Steady"][i],
                    sides[1],
                  ];
                },
              ),
            ]
          : [];
  const d = slip?.decor,
    gold = d?.rank?.key === "GOAT";
  const headline = portfolio
    ? (portfolio.amount === null ? "***" : portfolio.amount.toFixed(2)) +
      " USDT"
    : sol
      ? (sol.lamports === null ? "***" : formatSol(sol.lamports)) + " SOL"
      : m
        ? slip?.hideUsd
          ? pct(m.roi, true)
          : money(m.total)
        : b!.scoreA!.toFixed(1) + " VS " + b!.scoreB!.toFixed(1);
  const source = sol
    ? {
        source: "RPC",
        frame: "Mainnet",
        basis: portfolio
          ? "Liquid assets · USDT"
          : "Native SOL only · confirmed",
        time: sol.time,
      }
    : (m ?? b!.endSnapshotA!);
  const warning = (m?.flags ?? b?.flagsJson ?? [])[0];
  const stamp =
    (d?.rank?.label || slip?.verdictStamp) ??
    (b?.winnerWallet ? "WIN · " + short(b.winnerWallet) : "DRAW");
  return new ImageResponse(
    <div
      style={{
        ...col,
        width: "100%",
        height: "100%",
        backgroundColor: ink,
        border: gold
          ? "8px solid #FACC15"
          : d?.frameKey
            ? "6px dashed #d7af51"
            : "0px solid #101214",
        backgroundImage: "radial-gradient(#2b3035 1.5px, transparent 1.5px)",
        backgroundSize: "18px 18px",
        fontFamily: "Mono",
        padding: story ? "55px 72px" : "35px 56px",
        color: paper,
        justifyContent: "space-between",
      }}
    >
      <div
        style={{ ...row, borderBottom: "2px solid #434649", paddingBottom: 15 }}
      >
        <span style={{ fontFamily: "Tiny", fontSize: 48, color: lime }}>
          {gold ? "* RECEIPT.PX *" : "RECEIPT.PX"}
        </span>
        <span style={{ fontSize: story ? 26 : 19 }}>
          {portfolio
            ? "MULTI-CHAIN"
            : d?.multi
              ? "MULTI-WALLET / SOLANA"
              : source.source +
                "   /   " +
                source.frame.toUpperCase() +
                "   /   SOLANA"}
        </span>
      </div>
      <div
        style={{
          ...row,
          flexDirection: story ? "column" : "row",
          flex: 1,
          paddingTop: story ? 32 : 22,
          paddingBottom: story ? 36 : 22,
        }}
      >
        <div
          style={{
            ...col,
            width: story ? "100%" : "49%",
            justifyContent: "center",
          }}
        >
          {d && (
            <div
              style={{
                fontSize: story ? 24 : 16,
                color: gold ? "#FACC15" : paper,
                marginBottom: 8,
              }}
            >
              {(d.author || "LOOKUP ONLY") +
                (portfolio
                  ? " · " +
                    portfolio.networks
                      .map((n) => n.slice(0, 4))
                      .join(" ")
                      .toUpperCase()
                  : "") +
                (d.streak ? " · " + d.streak : "")}
            </div>
          )}
          {b && (
            <div
              style={{
                ...col,
                fontSize: story ? 24 : 16,
                color: lime,
                marginBottom: 8,
              }}
            >
              <span>{b.names?.[b.walletA] || short(b.walletA)}</span>
              <span>{b.names?.[b.walletB!] || short(b.walletB!)}</span>
            </div>
          )}
          <div style={{ fontSize: story ? 28 : 22, color: gray }}>
            {portfolio
              ? "PORTFOLIO / USDT"
              : sol
                ? "NATIVE SOL BALANCE"
                : m
                  ? short(m.wallet) +
                    "   /   " +
                    (slip?.hideUsd ? "TOTAL ROI" : "TOTAL P&L")
                  : "WALLET BATTLE   /   DUEL SCORE"}
          </div>
          <div
            style={{
              fontFamily: "Tiny",
              fontSize: Math.min(
                story ? 112 : 80,
                8 * Math.floor((story ? 151 : 83) / headline.length),
              ),
              color: m && m.roi < 0 ? "#ff6666" : lime,
              marginBottom: 18,
            }}
          >
            {headline}
          </div>
          <div style={{ display: "flex", alignItems: "center", marginTop: 12 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              width={story ? 144 : 112}
              height={story ? 144 : 112}
              src={qr}
              alt="QR"
            />
            <div style={{ ...col, marginLeft: 22 }}>
              <div
                style={{
                  fontFamily: "Tiny",
                  fontSize: story ? 48 : 32,
                  color: d?.rank?.colorHex ?? lime,
                  border: "3px solid " + (d?.rank?.colorHex ?? lime),
                  padding: "3px 12px",
                  transform: "rotate(-4deg)",
                }}
              >
                {stamp}
              </div>
              <span style={{ fontSize: story ? 22 : 15, marginTop: 14 }}>
                {d
                  ? d.verified
                    ? gold
                      ? "VERIFIED GOAT"
                      : "VERIFIED"
                    : "LOOKUP ONLY"
                  : "SCAN FOR DETAILS"}
              </span>
            </div>
          </div>
        </div>
        <div
          style={{
            ...col,
            width: story ? "100%" : "48%",
            background: paper,
            color: ink,
            padding: story ? "34px 44px" : "22px 28px",
            borderBottom: "6px dashed " + ink,
            borderTop: "6px dashed " + ink,
          }}
        >
          <div
            style={{
              ...row,
              borderBottom: "2px dashed #777",
              paddingBottom: 10,
              marginBottom: 9,
            }}
          >
            <span style={{ fontFamily: "Tiny", fontSize: story ? 40 : 32 }}>
              {slip ? "WALLET RECEIPT" : "MATCH RESULT"}
            </span>
            <div style={{ display: "flex", height: 30 }}>
              {Array.from({ length: 31 }, (_, i) => (
                <span
                  key={i}
                  style={{
                    width: 1 + ((i * 7) % 3),
                    background: ink,
                    marginLeft: 1 + (i % 3),
                  }}
                />
              ))}
            </div>
          </div>
          {metrics.map((r, i) => (
            <div
              key={i}
              style={{
                ...row,
                fontSize: story ? 28 : 18,
                height: story ? 49 : b ? 44 : 29,
              }}
            >
              {r.map((x, j) => (
                <span key={j}>{x}</span>
              ))}
            </div>
          ))}
          <div
            style={{
              fontSize: story ? 22 : 15,
              paddingTop: 10,
              marginTop: 10,
              borderTop: "2px dashed #777",
            }}
          >
            {(warning ? "! " + warning : source.basis).slice(0, 42)}
          </div>
        </div>
      </div>
      <div
        style={{
          ...row,
          color: gray,
          fontSize: story ? 23 : 17,
          borderTop: "2px solid #434649",
          paddingTop: 16,
        }}
      >
        <span>{d?.frameKey || watermark}</span>
        <span>{date(source.time)}</span>
      </div>
    </div>,
    {
      width: story ? 1080 : 1200,
      height: story ? 1350 : 630,
      fonts: [
        { name: "Tiny", data: tiny },
        { name: "Mono", data: mono },
      ],
    },
  );
}
import type { WarInfo } from "./wars/engine";
import type { Emblem } from "./game-config";
export async function warPoster(w: WarInfo) {
  const [tiny, mono] = await (files ??= Promise.all([
    font("Tiny5-Regular.ttf"),
    font("GeistMono-Regular.ttf"),
  ]));
  const logo = (data: unknown) => {
    const e = data as Emblem;
    return (
      <div style={{ display: "flex", width: 56, height: 56, flexWrap: "wrap" }}>
        {e.pixels.map((x, i) => (
          <span
            key={i}
            style={{
              width: 7,
              height: 7,
              background: x === 1 ? e.primary : x === 2 ? e.secondary : ink,
            }}
          />
        ))}
      </div>
    );
  };
  return new ImageResponse(
    <div
      style={{
        ...col,
        width: 1200,
        height: 630,
        padding: "36px 54px",
        background: ink,
        fontFamily: "Mono",
        color: paper,
        justifyContent: "space-between",
      }}
    >
      <div style={row}>
        <span style={{ fontFamily: "Tiny", fontSize: 40, color: lime }}>
          RECEIPT.PX / CLAN DRAFT
        </span>
        <span style={{ fontSize: 20 }}>
          {(w.practice ? "PRACTICE" : w.status) +
            " · " +
            (w.timeframe === "H24" ? "24H" : "7D")}
        </span>
      </div>
      <div style={row}>
        {[w.squadA, w.squadB].map((s, i) => (
          <div key={s.id} style={{ ...col, width: 515 }}>
            <div style={{ ...row, marginBottom: 12 }}>
              {logo(s.emblemJson)}
              <span style={{ fontFamily: "Tiny", fontSize: 48 }}>
                {"[" + s.tag + "]"}
              </span>
              <span style={{ fontFamily: "Tiny", fontSize: 64, color: lime }}>
                {i ? w.scoreB : w.scoreA}
              </span>
            </div>
            {["MID", "WHALE", "DEGEN", "SNIPER", "SURVIVOR"].map((l) => {
              const slot = w.slots.find(
                  (x) => x.lane === l && x.squadId === s.id,
                ),
                p = w.roster.find((x) => x.id === slot?.userId);
              return (
                <div
                  key={l}
                  style={{
                    ...row,
                    borderTop: "1px solid #434649",
                    height: 52,
                    fontSize: 17,
                  }}
                >
                  <span style={{ color: gray, fontSize: 13 }}>{l}</span>
                  <span>{p?.username ? "@" + p.username : "—"}</span>
                  <span style={{ color: slot?.isWinner ? lime : paper }}>
                    {slot?.autoClass ?? "OPEN"}
                  </span>
                </div>
              );
            })}
            <div
              style={{
                display: "flex",
                fontSize: 16,
                color: "#FF796F",
                marginTop: 12,
              }}
            >
              BAN ·{" "}
              {w.roster.find(
                (x) => x.id === (i ? w.banPlayerAId : w.banPlayerBId),
              )?.name ?? "—"}
            </div>
          </div>
        ))}
      </div>
      <div
        style={{
          ...row,
          fontSize: 32,
          fontFamily: "Tiny",
          color: lime,
          borderTop: "2px dashed #434649",
          paddingTop: 12,
        }}
      >
        <span>
          {w.winnerSquadId
            ? "WINNER · " +
              (w.winnerSquadId === w.squadAId ? w.squadA.tag : w.squadB.tag)
            : w.status === "FINISHED"
              ? "DRAW"
              : w.status}
        </span>
        <span>5 VS 5</span>
      </div>
    </div>,
    {
      width: 1200,
      height: 630,
      fonts: [
        { name: "Tiny", data: tiny },
        { name: "Mono", data: mono },
      ],
    },
  );
}
export async function arenaPoster(title: string, line: string, story: boolean) {
  const [tiny, mono] = await (files ??= Promise.all([
    font("Tiny5-Regular.ttf"),
    font("GeistMono-Regular.ttf"),
  ]));
  return new ImageResponse(
    <div
      style={{
        ...col,
        width: "100%",
        height: "100%",
        padding: 72,
        justifyContent: "space-between",
        background: ink,
        color: paper,
        fontFamily: "Mono",
        fontSize: 32,
        border: "16px solid " + lime,
      }}
    >
      <div style={{ ...row, color: lime }}>
        <span>RECEIPT.PX</span>
        <span>05 / TV</span>
      </div>
      <div
        style={{
          ...col,
          fontFamily: "Tiny",
          fontSize: title.length > 35 ? 64 : 88,
          lineHeight: 1,
        }}
      >
        {title}
      </div>
      <span style={{ color: lime }}>{line}</span>
    </div>,
    {
      width: story ? 1080 : 1200,
      height: story ? 1350 : 630,
      fonts: [
        { name: "Tiny", data: tiny },
        { name: "Mono", data: mono },
      ],
    },
  );
}
