export const SOL = "So11111111111111111111111111111111111111112",
  USDT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export type Risk = {
  isVerified?: boolean;
  liquidity?: number | null;
  audit?: {
    isSus?: boolean;
    mintAuthorityDisabled?: boolean;
    freezeAuthorityDisabled?: boolean;
  } | null;
  stats24h?: { buyVolume?: number | null; sellVolume?: number | null } | null;
};
export function eligibility(
  mint: string,
  meta: Risk | undefined,
  minimum: number,
) {
  if ([SOL, USDT, USDC].includes(mint)) return null;
  if (
    !meta?.isVerified ||
    meta.audit?.isSus ||
    !meta.audit?.mintAuthorityDisabled ||
    !meta.audit.freezeAuthorityDisabled
  )
    return "RISK";
  if ((meta.liquidity ?? 0) < minimum) return "LOW_LIQUIDITY";
  if (!((meta.stats24h?.buyVolume ?? 0) + (meta.stats24h?.sellVolume ?? 0) > 0))
    return "NO_VOLUME";
  return null;
}
