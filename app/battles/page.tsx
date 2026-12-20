import { Battles } from "@/components/pages";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ wallet?: string }>;
}) {
  const { wallet } = await searchParams;
  return (
    <Battles wallet={typeof wallet === "string" ? wallet.slice(0, 60) : ""} />
  );
}
