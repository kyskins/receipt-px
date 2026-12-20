import { access } from "@/lib/admin";
import { guard } from "@/lib/security";
import { roles } from "@/lib/model";
import { notFound } from "next/navigation";
import Admin from "@/components/admin";
export default async function Page({
  params,
}: {
  params: Promise<{ section?: string[] }>;
}) {
  const { section = [] } = await params;
  const person = section.length === 2 && section[0] === "users";
  const page = person ? "person" : (section[0] ?? "overview");
  if (
    !Object.hasOwn(access, page) ||
    page === "csv" ||
    (!person && (page === "person" || section.length > 1))
  )
    notFound();
  const u = await guard(access[page]);
  const level = roles.indexOf(u.role);
  const nav = Object.keys(access).filter(
    (k) => k !== "csv" && k !== "person" && roles.indexOf(access[k]) <= level,
  );
  return (
    <Admin
      page={page}
      id={person ? section[1] : undefined}
      level={level}
      nav={nav}
    />
  );
}
