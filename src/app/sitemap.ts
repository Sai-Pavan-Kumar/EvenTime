import { MetadataRoute } from "next";
import { createClient } from "@supabase/supabase-js";
import { fetchAllPages } from "@/lib/supabase/fetchAllPages";

// Read by crawlers only, and every row here is public. Reading cookies made it run a function on
// each bot visit; as a guest it is cached and rebuilt at most once an hour.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://eventime.thesurfboard.in";
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } }
  );

  // Fetch all approved events along with their category and city
  // Paged: a single read stops at Supabase's 1,000-row cap, which hid the newest events from Google.
  const activeEvents = await fetchAllPages<{ slug: string; created_at: string | null; category: string | null; city: string | null }>(
    (from, to) =>
      supabase
        .from("events")
        .select("slug, created_at, category, city")
        .eq("status", "approved")
        .or("college_only.is.null,college_only.eq.false")
        .order("id", { ascending: true })
        .range(from, to)
  );

  // 1. Generate Event URLs
  const eventUrls = activeEvents.map((event) => ({
    url: `${baseUrl}/events/${event.slug}`,
    lastModified: event.created_at ? new Date(event.created_at) : new Date(),
    changeFrequency: "daily" as const,
    priority: 0.8,
  }));

  // 2. Extract unique Categories and generate URLs
  const uniqueCategories = Array.from(
    new Set(activeEvents.map((e) => e.category).filter((category): category is string => Boolean(category)))
  );
  
  const categoryUrls = uniqueCategories.map((category) => {
    const formattedCategory = category.toLowerCase().trim().replace(/\s+/g, '-');
    return {
      url: `${baseUrl}/categories/${encodeURIComponent(formattedCategory)}`,
      lastModified: new Date(),
      changeFrequency: "daily" as const,
      priority: 0.7,
    };
  });

  // 3. Extract unique Cities and generate URLs
  const uniqueCities = Array.from(
    new Set(activeEvents.map((e) => e.city).filter((city): city is string => Boolean(city)))
  );
  
  const cityUrls = uniqueCities.map((city) => {
    const formattedCity = city.toLowerCase().trim().replace(/\s+/g, '-');
    return {
      url: `${baseUrl}/cities/${encodeURIComponent(formattedCity)}`,
      lastModified: new Date(),
      changeFrequency: "daily" as const,
      priority: 0.7,
    };
  });

  // 3b. Fetch curator profile URLs
  const { data: curators } = await supabase
    .from("leaderboard_view")
    .select("username, user_id");

  const curatorUrls = (curators || [])
    .filter((c) => c.username)
    .map((c) => ({
      url: `${baseUrl}/${c.username}`,
      lastModified: new Date(),
      changeFrequency: "weekly" as const,
      priority: 0.5,
    }));

  // 4. Return the combined sitemap array
  return [
    {
      url: baseUrl,
      lastModified: new Date(),
      changeFrequency: "always" as const,
      priority: 1,
    },
    {
      url: `${baseUrl}/leaderboard`,
      lastModified: new Date(),
      changeFrequency: "daily" as const,
      priority: 0.9,
    },
    ...categoryUrls,
    ...cityUrls,
    ...eventUrls,
    ...curatorUrls,
  ];
}