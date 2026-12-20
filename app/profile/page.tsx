import { guard } from "@/lib/security";
import { ProfileView } from "@/components/profile";
export default async function Page() {
  await guard();
  return <ProfileView />;
}
