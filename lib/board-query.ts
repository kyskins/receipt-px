import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "./db";

// Keep raw units until aggregation. Both profile and leaderboard use the same fee rounding.
const net = Prisma.sql`CASE WHEN m.outcome IS NULL OR m.outcome='Draw' THEN 0
 WHEN (m."creatorId"=u.id)=(m.outcome='CreatorWins') THEN
 m."stakeAmountRaw"::numeric-floor(m."stakeAmountRaw"::numeric*2*m."feeBps"/10000)
 ELSE -m."stakeAmountRaw"::numeric END`;
export async function networkProfit(id: string) {
  return db.$queryRaw<{ network: string; value: number }[]>`
 SELECT m.network,(sum(${net})/1000000)::float8 AS value
 FROM "StakedMatch" m JOIN "User" u ON u.id=${id}
 JOIN "User" a ON a.id=m."creatorId" JOIN "User" b ON b.id=m."opponentId"
 WHERE m.status='RESOLVED' AND (u.id=m."creatorId" OR u.id=m."opponentId")
 AND a.status IN ('ACTIVE','VIP') AND b.status IN ('ACTIVE','VIP') AND NOT a."isDemo" AND NOT b."isDemo"
 GROUP BY m.network`;
}
type Ranked = {
  name: string;
  country: string | null;
  href: string;
  value: number;
  detail: string;
  mine: boolean;
  verified: boolean;
  total: number;
  rank: number;
};
export async function rankedPage({
  tab,
  family,
  period,
  network,
  cutoff,
  per,
  min,
  search,
  region,
  viewer,
  q,
}: {
  tab: string;
  family: string;
  period: string;
  network: string;
  cutoff: number;
  per: number;
  min: number;
  search: string;
  region: string | null;
  viewer?: string;
  q: URLSearchParams;
}) {
  const page = Math.max(
    1,
    Math.min(100000000, Math.floor(Number(q.get("page"))) || 1),
  );
  const sql = Prisma.sql;
  const from = new Date(cutoff);
  const value =
    tab === "elo"
      ? sql`u."eloRating"`
      : tab === "stakes"
        ? sql`p.profit`
        : tab === "roi"
          ? sql`p.roi`
          : sql`balance`;
  const detail =
    tab === "elo"
      ? sql`'×'||u."currentWinStreak"`
      : tab === "stakes"
        ? sql`${network}::text`
        : tab === "roi"
          ? sql`'% · '||p.trades||' trades'`
          : sql`'USDT'`;
  const aux =
    tab === "stakes"
      ? sql`JOIN LATERAL (
 SELECT (sum(${net})/1000000)::float8 AS profit FROM "StakedMatch" m
 WHERE (m."creatorId"=u.id OR m."opponentId"=u.id) AND m.status='RESOLVED'
 AND m.network=${network} AND m."endsAt">=${from}) p ON p.profit IS NOT NULL`
      : tab === "roi"
        ? sql`JOIN LATERAL (
 SELECT (r."metricsJson"->>'roi')::float8 AS roi,(r."metricsJson"->>'trades')::int AS trades
 FROM "Receipt" r WHERE r."createdByUserId"=u.id AND r."isVerifiedOwner" AND NOT r.simulated
 AND NOT r."isHidden" AND NOT r."hideUsd" AND r."removedAt" IS NULL AND r.timeframe=${period}
 AND r."createdAt">=${from} AND jsonb_typeof(r."metricsJson"->'roi')='number'
 AND jsonb_typeof(r."metricsJson"->'trades')='number' ORDER BY r."createdAt" DESC,r.id LIMIT 1
 ) p ON p.trades>=${Number.isFinite(min) ? Math.max(10, min) : 10}`
        : Prisma.empty;
  const list =
    tab === "countries"
      ? sql`SELECT country AS name,country,'' AS href,sum(balance) AS value,'USDT' AS detail,bool_or(mine) AS mine,true AS verified,0 AS total FROM eligible WHERE balance IS NOT NULL AND country IS NOT NULL GROUP BY country`
      : tab === "squads"
        ? sql`SELECT '['||tag||'] @'||handle AS name,NULL::text AS country,'/squad/'||handle AS href,xp AS value,
 'XP · '||round(coalesce(sum(balance),0),2)||' USDT · '||wins||' W' AS detail,bool_or(mine) AS mine,true AS verified,coalesce(sum(balance),0) AS total
 FROM eligible WHERE handle IS NOT NULL AND NOT frozen AND disbanded IS NULL GROUP BY tag,handle,xp,wins`
        : sql`SELECT name,country,'/u/'||u.username AS href,${value} AS value,${detail} AS detail,mine,verified,0 AS total FROM eligible u ${aux} WHERE ${value} IS NOT NULL`;
  // Return at most one page plus the viewer, even for the around-me query.
  const records = await db.$queryRaw<
    (Ranked & { count: number; page: number })[]
  >`
 WITH accounts AS (
 SELECT u.id,u.username,u."eloRating",u."currentWinStreak",u."countryCode" AS country,
 coalesce('['||s.tag||'] ','')||'@'||u.username AS name,u.id=${viewer ?? ""} AS mine,
 EXISTS(SELECT 1 FROM "LinkedWallet" w WHERE w."userId"=u.id AND w."isVerified") AS verified,
 s.tag,s.handle,s."totalXp" AS xp,s."winsCount" AS wins,s."isFrozen" AS frozen,s."disbandedAt" AS disbanded,
 CASE WHEN u."showBalancePublic" AND u."cachedBalanceAt">=${new Date(Math.max(cutoff, Date.now() - 86400000))} AND u."cachedBalanceUsdt" IS NOT NULL
 THEN ${family === "ALL" ? sql`u."cachedBalanceUsdt"` : sql`CASE WHEN u."showWalletsPublic" THEN (u."cachedBreakdown"->'byFamily'->>${family}::text)::numeric END`} END AS balance
 FROM "User" u LEFT JOIN "SquadMember" sm ON sm."userId"=u.id LEFT JOIN "Squad" s ON s.id=sm."squadId"
 WHERE u.status IN ('ACTIVE','VIP') AND NOT u."isDemo" AND NOT u."isBot" AND NOT u."excludeFromLeaderboard"
 AND u.username IS NOT NULL ${tab === "elo" ? Prisma.empty : sql`AND u."showBalancePublic"`}
 ${region ? sql`AND u."countryCode"=${region}` : Prisma.empty}
 ${q.get("open") === "1" ? sql`AND EXISTS(SELECT 1 FROM "StakedMatch" m WHERE m."creatorId"=u.id AND m.status='OPEN' AND m."expectedOpponent" IS NULL AND m."joinDeadline">=now())` : Prisma.empty}
 ), eligible AS (SELECT * FROM accounts WHERE true
 ${tab !== "elo" || q.get("verified") === "1" ? sql`AND verified` : Prisma.empty}
 ${search ? sql`AND (strpos(lower(name),${search})>0 OR strpos(lower(country),${search})>0)` : Prisma.empty}),
 entries AS (${list}), ranked AS (
 SELECT *, row_number() OVER (ORDER BY value DESC,name,href)::int AS rank FROM entries),
 bounds AS (SELECT count(*)::int AS count,least(${page}::int,ceil(count(*)::numeric/${per})::int) AS requested,
 max(rank) FILTER(WHERE mine) AS own FROM ranked),
 paged AS (SELECT count,CASE WHEN ${q.has("around")} AND own IS NOT NULL THEN ceil(own::numeric/${per})::int ELSE requested END AS page FROM bounds)
 SELECT name,country,href,value::float8,detail,mine,verified,total::float8,rank,count,page FROM ranked CROSS JOIN paged
 WHERE mine OR rank BETWEEN (page-1)*${per}+1 AND page*${per} ORDER BY rank`;
  const total = records[0]?.count ?? 0,
    current = records[0]?.page ?? 1;
  const rows = records.map(
    ({ name, country, href, value, detail, mine, verified, total, rank }) => ({
      name,
      country,
      href,
      value,
      detail,
      mine,
      verified,
      total,
      rank,
    }),
  );
  return {
    mine: rows.find((r) => r.mine),
    rows: rows.filter((r) => Math.ceil(r.rank / per) === current),
    pages: Math.max(1, Math.ceil(total / per)),
    page: current,
    total,
    updatedAt: new Date(),
  };
}
