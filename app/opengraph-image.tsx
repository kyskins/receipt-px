import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
export const alt = "RECEIPT.PX · Band4Band";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export default async function Preview() {
  const data = await readFile(
    join(process.cwd(), "public", "fonts", "Tiny5-Regular.ttf"),
  );
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        background: "#0b0c0e",
        color: "#f4f5f7",
        padding: 64,
        fontFamily: "Tiny",
        flexDirection: "column",
        justifyContent: "space-between",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          fontSize: 40,
          color: "#c8ff3e",
        }}
      >
        <div
          style={{
            width: 32,
            height: 32,
            marginRight: 16,
            background: "#c8ff3e",
          }}
        />{" "}
        BAND4BAND
      </div>
      <div style={{ fontSize: 176 }}>RECEIPT.PX</div>
      <div
        style={{
          display: "flex",
          borderTop: "3px dashed #74777b",
          paddingTop: 24,
          fontSize: 48,
        }}
      >
        Portfolio duels · Test tokens only
      </div>
    </div>,
    { ...size, fonts: [{ name: "Tiny", data: new Uint8Array(data).buffer }] },
  );
}
