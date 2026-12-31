import { endpoint, json } from "@/lib/security";
import { env } from "@/lib/env";
import type { NextRequest } from "next/server";
export function GET(req: NextRequest) {
  return endpoint(req, async () => {
    const url = env().APP_ORIGIN;
    const res = json({
      url,
      name: "RECEIPT.PX",
      iconUrl: url + "/ton-icon.png",
    });
    res.headers.set("Access-Control-Allow-Origin", "*");
    return res;
  });
}
