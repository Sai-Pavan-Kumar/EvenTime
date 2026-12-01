"use client";

import { EventGrid } from "@/lib/home/EventGrid";
import { usePersonalEvents } from "@/lib/events/usePersonalEvents";
import type { EventRow } from "@/types";

type CategoryEvent = Partial<EventRow> & { id: string };

export function CategoryEvents({
  publicEvents,
  category,
  fields,
}: {
  publicEvents: CategoryEvent[];
  category: string;
  fields: string;
}) {
  const events = usePersonalEvents(publicEvents, { column: "category", value: category, fields });

  if (events.length === 0) {
    return (
      <div className="py-20 text-center bg-white rounded-[32px] border border-dashed border-slate-200">
        <p className="text-slate-400 font-bold uppercase tracking-widest text-xs">No events found in this category</p>
      </div>
    );
  }

  return <EventGrid events={events} gridClass="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6" />;
}
