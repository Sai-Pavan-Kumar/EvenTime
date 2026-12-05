import { Metadata } from "next";
import { notFound } from "next/navigation";
import { Navbar } from "@/components/layout/Navbar";
import { CategoryEvents } from "./CategoryEvents";
import { unstable_cache } from "next/cache";
import { categoryEventsTag } from "@/lib/events/eventCacheTags";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { categoriesList } from "@/features/create-event/constants";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ category: string }>;
}): Promise<Metadata> {
  const { category } = await params;
  // Convert URL friendly "hackathons-and-events" back to "hackathons and events"
  const decodedCategory = decodeURIComponent(category).replace(/-/g, ' ');
  const normalized = decodedCategory.trim().toLowerCase();
  const matchedCategory = categoriesList.find((c) => c.toLowerCase() === normalized);

  if (!matchedCategory) {
    return {
      title: "Category Not Found | EvenTime",
      description: "The requested category could not be found in the EvenTime directory.",
    };
  }

  return {
    title: `${matchedCategory} Events | EvenTime`,
    description: `Discover the best ${matchedCategory.toLowerCase()} events, meetups, and workshops on EvenTime.`,
  };
}

// Cached for every visitor: the logged-in extras load in the browser (see CategoryEvents).
export const revalidate = 600;

// Empty on purpose: each category page is built on its first visit, then served from the cache.
export async function generateStaticParams() {
  return [];
}

export default async function CategoryPage({
  params,
}: {
  params: Promise<{ category: string }>;
}) {
  const { category } = await params;
  const decodedCategory = decodeURIComponent(category).replace(/-/g, ' ');
  const normalized = decodedCategory.trim().toLowerCase();
  const matchedCategory = categoriesList.find((c) => c.toLowerCase() === normalized);

  if (!matchedCategory) {
    notFound();
  }

  const CATEGORY_FIELDS = "id, slug, title, category, date_string, end_date_string, start_time, location, city, poster_url, organizer_name, is_free, is_featured, target_audience, college_id, creator_id";

  // CACHED: public events for this category (same for every anonymous/non-student visitor)
  const getCachedPublicCategoryEvents = unstable_cache(
    async () => {
      const supabaseAnon = createSupabaseClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        { auth: { persistSession: false } }
      );
      const today = new Date();
      const sixMonthsAgo = new Date(today);
      sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
      const sixMonthsAgoStr = sixMonthsAgo.toISOString().substring(0, 10);

      const { data } = await supabaseAnon
        .from("events")
        .select(CATEGORY_FIELDS)
        .eq("status", "approved")
        .ilike("category", matchedCategory)
        .gte("date_string", sixMonthsAgoStr)
        .or(`college_only.is.null,college_only.eq.false,target_audience.cs.{"Everyone"}`)
        .order("date_string", { ascending: true })
        .limit(50);
      return data || [];
    },
    [`category_events_${matchedCategory.toLowerCase()}`],
    { tags: [categoryEventsTag(matchedCategory)], revalidate: 600 } // 10 minutes
  );

  const publicEvents = await getCachedPublicCategoryEvents();

  return (
    <main className="min-h-screen bg-surface-base">
      <Navbar />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="mb-10">
          <h1 className="text-4xl font-heading font-black text-slate-900 capitalize">
            {matchedCategory} Events
          </h1>
          <p className="text-slate-500 font-medium mt-2">
            Discover and join the best {matchedCategory.toLowerCase()} events.
          </p>
        </div>

        <CategoryEvents publicEvents={publicEvents} category={matchedCategory} fields={CATEGORY_FIELDS} />
      </div>
    </main>
  );
}