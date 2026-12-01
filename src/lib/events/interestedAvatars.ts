import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";

// No timer: these caches only change when someone shows or drops interest, and every such path
// clears them by tag (a web tap through refreshEventInterest, account deletion in
// deleteAccountAction). A timer here also set how often every visited event page rebuilt, since a
// page takes the shortest revalidate of the caches inside it: at 60s that ate most of the Vercel
// CPU allowance. Anything new that writes interested_events must clear eventInterestTag too.
const INTEREST_REVALIDATE = false;
const INTERESTED_AVATARS_LIMIT = 3;

export const eventInterestTag = (eventId: string) => `event_interested_${eventId}`;

export const getCachedInterestedAvatars = (eventId: string) =>
  unstable_cache(
    async () => {
      // Two reads because the table has no foreign key to profiles, so a join cannot work.
      // Server key because guests lose access to user_id once the private-columns migration runs.
      const admin = createAdminClient();
      const { data: interestRows } = await admin
        .from("interested_events")
        .select("user_id")
        .eq("event_id", eventId)
        .order("created_at", { ascending: false })
        .limit(INTERESTED_AVATARS_LIMIT);
      const userIds = (interestRows || []).map((row) => row.user_id);
      if (userIds.length === 0) return [];
      const { data: profiles } = await admin
        .from("profiles")
        .select("username, avatar_url")
        .in("id", userIds)
        .is("deleted_at", null);
      return profiles || [];
    },
    ["interested_avatars_v2", eventId],
    { tags: [eventInterestTag(eventId)], revalidate: INTEREST_REVALIDATE }
  )();

export type InterestSummary = { count: number; faces: (string | null)[] };

// A feed asks for the same ~20 ids on every visit. Reading 2 cache entries per id (up to 48 per
// request) averaged about 600ms of CPU per call, so the whole batch is one entry. It carries every
// id's tag, so a tap on any one of those events still clears it immediately.
export const getCachedInterestSummaries = (eventIds: string[]) => {
  const sortedIds = [...eventIds].sort();
  return unstable_cache(
    async () => {
      const entries = await Promise.all(
        sortedIds.map(async (id) => {
          const [avatars, count] = await Promise.all([getCachedInterestedAvatars(id), getCachedInterestCount(id)]);
          // Kept even when null: someone with no username yet still counts and gets a default face.
          const summary: InterestSummary = { count, faces: avatars.map((avatar) => avatar.username) };
          return [id, summary] as const;
        })
      );
      return Object.fromEntries(entries);
    },
    ["interest_summaries", sortedIds.join(",")],
    { tags: sortedIds.map(eventInterestTag), revalidate: INTEREST_REVALIDATE }
  )();
};

export const getCachedInterestCount = (eventId: string) =>
  unstable_cache(
    async () => {
      const { count } = await createAdminClient()
        .from("interested_events")
        .select("event_id", { count: "exact", head: true })
        .eq("event_id", eventId);
      return count ?? 0;
    },
    ["interested_count", eventId],
    { tags: [eventInterestTag(eventId)], revalidate: INTEREST_REVALIDATE }
  )();
