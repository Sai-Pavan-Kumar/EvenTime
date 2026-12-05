import { Metadata } from "next";
import { notFound } from "next/navigation";
import { Navbar } from "@/components/layout/Navbar";
import { getCityConfig } from "@/lib/city-config";
import { CITIES } from "@/lib/constants/cities";
import { toJsonLd } from "@/lib/utils";
import { unstable_cache } from "next/cache";
import { cityEventsTag } from "@/lib/events/eventCacheTags";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { ONLINE_CITY, PUBLIC_AUDIENCE_FILTER, cityLabel, localDateString, resolveCity, upcomingFilter } from "../cityEvents";
import { CityEventsView } from "./CityEventsView";

const SOON_DAYS = 7;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ city: string }>;
}): Promise<Metadata> {
  const { city } = await params;
  const resolved = resolveCity(city);
  if (!resolved) {
    return { title: "City Not Found | EvenTime" };
  }
  const isOnline = resolved === ONLINE_CITY;

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://eventime.thesurfboard.in";
  const title = isOnline ? "Online Events | EvenTime" : `Events in ${resolved} | EvenTime`;
  const description = isOnline
    ? "Discover the best online events, hackathons, and meetups on EvenTime."
    : `Discover the best events, hackathons, and meetups in ${resolved} on EvenTime.`;

  return {
    title,
    description,
    alternates: { canonical: `${baseUrl}/cities/${city}` },
    openGraph: {
      title,
      description,
      url: `${baseUrl}/cities/${city}`,
      type: "website",
    },
    twitter: { card: "summary", title, description },
  };
}

// Cached for every visitor: the logged-in extras load in the browser (see CityEventsView).
export const revalidate = 600;

// Empty on purpose: each city page is built on its first visit, then served from the cache.
export async function generateStaticParams() {
  return [];
}

export default async function CityPage({
  params,
}: {
  params: Promise<{ city: string }>;
}) {
  const { city } = await params;
  const resolved = resolveCity(city);
  if (!resolved) {
    notFound();
  }
  const isOnline = resolved === ONLINE_CITY;
  const cityName = cityLabel(resolved);
  const heading = isOnline ? "Online Events" : cityName;
  const today = localDateString();

  const EVENT_FIELDS = "id, slug, title, category, date_string, end_date_string, start_time, location, city, poster_url, organizer_name, is_free, is_featured, target_audience, college_id, creator_id, profiles(username)";

  // CACHED: public events for this city (same for every anonymous/non-student visitor)
  const getCachedPublicCityEvents = unstable_cache(
    async () => {
      const supabaseAnon = createSupabaseClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        { auth: { persistSession: false } }
      );
      // Throwing keeps a failed read out of the cache
      const { data, error } = await supabaseAnon
        .from("events")
        .select(EVENT_FIELDS)
        .eq("status", "approved")
        .ilike("city", resolved)
        .or(upcomingFilter(today))
        .or(PUBLIC_AUDIENCE_FILTER)
        .order("date_string", { ascending: true })
        .limit(50);
      if (error) throw error;
      return data || [];
    },
    [`city_events_${resolved.toLowerCase()}`],
    { tags: [cityEventsTag(resolved)], revalidate: 600 } // 10 minutes
  );

  // Not caught: the page is cached now, and a failed rebuild keeps serving the last good copy
  // instead of storing a "could not load" page for everyone. A first visit that fails shows error.tsx.
  const publicEvents = await getCachedPublicCityEvents();

  const soonLimit = new Date();
  soonLimit.setDate(soonLimit.getDate() + SOON_DAYS);
  const soonDate = localDateString(soonLimit);
  const hostHref = `/events/new?city=${encodeURIComponent(resolved)}`;
  const hostLabel = isOnline ? "Host an online event" : `Host An Event in ${cityName}`;

  const cityConfig = getCityConfig(resolved);

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://eventime.thesurfboard.in";
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: publicEvents.slice(0, 20).map((ev, i) => ({
      "@type": "ListItem",
      position: i + 1,
      item: {
        "@type": "Event",
        name: ev.title,
        startDate: ev.date_string || undefined,
        eventAttendanceMode: isOnline ? "https://schema.org/OnlineEventAttendanceMode" : "https://schema.org/OfflineEventAttendanceMode",
        eventStatus: "https://schema.org/EventScheduled",
        location: isOnline
          ? { "@type": "VirtualLocation", url: `${baseUrl}/events/${ev.slug}` }
          : { "@type": "Place", name: ev.location || cityName, address: cityName },
        image: ev.poster_url ? [ev.poster_url] : undefined,
        organizer: ev.organizer_name ? { "@type": "Organization", name: ev.organizer_name } : undefined,
        isAccessibleForFree: ev.is_free ?? undefined,
        url: `${baseUrl}/events/${ev.slug}`,
      },
    })),
  };

  return (
    <main className="min-h-screen bg-surface-base pb-24">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: toJsonLd(jsonLd) }}
      />
      <Navbar />
      
      <CityEventsView
        publicEvents={publicEvents}
        city={resolved}
        cityName={cityName}
        isOnline={isOnline}
        heading={heading}
        cityImage={cityConfig?.backgroundImage}
        hostHref={hostHref}
        hostLabel={hostLabel}
        fields={EVENT_FIELDS}
        today={today}
        soonDate={soonDate}
        soonDays={SOON_DAYS}
      />
    </main>
  );
}