import { z } from "zod";
export const configSchema = z
  .object({
    USER: z.int().min(1).max(30).default(20),
    PRO: z.int().min(1).max(30).default(25),
    VIP: z.int().min(1).max(30).default(30),
    spree: z.int().positive().default(3),
    dominating: z.int().positive().default(5),
    unstoppable: z.int().positive().default(7),
    godlike: z.int().positive().default(10),
    readySec: z.int().min(5).max(600).default(60),
    banSec: z.int().min(5).max(300).default(30),
    pickSec: z.int().min(5).max(300).default(30),
    minPlayers: z.int().min(2).max(50).default(6),
    usernameDays: z.int().min(0).max(365).default(7),
    squadHours: z.int().min(0).max(168).default(24),
  })
  .strict()
  .refine(
    (x) =>
      x.spree < x.dominating &&
      x.dominating < x.unstoppable &&
      x.unstoppable < x.godlike &&
      x.USER <= x.PRO &&
      x.PRO <= x.VIP,
  );
export const newDefaults = configSchema.parse({});
export const nameSchema = z
  .string()
  .trim()
  .regex(/^(?!_)(?!.*__)[a-zA-Z0-9_]{3,20}(?<!_)$/);
export const hex = z.string().regex(/^#[a-fA-F0-9]{6}$/);
export const emblem = z.object({
  primary: hex,
  secondary: hex,
  pixels: z.array(z.int().min(0).max(2)).length(64),
});
export type Emblem = z.infer<typeof emblem>;
export function preset(k: number): Emblem {
  return {
    primary: ["#c8ff3e", "#64d9fc", "#fac64f", "#fa7555", "#efefec", "#67e5a3"][
      k
    ],
    secondary: "#282f3a",
    pixels: Array.from({ length: 64 }, (_, i) => {
      const y = i >> 3,
        x = Math.min(i % 8, 7 - (i % 8));
      return +(
        "0x" +
        [
          "7ff7c722",
          "26fff622",
          "66ff9966",
          "699ff966",
          "9ff69266",
          "2f9ff626",
        ][k][y]
      ) &
        (1 << x)
        ? 1
        : y > 0 && x > 0 && y < 7
          ? 2
          : 0;
    }),
  };
}
export const lanes = ["MID", "WHALE", "DEGEN", "SNIPER", "SURVIVOR"] as const;
export const events = [
  "GOAT_PULL",
  "WAR_WIN",
  "CONTRACT_DONE",
  "KILLSTREAK_5",
] as const;
export const reacts = ["F", "GG", "HIM", "COPING"] as const;
export function week(now = new Date()) {
  const d = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const y = d.getUTCFullYear();
  return (
    y +
    "-W" +
    String(Math.ceil(((+d - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7)).padStart(
      2,
      "0",
    )
  );
}
export const constants = {
  ranks: [
    ["DUST", "ПУСТО", "Даже на газ не хватит", 0, "#9096A1"],
    ["BROKE", "БРОУК", "Зато комиссию экономишь", 0.01, "#EB8055"],
    [
      "DECENT",
      "НЕПЛОХО",
      "Уже не пешком, но рано расслабляться",
      500,
      "#65CCA3",
    ],
    ["COOKING", "ОПЫТНЫЙ", "Пошёл нормальный разговор", 5000, "#C8FF3E"],
    ["SHARK", "АКУЛА", "Уже не кормишь рынок, а кусаешь", 25000, "#4ECBFF"],
    ["WHALE", "КИТ", "Один твой свап двигает свечу", 100000, "#C2B2FF"],
    ["GOAT", "GOAT", "ЛЕГЕНДА РЫНКА — БОСС ПОВЕРЖЕН", 500000, "#FACC15"],
  ] as const,
  achievements: {
    FIRST_PRINT: "First verified print",
    SURVIVED_BOTTOM: "Survived the bottom",
    GIANT_SLAYER: "Giant slayer",
    LOYAL_CLAN: "Loyal for 30 days",
    GOAT_UNLOCKED: "Boss defeated",
    MULTI_WALLET: "Multi-stack",
    SPREE_3: "On a spree",
    GODLIKE_10: "Godlike",
    HALL_BOLD: "Fearless",
    WAR_HERO: "Three wars",
    CROWD_FAVORITE: "Crowd favorite",
  },
  templates: [
    ["PRINTER", "Hot printer", "VERIFIED_RECEIPTS", 25, 500],
    ["HUNTER", "Bounty hunters", "BATTLES_WON", 5, 600],
    ["SERIOUS", "Serious business", "RANK_5K_PULLS", 1, 400],
  ] as const,
};
export const rankDefaults = constants.ranks.map(
  ([key, label, tagline, minUsd, colorHex], sortOrder) => ({
    key,
    label,
    tagline,
    minUsd,
    colorHex,
    maxUsd: constants.ranks[sortOrder + 1]
      ? Math.round((constants.ranks[sortOrder + 1][3] - 0.01) * 100) / 100
      : null,
    isBossBanner: sortOrder >= 5,
    sortOrder,
  }),
);
export const publicName = (u: {
  username: string | null;
  walletAddress?: string;
  squadMember?: { squad: { tag: string } } | null;
}) =>
  (u.squadMember ? "[" + u.squadMember.squad.tag + "] " : "") +
  (u.username ? "@" + u.username : "Player");
