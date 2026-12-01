"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { createClient } from "@/lib/supabase/client";

type EventLike = { id: string; date_string?: string | null };

export interface PersonalEventsScope {
  column: "city" | "category";
  value: string;
  fields: string;
  // Matches the page's own date window, so a personal event never shows where a public one couldn't.
  extraFilter?: string;
}

// City and category pages are cached for every visitor. The only per-person part is the events
// a logged-in user may see beyond the public list: their own, and their college's if they are a
// student. Those are fetched here in the browser, exactly like the home page does, instead of
// making the whole page read cookies and run a function on every visit.
export function usePersonalEvents<T extends EventLike>(publicEvents: T[], scope: PersonalEventsScope): T[] {
  const { user, profile } = useAuth();
  const [personalEvents, setPersonalEvents] = useState<T[]>([]);
  const collegeId = profile?.user_type === "student" ? profile?.college_id : null;
  const { column, value, fields, extraFilter } = scope;

  useEffect(() => {
    if (!user) return;
    let isCurrent = true;
    const visibleTo = collegeId ? `creator_id.eq.${user.id},college_id.eq.${collegeId}` : `creator_id.eq.${user.id}`;

    let query = createClient()
      .from("events")
      .select(fields)
      .eq("status", "approved")
      .ilike(column, value)
      .or(visibleTo);
    if (extraFilter) query = query.or(extraFilter);

    query
      .order("date_string", { ascending: true })
      .limit(50)
      .then(({ data }) => {
        // A failed read keeps the public list, which is what a logged-out visitor sees anyway.
        if (isCurrent) setPersonalEvents((data as unknown as T[]) || []);
      });

    return () => {
      isCurrent = false;
    };
  }, [user, collegeId, column, value, fields, extraFilter]);

  // Signed out (or nothing extra): the cached public list is the whole page.
  if (!user || personalEvents.length === 0) return publicEvents;

  const merged = new Map<string, T>();
  [...publicEvents, ...personalEvents].forEach((event) => merged.set(event.id, event));
  return Array.from(merged.values()).sort((a, b) => (a.date_string || "").localeCompare(b.date_string || ""));
}
