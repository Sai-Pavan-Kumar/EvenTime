"use client";

import Link from "next/link";
import { LoadMoreGrid } from "@/components/shared/LoadMoreGrid";
import { MapPin } from "@/components/icons";
import { usePersonalEvents } from "@/lib/events/usePersonalEvents";
import { shortDate, upcomingFilter } from "../cityEvents";
import { CityHero } from "./CityHero";

type CityEvent = { id: string; date_string: string; is_free?: boolean | null };

interface CityEventsViewProps {
  publicEvents: CityEvent[];
  city: string;
  cityName: string;
  isOnline: boolean;
  heading: string;
  cityImage?: string;
  hostHref: string;
  hostLabel: string;
  fields: string;
  // Dates come from the server so the groups match what the cached page was built with.
  today: string;
  soonDate: string;
  soonDays: number;
}

export function CityEventsView(props: CityEventsViewProps) {
  const { publicEvents, city, cityName, isOnline, heading, cityImage, hostHref, hostLabel, fields, today, soonDate, soonDays } = props;
  const events = usePersonalEvents(publicEvents, { column: "city", value: city, fields, extraFilter: upcomingFilter(today) });

  // Running events started before today, so they naturally land in "soon"
  const eventGroups = [
    { title: `Next ${soonDays} days`, events: events.filter((e) => e.date_string <= soonDate) },
    { title: "Later", events: events.filter((e) => e.date_string > soonDate) },
  ].filter((group) => group.events.length > 0);

  const nextDate = events[0]?.date_string;
  const heroStats = nextDate
    ? {
        upcoming: events.length,
        next: nextDate < today ? "Now" : nextDate === today ? "Today" : shortDate(nextDate),
        free: events.filter((e) => e.is_free).length,
      }
    : null;

  return (
    <>
      <CityHero heading={heading} cityImage={cityImage} hostHref={hostHref} hostLabel={hostLabel} stats={heroStats} />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {events.length > 0 ? (
          <div className="space-y-12">
            {eventGroups.map((group) => (
              <section key={group.title}>
                <h2 className="mb-6 flex items-baseline gap-2 text-2xl md:text-3xl font-black text-slate-900 font-heading tracking-tight">
                  {group.title}
                  <span className="text-base font-bold text-slate-500">{group.events.length}</span>
                </h2>
                <LoadMoreGrid events={group.events} gridClass="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6" />
              </section>
            ))}
          </div>
        ) : (
          <div className="py-20 flex flex-col items-center justify-center text-center bg-white rounded-[32px] border border-dashed border-slate-200 shadow-sm">
            <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mb-4">
              <MapPin className="w-6 h-6 text-slate-300" />
            </div>
            <h3 className="text-slate-900 font-bold text-lg font-heading">No Upcoming Events</h3>
            <p className="text-slate-500 font-medium text-sm mt-2 max-w-sm">
              There are no upcoming {isOnline ? "online events" : `events in ${cityName}`} right now. Check back soon or host the first one!
            </p>
            <Link
              href={hostHref}
              className="mt-6 px-6 py-3 bg-brand-primary text-white font-bold rounded-xl hover:bg-brand-primary/90 transition-all text-sm shadow-sm active:scale-95 flex items-center gap-2"
            >
              {hostLabel}
            </Link>
          </div>
        )}
      </div>
    </>
  );
}
