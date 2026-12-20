import { home } from "@/lib/service";
import { Landing } from "@/components/pages";
export default async function Page() {
  return <Landing data={await home()} />;
}
