import { Lobby } from "@/components/live";
export const metadata = { title: "Band4Band · Live SOL & USD" };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ join?: string }>;
}) {
  const join = (await searchParams).join === "1";
  return <Lobby key={join ? "join" : "create"} join={join} />;
}
