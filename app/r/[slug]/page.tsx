import { hasPnl } from "@/lib/providers";
import { ReceiptPage } from "@/components/pages";
import { env } from "@/lib/env";
import { receipt } from "@/lib/service";
import { notFound } from "next/navigation";
import { db, Fault } from "@/lib/db";
type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  return {
    title: "Wallet receipt",
    openGraph: {
      images: [
        {
          url: env().APP_ORIGIN + "/api/og/receipt/" + encodeURIComponent(slug),
          width: 1200,
          height: 630,
        },
      ],
    },
  };
}
export default async function Page({ params }: Props) {
  const { slug } = await params;
  const slip = await receipt(slug, true).catch(async (e) => {
    if (e instanceof Fault && e.status === 404) {
      const archived = await db.receipt.findFirst({
        where: { slug, simulated: true, isHidden: false },
        select: { id: true },
      });
      if (archived) return null;
      notFound();
    }
    throw e;
  });
  return (
    <ReceiptPage
      pnl={hasPnl()}
      wallet={slip?.metricsJson.wallet ?? ""}
      retired={!slip}
      slip={slip ?? undefined}
      origin={env().APP_ORIGIN}
    />
  );
}
