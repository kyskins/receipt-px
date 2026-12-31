import { parse, parseNumberAndBigInt } from "lossless-json";
import { Fault } from "../../db";
export async function readApi(
  url: string,
  headers: Record<string, string> = {},
  body?: unknown,
) {
  const r = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: {
      ...headers,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
  if (!r.ok)
    throw new Fault("Provider unavailable", r.status === 429 ? 429 : 502);
  const text = await r.text();
  if (text.length > 8_000_000) throw Error("Response too large");
  return parse(text, undefined, (s: string) => {
    const n = parseNumberAndBigInt(s);
    return typeof n === "bigint" &&
      n >= BigInt(Number.MIN_SAFE_INTEGER) &&
      n <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(n)
      : n;
  });
}
// URLs come exclusively from the operator environment, never from ChainConfig or requests.
export function rpcUrl(id: string) {
  const map = JSON.parse(process.env.EVM_RPC_URLS_JSON || "{}");
  const url = Object.hasOwn(map, id) ? map[id] : null;
  if (typeof url === "string" && new URL(url).protocol === "https:") return url;
}
export async function rpc(url: string, method: string, params: unknown[]) {
  const r = (await readApi(
    url,
    {},
    { jsonrpc: "2.0", id: 1, method, params },
  )) as { result?: unknown };
  if (r.result == null) throw Error("RPC unavailable");
  return r.result;
}
