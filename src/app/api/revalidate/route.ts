import { revalidateTag, revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { EVENTS_FEED_TAG, eventDetailTag, revalidateChangedEvents } from '@/lib/events/eventCacheTags';

function safeCompare(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

// Lightweight memory debounce to absorb rapid concurrent webhook hits
let lastRevalidatedAt = 0;
const DEBOUNCE_WINDOW_MS = 2000;

export async function POST(request: Request) {
  try {
    const webhookSecret = process.env.SUPABASE_WEBHOOK_SECRET;
    const incomingSecret =
      request.headers.get('x-webhook-secret') ||
      request.headers.get('x-revalidate-secret') ||
      request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');

    if (!webhookSecret || !safeCompare(incomingSecret, webhookSecret)) {
      return NextResponse.json({ message: 'Invalid token' }, { status: 401 });
    }

    let payload: any = null;
    try {
      payload = await request.json();
    } catch {
      // Body may be empty on direct pings, which is fine
    }

    const now = Date.now();
    const shouldFullRevalidate = now - lastRevalidatedAt > DEBOUNCE_WINDOW_MS;

    if (shouldFullRevalidate) {
      lastRevalidatedAt = now;
      // Only the shared lists. City, category, event and profile pages are cleared per event below;
      // clearing the whole layout here let bots rebuild every page after each import.
      revalidateTag(EVENTS_FEED_TAG, 'max');
      revalidatePath('/', 'page');
      revalidatePath('/search', 'page');
      revalidatePath('/cities', 'page');
      revalidatePath('/api/buffet');
    }

    // Not debounced: each event in an import touches its own city, category and curator pages.
    revalidateChangedEvents([payload?.record, payload?.old_record]);
    const modifiedSlug = payload?.record?.slug || payload?.old_record?.slug || payload?.slug;
    if (modifiedSlug) {
      revalidateTag(eventDetailTag(modifiedSlug), 'max');
      revalidatePath(`/events/${modifiedSlug}`, 'page');
    }

    return NextResponse.json({
      revalidated: true,
      throttled: !shouldFullRevalidate,
      slug: modifiedSlug || null,
      now,
    });
  } catch (err: any) {
    console.error('[API/Revalidate] Error:', err);
    return NextResponse.json({ message: 'Error revalidating' }, { status: 500 });
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, x-webhook-secret, x-revalidate-secret, authorization',
    },
  });
}
