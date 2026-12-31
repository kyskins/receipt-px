import "./globals.css";
import "./league.css";
import { Shell } from "@/components/shell";
import { cookies, headers } from "next/headers";
import { GeistSans } from "geist/font/sans";
import { themeBootstrap, themeKey } from "@/lib/theme";
import { env } from "@/lib/env";
export function generateMetadata() {
  return {
    metadataBase: new URL(env().APP_ORIGIN),
    title: {
      default: "RECEIPT.PX — Band4Band · SOL & USDT",
      template: "%s · RECEIPT.PX",
    },
    description:
      "Invite a friend to a 30-second SOL or multi-chain USDT portfolio duel.",
  };
}
export default async function Root({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const lang = cookieStore.get("px-lang")?.value === "ru" ? "ru" : "en";
  const theme = cookieStore.get(themeKey)?.value === "light" ? "light" : "dark";
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html
      lang={lang}
      data-theme={theme}
      className={GeistSans.variable}
      suppressHydrationWarning
    >
      <head>
        <link
          rel="preload"
          href="/fonts/Tiny5-Regular.ttf"
          as="font"
          type="font/ttf"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/GeistMono-Regular.ttf"
          as="font"
          type="font/ttf"
          crossOrigin="anonymous"
        />
        <script nonce={nonce}>{themeBootstrap}</script>
      </head>
      <body>
        <Shell lang={lang} nonce={nonce} initialTheme={theme}>
          {children}
        </Shell>
      </body>
    </html>
  );
}
