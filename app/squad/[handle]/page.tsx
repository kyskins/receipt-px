import { SquadPage } from "@/components/squads";
import { env } from "@/lib/env";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ handle: string }>;
  searchParams: Promise<{ invite?: string }>;
}) {
  return (
    <SquadPage
      handle={(await params).handle}
      invite={(await searchParams).invite}
      origin={env().APP_ORIGIN}
    />
  );
}
