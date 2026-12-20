export const rounds = [
  "STACK_CHECK",
  "TOP_FLEX",
  "ACCURACY",
  "SOL_FREE",
  "KO_FINISHER",
] as const;
export const timeline = [0, 4500, 8000, 11500, 15000, 19500];
export const duration = 19500;
export type Side = "A" | "B" | "N";
export type Scores = {
  stack: number | null;
  top: number | null;
  accuracy: number | null;
  trades: number;
  exSol: number | null;
};
export const chants = [
  "BAND 4 BAND",
  "SHOW RECEIPT",
  "COOKED",
  "OUTBANDED",
  "PRESS F",
  "NO CAP",
  "WHALE ALERT",
];
export function roundAt(ms: number) {
  return Math.max(0, Math.min(4, timeline.filter((t) => t <= ms).length - 1));
}
export function chatText(value: string) {
  const s = value.normalize("NFKC").trim();
  if (
    !s ||
    s.length > 160 ||
    /[\p{Cc}\p{Cf}]/u.test(s) ||
    /(https?|www\s*\.|[\p{L}\d]\s*[.。]\s*\p{L}{2,}|:\/\/|t\.me|seed|mnemonic|private\s*key|recovery\s*phrase|секретн|сид.?фраз|приватн|фраз[ауы]\s+восст)/iu.test(
      s,
    ) ||
    s.split(/\s+/).length >= 12 ||
    /[A-Za-z0-9_-]{40}/.test(s)
  )
    return null;
  return s;
}
export function scoreView(scores: Scores[], hidden: boolean) {
  if (!hidden) return scores;
  return scores.map((s) => ({ ...s, stack: null, top: null, exSol: null }));
}
