import { UserCard } from "@/components/account";
export default async function Page({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  return <UserCard handle={(await params).username} />;
}
