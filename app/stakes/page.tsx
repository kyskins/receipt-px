import { Stakes } from "@/components/stakes";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string }>;
}) {
  const { invite } = await searchParams;
  return <Stakes invite={typeof invite === "string" ? invite : ""} />;
}
