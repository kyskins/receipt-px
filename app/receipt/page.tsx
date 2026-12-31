import { hasPnl } from "@/lib/providers";
import { ReceiptPage } from "@/components/pages";
import { env } from "@/lib/env";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ wallet?: string; all?: string }>;
}) {
  const { wallet, all } = await searchParams;
  const address = typeof wallet === "string" ? wallet.slice(0, 100) : "";
  return (
    <ReceiptPage
      key={JSON.stringify([address, all === "1"])}
      initialAll={all === "1"}
      pnl={hasPnl()}
      wallet={address}
      origin={env().APP_ORIGIN}
    />
  );
}
