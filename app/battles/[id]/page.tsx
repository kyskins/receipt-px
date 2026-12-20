import { Battles } from "@/components/pages";
import { env } from "@/lib/env";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  return {
    title: "Wallet battle",
    openGraph: {
      images: [env().APP_ORIGIN + "/api/og/battle/" + encodeURIComponent(id)],
    },
  };
}
export default async function Page({ params }: Props) {
  const { id } = await params;
  if (!(await db.battle.findUnique({ where: { slug: id, simulated: false } })))
    notFound();
  return <Battles id={id} />;
}
