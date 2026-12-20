"use client";
import { useEffect, useState } from "react";
import { Dithering } from "@paper-design/shaders-react";
export default function Screen() {
  const [ok, set] = useState(false);
  useEffect(() => {
    if (!matchMedia("(min-width:900px)").matches) return;
    const c = document.createElement("canvas").getContext("webgl2");
    if (c) set(true);
    c?.getExtension("WEBGL_lose_context")?.loseContext();
  }, []);
  return ok ? (
    <div className="screen" aria-hidden>
      <Dithering
        shape="warp"
        type="4x4"
        size={3}
        speed={0.1}
        colorBack="#00000000"
        colorFront="#a6b597"
        style={{ width: "100%", height: "100%" }}
      />
    </div>
  ) : null;
}
