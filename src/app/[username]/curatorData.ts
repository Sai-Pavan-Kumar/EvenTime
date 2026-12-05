import { unstable_cache } from "next/cache";
import { curatorEventsTag } from "@/lib/events/eventCacheTags";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";

// Public profiles read as a guest: every field shown here is granted to anon, so a logged-in
// visitor saw the same page anyway. Reading without cookies lets the page be cached instead of
// running a function on every visit (bots crawl these from the sitemap).
const PROFILE_REFRESH_SECONDS = 3600; // Same as /leaderboard, so the two ET Scores stay in step.
const PROFILE_FIELDS = "id, full_name, username, college, avatar_url, et_score";
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Cleared when a profile's public fields change (settings save, account deletion), so a renamed or
// deleted curator never lingers for the full refresh window.
export const curatorTag = (username: string) => `curator_${username.toLowerCase()}`;

function createGuestClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } }
  );
}

export const getCachedCurator = (decodedUsername: string) =>
  unstable_cache(
    async () => {
      const curatorQuery = createGuestClient().from("profiles").select(PROFILE_FIELDS);
      // Only a regex-checked UUID is spliced into the .or() string; free-text usernames go through
      // .eq() so a URL like /x,role.eq.admin cannot add its own filter clauses.
      const { data } = await (UUID_REGEX.test(decodedUsername)
        ? curatorQuery.or(`username.eq.${decodedUsername},id.eq.${decodedUsername}`)
        : curatorQuery.eq("username", decodedUsername)
      ).maybeSingle();
      return data;
    },
    ["curator_profile", decodedUsername],
    { tags: ["leaderboard", curatorTag(decodedUsername)], revalidate: PROFILE_REFRESH_SECONDS }
  )();

export const getCachedCuratorStats = (curatorId: string) =>
  unstable_cache(
    async () => {
      const supabase = createGuestClient();
      const sixMonthsAgo = new Date();
      sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
      const sixMonthsAgoStr = sixMonthsAgo.toISOString().substring(0, 10);

      const [
        { count: totalEventCount },
        { data: allTimeSavesData },
        { data: events },
        { data: appSettings },
        { data: leaderboardRow },
      ] = await Promise.all([
        // True lifetime count, never filtered by date
        supabase
          .from("events")
          .select("id", { count: "exact", head: true })
          .eq("creator_id", curatorId)
          .eq("status", "approved"),
        // Lifetime saves, never filtered by date
        supabase.from("events").select("saved_count").eq("creator_id", curatorId).eq("status", "approved"),
        // Approved events from the last 6 months only (for display)
        supabase
          .from("events")
          .select("id, slug, title, category, date_string, end_date_string, location, city, poster_url, organizer_name, is_free, target_audience, saved_count")
          .eq("creator_id", curatorId)
          .eq("status", "approved")
          .gte("date_string", sixMonthsAgoStr)
          .or("college_only.is.null,college_only.eq.false")
          .order("created_at", { ascending: true }),
        supabase.from("app_settings").select("leaderboard_enabled").eq("id", 1).maybeSingle(),
        // Same source the leaderboard page uses, so the numbers match
        supabase.from("leaderboard_view").select("et_score").eq("user_id", curatorId).maybeSingle(),
      ]);

      const impactSaves = (allTimeSavesData || []).reduce(
        (total, event) => total + ((event as { saved_count?: number | null }).saved_count || 0),
        0
      );

      return {
        eventCount: totalEventCount || 0,
        impactSaves,
        events: events || [],
        leaderboardEnabled: appSettings?.leaderboard_enabled ?? null,
        leaderboardScore: leaderboardRow?.et_score ?? null,
      };
    },
    ["curator_stats", curatorId],
    { tags: ["leaderboard", curatorEventsTag(curatorId)], revalidate: PROFILE_REFRESH_SECONDS }
  )();
