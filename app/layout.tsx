import "./globals.css";
import "./league.css";
import { Shell } from "@/components/shell";
import { cookies, headers } from "next/headers";
import { GeistSans } from "geist/font/sans";
import { themeBootstrap, themeKey } from "@/lib/theme";
export const metadata = {
  title: {
    default: "RECEIPT.PX — Band4Band · SOL & USD",
    template: "%s · RECEIPT.PX",
  },
  description:
    "Sign in with Solana and invite a friend to a 30-second SOL or USD portfolio duel.",
};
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
