import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { endpoint, limit, metadata } from "@/lib/security";
import { warInfo } from "@/lib/wars/engine";
import { profileCard } from "@/lib/social";
import { battleInfo } from "@/lib/b4b/api";
import { arenaPoster, warPoster, poster } from "@/lib/poster";
import { allowed, policy, battle, receipt } from "@/lib/service";
import { Fault } from "@/lib/db";
export const runtime = "nodejs";
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ kind: string; id: string }> },
) {
  return endpoint(req, async () => {
    await limit("png:" + metadata(req).ip, 60);
    const { kind, id } = z
      .object({
        kind: z.enum(["receipt", "battle", "war", "profile", "b4b"]),
        id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
      })
      .parse(await params);
    const format = z
      .enum(["x", "story"])
      .parse(req.nextUrl.searchParams.get("format") ?? "x");
    const p = await policy();
    allowed(p, "exports");
    if (kind === "profile" || kind === "b4b") {
      const b = kind === "b4b" ? await battleInfo(id) : null,
        p = kind === "profile" ? await profileCard(id) : null;
      const image = await arenaPoster(
        b ? b.a + " × " + b.b : p!.name,
        b
          ? [b.demo ? "DEMO DATA" : "BAND4BAND", b.network, b.result ?? "LIVE"]
              .filter(Boolean)
              .join(" / ")
          : [
              p!.networks?.join(" · ").toUpperCase(),
              p!.country,
              p!.rank,
              p!.wins + " WINS",
            ]
              .filter(Boolean)
              .join(" / "),
        format === "story",
      );
      return new NextResponse(await image.arrayBuffer(), {
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "private, no-store",
        },
      });
    }
    if (kind === "war") {
      if (format !== "x") throw new Fault("War poster is landscape only");
      const image = await warPoster(await warInfo(id));
      return new NextResponse(await image.arrayBuffer(), {
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "private, no-store",
          "Content-Disposition": 'inline; filename="receipt-px-war.png"',
        },
      });
    }
    const record = kind === "receipt" ? await receipt(id) : await battle(id);
    if ("status" in record && record.status !== "FINISHED")
      throw new Fault("Result is not final", 409);
    const png = await poster(record, format === "story", p.config.watermark);
    return new NextResponse(await png.arrayBuffer(), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "private, no-store",
        "Content-Disposition":
          'inline; filename="receipt-px-' + id + "-" + format + '.png"',
      },
    });
  });
}
