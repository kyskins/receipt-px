import { Arena } from "@/components/arena";
import { notFound } from "next/navigation";
import { env } from "@/lib/env";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const id = encodeURIComponent((await params).slug);
  return {
    title: "Band4Band",
    openGraph: {
      title: "Band4Band · RECEIPT.PX",
      images: [env().APP_ORIGIN + "/api/og/b4b/" + id],
    },
  };
}
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(slug)) notFound();
  return <Arena key={slug} slug={slug} />;
}
