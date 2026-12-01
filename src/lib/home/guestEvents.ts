import type { EventRow } from "@/types";
import { parseEventDateString } from "@/lib/utils/date";

type HomeEvent = Partial<EventRow>;

// The logged-out landing shows at most 12 events (grid and ticker). Twice that leaves room for
// events that end between the cached page being built and a visitor opening it.
const SOONEST_KEPT = 24;

const dateValue = (event: HomeEvent) => parseEventDateString(event.date_string || "")?.getTime() ?? Infinity;

function firstOfEach(events: HomeEvent[], key: (event: HomeEvent) => string | null | undefined) {
  const seen = new Set<string>();
  return events.filter((event) => {
    const value = key(event);
    if (!value || seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

// Shipping all upcoming events in the home HTML cost ~270 KB that a logged-out phone had to parse
// before the page answered a tap, for a landing that shows a dozen. This keeps exactly what the
// landing and its filter chips read, so they render the same; anything else loads /api/buffet.
export function pickGuestLandingEvents(upcomingEvents: HomeEvent[]): HomeEvent[] {
  const bySoonest = [...upcomingEvents].sort((a, b) => dateValue(a) - dateValue(b));
  const kept = new Set<HomeEvent>([
    ...bySoonest.slice(0, SOONEST_KEPT),
    // Hero cards: first event of each category in date order.
    ...firstOfEach(bySoonest, (e) => e.category),
    // Filter chips: categories and cities in the order the full list names them.
    ...firstOfEach(upcomingEvents, (e) => e.category),
    ...firstOfEach(upcomingEvents, (e) => e.city),
  ]);
  return upcomingEvents.filter((event) => kept.has(event));
}
