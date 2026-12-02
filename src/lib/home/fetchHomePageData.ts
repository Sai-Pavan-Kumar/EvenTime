import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import type { EventRow } from "@/types";
import { fetchAllPages } from "@/lib/supabase/fetchAllPages";

// Past events stay in the database (curator profiles and event links still read them); the feed and
// calendar only carry the last two weeks, so the list stays small and under Supabase's row cap.
const PAST_DAYS_SHOWN = 14;

export async function fetchHomePageData() {
  // Use anon client so it's fully static and doesn't rely on cookies or auth headers
  const supabaseAnon = createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } }
  );

  const serverTime = new Date();
  const todayIST = new Date(serverTime.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const PUBLIC_EVENT_FIELDS = "id, slug, title, category, date_string, end_date_string, start_time, end_time, location, city, poster_url, organizer_name, is_free, is_featured, goal_tags, branch_tags, target_audience, is_virtual, college_only, college_id, colleges(name), profiles(username), interested_count, created_at";

  // CACHED: Fetch all public active events. This runs once and serves 1M users without hitting DB.
  const getCachedGlobalData = unstable_cache(
    async () => {
      // Fetch only public events (exclude strictly college-only events unless target audience allows it)
      const visibilityFilter = `college_only.is.null,college_only.eq.false,target_audience.cs.{"Everyone"}`;
      
      const oldestShown = new Date(todayIST);
      oldestShown.setDate(oldestShown.getDate() - PAST_DAYS_SHOWN);
      const oldestShownStr = oldestShown.toISOString().substring(0, 10);

      // Calendar dots come from these same events, so the calendar never marks a day a visitor
      // cannot open (a separate dates query also counted college-only events).
      const [eventRows, settingsRes] = await Promise.all([
        fetchAllPages((from, to) =>
          supabaseAnon
            .from("events")
            .select(PUBLIC_EVENT_FIELDS)
            .eq("status", "approved")
            .gte("date_string", oldestShownStr)
            .or(visibilityFilter)
            .order("is_featured", { ascending: false })
            .order("date_string", { ascending: true })
            // Tie-breaker so pages never overlap or skip rows that share a date.
            .order("id", { ascending: true })
            .range(from, to)
        ),
        supabaseAnon.from("app_settings").select("leaderboard_enabled").eq("id", 1).maybeSingle(),
      ]);

      const rawAllEvents = eventRows;
      const leaderboardEnabled = settingsRes.data?.leaderboard_enabled ?? true;

      return {
        rawAllEvents,
        leaderboardEnabled,
      };
    },
    ['global_events_cache_v5'],
    { tags: ['events', 'settings'], revalidate: false } // Pure on-demand revalidation on event change
  );

  // Grab the data instantly from Cache (No DB load)
  const { rawAllEvents, leaderboardEnabled } = await getCachedGlobalData();
  const allEvents = rawAllEvents as Partial<EventRow>[];

  // Derive dynamic lists from the cached events for filters
  const activeCategories = Array.from(new Set(allEvents.map(e => e.category).filter(Boolean) as string[]));
  const dynamicChips = activeCategories.length > 0 
    ? [{ name: "All", value: "" }, ...activeCategories.map(cat => ({ name: `${cat}s`, value: cat }))]
    : [];

  const activeLocations = Array.from(new Set(allEvents.map(e => e.city).filter(Boolean) as string[]));
  const dynamicLocationChips = activeLocations.length > 0
    ? [{ name: "Anywhere", value: "" }, ...activeLocations.map(loc => ({ name: loc, value: loc }))]
    : [];

  const allEventDates = Array.from(new Set(allEvents.map(e => e.date_string).filter(Boolean) as string[]));
  const featuredEvents = allEvents.filter(e => e.is_featured);

  return {
    allEvents,
    dynamicChips,
    dynamicLocationChips,
    allEventDates,
    featuredEvents,
    leaderboardEnabled,
    calendarDates: allEventDates,
    displayToday: `${todayIST.getDate()} ${todayIST.toLocaleDateString('en-US', { month: 'short' })}`
  };
}
