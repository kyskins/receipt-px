import { Arena } from "@/components/arena";
import { notFound } from "next/navigation";
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(slug)) notFound();
  return <Arena key={slug} slug={slug} />;
}
