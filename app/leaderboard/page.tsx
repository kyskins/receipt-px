import { Leaders } from "@/components/pages";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ country?: string }>;
}) {
  const { country } = await searchParams;
  const initial = typeof country === "string" ? country.slice(0, 2) : "";
  return <Leaders key={initial} initial={initial} />;
}
