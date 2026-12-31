"use client";
import { Command } from "cmdk";
import { useRouter } from "next/navigation";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, useApp } from "../shell";
import { Modal } from "../ui";
import { address, short, type Home } from "@/lib/model";
import type { Directory } from "@/lib/admin";
export default function Palette({ close }: { close: () => void }) {
  const router = useRouter();
  const [q, set] = useState(""),
    [term, change] = useState(""),
    { t, me } = useApp();
  useEffect(() => {
    const timer = setTimeout(() => change(q.trim()), 250);
    return () => clearTimeout(timer);
  }, [q]);
  const { data } = useQuery({
    queryKey: ["home"],
    queryFn: () => api<Home>("home"),
  });
  const users = useQuery({
    queryKey: ["users", term],
    queryFn: () => api<Directory>("admin/users?q=" + encodeURIComponent(term)),
    enabled:
      !!me && me.role !== "USER" && term.length > 1 && term.length <= 100,
    gcTime: 0,
  });
  const found = useQuery({
    queryKey: ["profile-search", term],
    queryFn: () =>
      api<{ name: string; href: string }[]>(
        "users/search?q=" + encodeURIComponent(term),
      ),
    enabled: term.length >= 2 && term.length <= 100,
    gcTime: 0,
  });
  const items = [
    ["Watch · Band4Band TV", "/watch"],
    ["Stakes", "/stakes"],
    ["Band4Band · Live SOL", "/band4band"],
    ["Print a receipt", "/receipt"],
    ["Squads · 5×5", "/squads"],
    ["Weekly Hall", "/hall"],
    ["Battle", "/battles"],
    ["Leaderboard", "/leaderboard"],
    ["Lab", "/lab"],
    ["Profile", "/profile"],
    ["Docs", "/docs"],
  ];
  if (me && me.role !== "USER") items.push(["Admin", "/admin"]);
  for (const p of found.data ?? []) items.unshift([p.name, p.href]);
  if (!found.data?.length && /^@?[a-zA-Z0-9_]{3,20}$/.test(q.trim())) {
    const handle = q.trim().replace(/^@/, "");
    items.unshift(["Profile @" + handle, "/u/" + handle]);
  }
  if (
    address.safeParse(q.trim()).success ||
    /^[a-z0-9_:+/-]{26,100}$/i.test(q.trim())
  )
    items.unshift([
      "Scan " + q.trim(),
      "/receipt?wallet=" + encodeURIComponent(q.trim()),
    ]);
  for (const b of data?.recent ?? [])
    items.push([
      (b.title || "Battle") + " · " + b.slug + " · " + short(b.walletA),
      "/battles/" + b.slug,
    ]);
  for (const u of users.data?.rows ?? [])
    items.unshift([
      (u.displayName || "User") + " " + u.walletAddress,
      "/admin/users/" + u.id,
    ]);
  return (
    <Modal title={t("Быстрый поиск", "Quick search")} close={close}>
      <Command shouldFilter={false}>
        <Command.Input
          autoFocus
          value={q}
          onValueChange={set}
          placeholder={t("@ник, адрес, раздел", "@username, wallet or page")}
        />
        <Command.List>
          <Command.Empty>{t("Нет результатов", "No results")}</Command.Empty>
          {items
            .filter(
              ([v, h]) =>
                v.toLowerCase().includes(q.trim().toLowerCase()) ||
                h.startsWith("/admin/users/") ||
                h.startsWith("/u/"),
            )
            .map(([v, h]) => (
              <Command.Item
                key={h}
                value={h}
                onSelect={() => {
                  close();
                  router.push(h);
                }}
              >
                {v}
              </Command.Item>
            ))}
        </Command.List>
      </Command>
    </Modal>
  );
}
