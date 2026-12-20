import { z } from "zod";
export const rulesSchema = z
  .object({
    network: z.enum(["SANDBOX", "DEVNET", "MAINNET"]).default("SANDBOX"),
    paused: z.boolean().default(false),
    feeBps: z.int().min(0).max(1000).default(0),
    minStake: z.int().min(1).max(50).default(5),
    maxStake: z.int().min(5).max(50).default(50),
    minPoolLiquidityUsd: z.number().min(25000).default(50000),
    minEffectiveCapitalUsd: z.number().min(1).default(50),
    drawBandPct: z.number().min(0).max(5).default(0.05),
    disputeOnLargeMidMatchFlow: z.boolean().default(true),
    blockedRegions: z
      .array(z.string().regex(/^[A-Z]{2}$/))
      .max(250)
      .default([]),
    audit: z.boolean().default(false),
    multisig: z.boolean().default(false),
    legal: z.boolean().default(false),
    mintEnabled: z.boolean().default(false),
    chatEnabled: z.boolean().default(true),
    chatSlowModeSec: z.int().min(1).max(120).default(3),
    featured: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{0,80}$/)
      .default(""),
  })
  .strict()
  .refine((v) => v.minStake <= v.maxStake);
export type Rules = z.infer<typeof rulesSchema>;
export const actions = [
  "CREATOR",
  "OPPONENT",
  "CANCEL",
  "TIMEOUT_REFUND",
  "CLAIM_CREATOR",
  "CLAIM_OPPONENT",
  "CLAIM_TREASURY",
  "RESOLVE",
] as const;
export type Action = (typeof actions)[number];
export const modes = ["STACK_BRACKET", "ROI_DUEL"] as const;
export const amounts = [5, 10, 20, 50];
