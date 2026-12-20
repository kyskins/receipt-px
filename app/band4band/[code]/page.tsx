import { LiveRound } from "@/components/live";
import { roomPattern } from "@/lib/live";
import { notFound } from "next/navigation";
import { env } from "@/lib/env";
export const metadata = {
  title: "Band4Band · Private room",
  robots: { index: false, follow: false },
};
export default async function Page({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const code = (await params).code.toUpperCase();
  if (!roomPattern.test(code)) notFound();
  return <LiveRound code={code} origin={env().APP_ORIGIN} />;
}
