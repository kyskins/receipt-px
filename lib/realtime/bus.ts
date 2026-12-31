import "server-only";
import { NextResponse } from "next/server";
import { db, Fault } from "../db";
import type { Side } from "../b4b/engine";
type Burst = { side: Side; emote: string; count: number; second: number };
type Frame = { at: number; items: Burst[]; combo: number };
type Channel = {
  touched: number;
  queue: Map<string, Burst>;
  pending: Map<string, Burst>;
  frames: Frame[];
  listeners: Set<(f: Frame) => void>;
};
const g = globalThis as typeof globalThis & {
  pxArena?: ReturnType<typeof create>;
};
function create() {
  const rooms = new Map<string, Channel>(),
    counts = new Map<string, number>();
  let flushing = false;
  function get(slug: string) {
    let c = rooms.get(slug);
    if (!c) {
      if (rooms.size >= 512) throw new Fault("Room capacity reached", 429);
      c = {
        touched: Date.now(),
        queue: new Map(),
        pending: new Map(),
        frames: [],
        listeners: new Set(),
      };
      rooms.set(slug, c);
    }
    c.touched = Date.now();
    return c;
  }
  setInterval(() => {
    const now = Date.now();
    for (const [slug, c] of rooms) {
      if (c.touched < now - 120000 && !c.listeners.size && !c.pending.size) {
        rooms.delete(slug);
        continue;
      }
      const items = [...c.queue.values()];
      if (!items.length) continue;
      c.queue.clear();
      for (const b of items) {
        const key = [b.side, b.emote, b.second].join(".");
        const prev = c.pending.get(key);
        c.pending.set(key, { ...b, count: b.count + (prev?.count ?? 0) });
      }
      c.frames = c.frames.filter((f) => f.at > now - 15000);
      const nn = c.frames
        .filter((f) => f.at > now - 5000)
        .flatMap((f) => f.items)
        .concat(items)
        .reduce((n, b) => n + b.count, 0);
      const frame = {
        at: now,
        items,
        combo: nn >= 50 ? 50 : nn >= 25 ? 25 : nn >= 10 ? 10 : 0,
      };
      c.frames.push(frame);
      c.listeners.forEach((fn) => fn(frame));
    }
  }, 500).unref();
  setInterval(async () => {
    if (flushing) return;
    flushing = true;
    try {
      for (const [slug, c] of rooms) {
        const batch = [...c.pending.entries()];
        if (!batch.length) continue;
        c.pending.clear();
        try {
          await db.$transaction(
            batch.map(([, b]) => {
              const { count, ...args } = b;
              return db.bandReactionStat.upsert({
                where: { slug_second_side_emote: { slug, ...args } },
                create: { ...b, slug },
                update: { count: { increment: count } },
              });
            }),
          );
        } catch {
          for (const [key, b] of batch)
            c.pending.set(key, {
              ...b,
              count: b.count + (c.pending.get(key)?.count ?? 0),
            });
        }
      }
    } finally {
      flushing = false;
    }
  }, 4000).unref();
  return { get, counts, rooms };
}
const bus = () => (g.pxArena ??= create());
export function react(slug: string, b: Omit<Burst, "count">) {
  const q = bus().get(slug).queue,
    key = [b.side, b.emote, b.second].join(".");
  q.set(key, { ...b, count: (q.get(key)?.count ?? 0) + 1 });
}
export function online(slug: string) {
  return g.pxArena?.rooms.get(slug)?.listeners.size ?? 0;
}
export function frames(slug: string, since: number) {
  return (g.pxArena?.rooms.get(slug)?.frames ?? []).filter(
    (v) => v.at > since && v.at > Date.now() - 15000,
  );
}
export function stream(slug: string, ip: string, signal: AbortSignal) {
  const { get, counts } = bus(),
    c = get(slug);
  if ((counts.get(ip) ?? 0) >= 8 || c.listeners.size >= 250)
    throw new Fault("Stream limit reached", 429);
  let stop = () => {};
  const body = new ReadableStream({
    start(controller) {
      let closed = false;
      const send = (frame: Frame) => {
        if (closed) return;
        if ((controller.desiredSize ?? 0) <= 0) return stop();
        controller.enqueue(
          new TextEncoder().encode("data: " + JSON.stringify(frame) + "\n\n"),
        );
      };
      const beat = () => send({ at: Date.now(), items: [], combo: 0 });
      counts.set(ip, (counts.get(ip) ?? 0) + 1);
      c.listeners.add(send);
      const timer = setInterval(beat, 12000),
        ttl = setTimeout(() => stop(), 180000);
      stop = () => {
        if (closed) return;
        closed = true;
        clearInterval(timer);
        clearTimeout(ttl);
        c.listeners.delete(send);
        signal.removeEventListener("abort", stop);
        const left = (counts.get(ip) ?? 1) - 1;
        if (left > 0) counts.set(ip, left);
        else counts.delete(ip);
        try {
          controller.close();
        } catch {}
      };
      signal.addEventListener("abort", stop, { once: true });
      if (signal.aborted) stop();
      else beat();
    },
    cancel() {
      stop();
    },
  });
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
