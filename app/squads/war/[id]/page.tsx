import { WarPage } from "@/components/war";
import { env } from "@/lib/env";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const id = encodeURIComponent((await params).id);
  return {
    title: "Clan draft",
    openGraph: {
      title: "Clan draft · RECEIPT.PX",
      images: [env().APP_ORIGIN + "/api/og/war/" + id],
    },
  };
}
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <WarPage slug={(await params).id} />;
}
