export type Flow = { timestampMs: number; usdDelta: number };
export type Outcome = "CreatorWins" | "OpponentWins" | "Draw";
export function computeModifiedDietzRoi(
  startUsd: number,
  endUsd: number,
  startMs: number,
  endMs: number,
  cashflows: Flow[],
  minEffectiveCapitalUsd = 50,
  disputeLarge = false,
) {
  const reject = (suspiciousReason: string) => ({
    roiPercent: null,
    suspiciousReason,
  });
  if (
    !Number.isSafeInteger(startMs) ||
    !Number.isSafeInteger(endMs) ||
    startMs >= endMs
  )
    return reject("INVALID_WINDOW");
  if (
    ![startUsd, endUsd, minEffectiveCapitalUsd].every(Number.isFinite) ||
    endUsd < 0 ||
    minEffectiveCapitalUsd <= 0
  )
    return reject("NON_FINITE_RESULT");
  if (startUsd < minEffectiveCapitalUsd) return reject("START_BALANCE_TOO_LOW");
  let flow = 0,
    weighted = 0,
    incoming = 0;
  if (!Array.isArray(cashflows)) return reject("INVALID_CASHFLOW");
  for (const cf of cashflows) {
    if (
      !cf ||
      !Number.isSafeInteger(cf.timestampMs) ||
      !Number.isFinite(cf.usdDelta)
    )
      return reject("INVALID_CASHFLOW");
    if (cf.timestampMs <= startMs || cf.timestampMs > endMs) continue;
    flow += cf.usdDelta;
    incoming += Math.max(0, cf.usdDelta);
    weighted += cf.usdDelta * ((endMs - cf.timestampMs) / (endMs - startMs));
  }
  const capital = startUsd + weighted;
  if (!Number.isFinite(capital)) return reject("NON_FINITE_RESULT");
  if (capital < minEffectiveCapitalUsd)
    return reject("EFFECTIVE_CAPITAL_DEPLETED");
  if (disputeLarge && incoming > startUsd / 2)
    return reject("LARGE_MID_MATCH_FLOW");
  const roiPercent = ((endUsd - startUsd - flow) / capital) * 100;
  if (!Number.isFinite(roiPercent)) return reject("NON_FINITE_RESULT");
  return { roiPercent, suspiciousReason: null };
}
export function verdict(a: number, b: number, band = 0.05): Outcome {
  if (![a, b, band].every(Number.isFinite) || band < 0)
    throw Error("Invalid score");
  return Math.abs(a - b) <=
    band + Number.EPSILON * Math.max(Math.abs(a), Math.abs(b))
    ? "Draw"
    : a > b
      ? "CreatorWins"
      : "OpponentWins";
}
export function payout(raw: string, bps: number, outcome: Outcome) {
  const stake = BigInt(raw),
    pot = stake * 2n;
  if (
    stake <= 0n ||
    pot > 18446744073709551615n ||
    !Number.isInteger(bps) ||
    bps < 0 ||
    bps > 1000
  )
    throw Error("Invalid payout");
  const fee = outcome === "Draw" ? 0n : (pot * BigInt(bps)) / 10000n;
  return {
    claimCreatorRaw: String(
      outcome === "Draw" ? stake : outcome === "CreatorWins" ? pot - fee : 0n,
    ),
    claimOpponentRaw: String(
      outcome === "Draw" ? stake : outcome === "OpponentWins" ? pot - fee : 0n,
    ),
    claimFeeRaw: String(fee),
  };
}
