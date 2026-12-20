import { z } from "zod";
export function linkStep(
  address: string,
  linked: readonly string[],
  confirmed?: string,
) {
  if (linked.includes(address)) return "switch";
  return confirmed === address ? "sign" : "confirm";
}
export function csvCell(value: unknown) {
  const text = String(value ?? "");
  return (
    '"' +
    (/^(?:[\t\r\n]|[\s\u0000-\u001f]*[=+@-])/.test(text) ? "'" : "") +
    text.replaceAll('"', '""') +
    '"'
  );
}
export function localDestination(next: string | null) {
  return next && /^\/(profile|admin|battles|band4band)(\/[\w-]+)*$/.test(next)
    ? next
    : "/profile";
}
export const target = z.discriminatedUnion("provider", [
  z
    .object({
      provider: z.literal("DISCORD"),
      url: z
        .string()
        .max(300)
        .regex(
          /^https:\/\/(?:(?:canary|ptb)\.)?discord\.com\/api\/webhooks\/[0-9]{10,24}\/[A-Za-z0-9_-]{30,200}$/,
        ),
    })
    .strict(),
  z
    .object({
      provider: z.literal("TELEGRAM"),
      botToken: z.string().regex(/^\d{6,12}:[A-Za-z0-9_-]{30,50}$/),
      chatId: z.string().regex(/^-?\d{5,20}$/),
    })
    .strict(),
]);
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 5) return "[filtered]";
  if (Array.isArray(value))
    return value.slice(0, 32).map((v) => redact(v, depth + 1));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 60)
        .map(([k, v]) => [
          k,
          /cookie|authorization|token|secret|webhook|signature|api.?key|password|encrypted|url/i.test(
            k,
          )
            ? "[filtered]"
            : redact(v, depth + 1),
        ]),
    );
  return value;
}
