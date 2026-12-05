import { revalidateTag } from "next/cache";

// One event change used to clear the whole site, and bots then rebuilt every page at our CPU cost.
// Each page now carries the narrowest tag that covers its data, so a change clears only its pages.

// Home feed, buffet, search, sitemap and the cities index: small set, always rebuilt on any change.
export const EVENTS_FEED_TAG = "events";

// Same shape as the city/category URL segment, so "New Delhi" and "new-delhi" give one tag.
const tagKey = (value: string) => value.trim().toLowerCase().replace(/[\s-]+/g, "-");

export const cityEventsTag = (city: string) => `city_${tagKey(city)}`;
export const categoryEventsTag = (category: string) => `category_${tagKey(category)}`;
export const eventDetailTag = (slugOrId: string) => `event_${slugOrId}`;
export const curatorEventsTag = (creatorId: string) => `curator_events_${creatorId}`;

export type ChangedEvent = {
  id?: string | null;
  slug?: string | null;
  city?: string | null;
  category?: string | null;
  creator_id?: string | null;
} | null | undefined;

// Pass both the old and new row on an update, so an event moved to another city leaves the old page too.
export function tagsForChangedEvents(events: ChangedEvent[]): string[] {
  const tags = new Set<string>();
  for (const event of events) {
    if (!event) continue;
    if (event.slug) tags.add(eventDetailTag(event.slug));
    // The event page is cached under the id too when opened by a UUID link.
    if (event.id) tags.add(eventDetailTag(event.id));
    if (event.city?.trim()) tags.add(cityEventsTag(event.city));
    if (event.category?.trim()) tags.add(categoryEventsTag(event.category));
    if (event.creator_id) tags.add(curatorEventsTag(event.creator_id));
  }
  return [...tags];
}

export function revalidateChangedEvents(events: ChangedEvent[]) {
  tagsForChangedEvents(events).forEach((tag) => revalidateTag(tag, "max"));
}
