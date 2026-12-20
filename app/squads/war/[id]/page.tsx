import { WarPage } from "@/components/war";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <WarPage slug={(await params).id} />;
}
