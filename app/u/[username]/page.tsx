import { UserCard } from "@/components/account";
import { env } from "@/lib/env";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const id = encodeURIComponent((await params).username);
  return {
    title: "Player profile",
    openGraph: {
      title: "Player profile · RECEIPT.PX",
      images: [env().APP_ORIGIN + "/api/og/profile/" + id],
    },
  };
}
export default async function Page({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  return <UserCard handle={(await params).username} />;
}
