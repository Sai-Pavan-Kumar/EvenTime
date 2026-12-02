  "use client";

  import Image from "next/image";
  import Link from "next/link";
  import { Bookmark, Calendar, Share2, Check, X, IndianRupee, MapPin } from "@/components/icons";
  import { CardInterestFaces, useInterestSummary } from "./CardInterestFaces";
  import { toast } from "sonner";
  import { useState, useEffect, useSyncExternalStore } from "react";
  import { createPortal } from "react-dom";
  import { createClient } from "@/lib/supabase/client";
  import { format, differenceInCalendarDays } from "date-fns";
  import { motion, AnimatePresence } from "framer-motion";
  import { getCategoryConfig } from "@/lib/category-config";
  import { parseEventDateString, checkIsEventPast, formatEventDateRange } from "@/lib/utils/date";
  import { eventSync } from "@/lib/events/eventSync";
  import { isEventNew, markEventAsSeen } from "@/lib/events/eventSeenTracker";

  interface EventCardProps {
    id: string;   // MUST be the exact UUID from database
    slug: string; // NEW: MUST be the slug for URLs
    title: string;
    category: string;
    date: string;
    endDateString?: string | null;
    startTime?: string | null;
    endTime?: string | null;
    city: string;
    imageUrl: string;
    organizerName: string;
    organizerUsername?: string; // NEW: links to curator's public page
    creatorId?: string;
    hideOrganizer?: boolean; // NEW: hide "Curated by" line (used on the curator's own page)
    hidePastBadge?: boolean; // NEW: hide the "Past Event" badge (used inside a dedicated Archive tab)
    isFree: boolean;
    isFeatured?: boolean;
    matchLabel?: string;
    audience?: string[]; 
    interestedCount?: number; // NEW: Dedicated count for interested people
    isSaved?: boolean;
    isGuest?: boolean; // NEW: Global auth check
    onSaveToggle?: (id: string) => Promise<void>;
    layout?: boolean;
    isPastDateView?: boolean; // NEW: true when user selected a past date in calendar
    userRole?: string; // NEW: 'admin' | 'curator' | 'student' | undefined
    collegeName?: string; // NEW: college that hosts the event
    priority?: boolean; // NEW: For LCP image optimization
    from?: string; // Source context (e.g. 'curator' or 'admin')
    createdAt?: string;
  }

  const subscribeToNothing = () => () => {};

  export function EventCard({
    id,
    slug, // NEW
    title,
    category,
    date,
    endDateString,
    startTime,
    endTime,
    city,
    imageUrl,
    organizerName,
    organizerUsername,
    creatorId,
    hideOrganizer = false,
    hidePastBadge = false,
    isFree,
    isFeatured = false,
    matchLabel,
    audience,
    interestedCount, 
    isSaved = false,
    isGuest = false, // NEW
    onSaveToggle,
    layout,
    isPastDateView = false,
    userRole,
    collegeName,
    priority = false,
    from,
    createdAt,
  }: EventCardProps) {
    const [savedState, setSavedState] = useState(isSaved);
    const [isRegisteredState, setIsRegisteredState] = useState(false);
    const [dynamicInterestCount, setDynamicInterestCount] = useState<number>(interestedCount ?? 0);
    const [isSaving, setIsSaving] = useState(false);
    const [showAuthModal, setShowAuthModal] = useState(false); // NEW: Auth Modal State
    const [copied, setCopied] = useState(false);
    const [isVisible, setIsVisible] = useState(true);
    const [ownerNotice, setOwnerNotice] = useState(false);
    const [isNewState, setIsNewState] = useState(false);

    useEffect(() => {
      setIsNewState(isEventNew(id, createdAt));
      const handleSeen = (e: any) => {
        if (e.detail?.eventId === id) {
          setIsNewState(false);
        }
      };
      window.addEventListener('eventime:event-seen', handleSeen);
      return () => window.removeEventListener('eventime:event-seen', handleSeen);
    }, [id, createdAt]);

    const eventHref = from ? `/events/${slug}?from=${from}` : `/events/${slug}`;

    // Sync interest count with props
    useEffect(() => {
      setDynamicInterestCount(interestedCount ?? 0);
    }, [interestedCount]);

    // The prop comes from a page cache that interest taps never refresh, so the live count wins once it arrives.
    const interestSummary = useInterestSummary(id);
    useEffect(() => {
      if (interestSummary) setDynamicInterestCount(interestSummary.count);
    }, [interestSummary]);

    // Reactive subscription to global Client Event Bus (0ms sync across all cards & screens)
    useEffect(() => {
      const unsubscribe = eventSync.subscribe((payload) => {
        if (payload.eventId === id || payload.eventId === slug) {
          if (payload.type === 'interest') {
            if (typeof payload.interestedCountDelta === 'number') {
              setDynamicInterestCount((prev) => Math.max(0, prev + payload.interestedCountDelta!));
            } else if (typeof payload.newInterestedCount === 'number') {
              setDynamicInterestCount(payload.newInterestedCount);
            }
          }
          if (payload.type === 'save' && typeof payload.isSaved === 'boolean') {
            setSavedState(payload.isSaved);
          }
          if (payload.type === 'register' && typeof payload.isRegistered === 'boolean') {
            setIsRegisteredState(payload.isRegistered);
          }
          if (payload.type === 'delete') {
            setIsVisible(false);
          }
        }
      });
      return unsubscribe;
    }, [id, slug]);

    // Sync savedState with prop and localStorage
    useEffect(() => {
      setSavedState(isSaved);
      if (!isSaved && id) {
        try {
          const cached = localStorage.getItem("eventime_saved_ids");
          if (cached) {
            const ids: string[] = JSON.parse(cached);
            if (ids.includes(id)) {
              setSavedState(true);
            }
          }
        } catch {}
      }
    }, [isSaved, id]);

    // Sync registeredState with localStorage
    useEffect(() => {
      if (id) {
        try {
          const cachedReg = localStorage.getItem("eventime_registered_ids");
          if (cachedReg) {
            const regIds: string[] = JSON.parse(cachedReg);
            if (regIds.includes(id) || (slug && regIds.includes(slug))) {
              setIsRegisteredState(true);
            }
          }
        } catch {}
      }
    }, [id, slug]);

    const handleSave = async (e: React.MouseEvent) => {
      e.preventDefault(); // Prevent navigating to the event page
      
      // NEW: Authentication Check
      if (isGuest) {
        setShowAuthModal(true);
        return;
      }

      // Creator self-bookmark check (matches app)
      try {
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (user && creatorId && user.id === creatorId) {
          setOwnerNotice(true);
          setTimeout(() => setOwnerNotice(false), 2400);
          return;
        }
      } catch (e) {
        // Proceed if auth check errored
      }

      // Concluded check: cannot bookmark if event is concluded unless already saved (matches mobile app)
      if (isPast && !savedState) {
        return;
      }
      
      setIsSaving(true);
      const newState = !savedState;
      setSavedState(newState); // optimistic update
      eventSync.emit({ eventId: id, type: 'save', isSaved: newState });

      // Sync with localStorage
      try {
        const cached = localStorage.getItem("eventime_saved_ids");
        let idList: string[] = cached ? JSON.parse(cached) : [];
        if (newState) {
          if (!idList.includes(id)) idList.push(id);
        } else {
          idList = idList.filter((x) => x !== id);
        }
        localStorage.setItem("eventime_saved_ids", JSON.stringify(idList));
      } catch {}
      
      try {
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          // ALWAYS delete existing rows for this event/user first to prevent duplicates in DB
          if (newState) {
            await supabase.from("saved_events").upsert(
              { event_id: id, user_id: user.id },
              { onConflict: "event_id,user_id", ignoreDuplicates: true }
            );
          } else {
            await supabase.from("saved_events").delete().eq("event_id", id).eq("user_id", user.id);
          }
        }
      } catch (err) {
        console.error("Failed to save event:", err);
        toast.error("Couldn't save. Please try again.");
      }
      if (onSaveToggle) {
        await onSaveToggle(id);
      }
      toast.success(newState ? "Saved to your list!" : "Removed from saved.");
      setIsSaving(false);
    };

    const getFormattedDate = (dateString: string) => {
      const parsedDate = parseEventDateString(dateString);
      if (parsedDate && (dateString.includes("T") || dateString.includes(" · "))) {
        const monthDay = format(parsedDate, "MMM d");
        const parts = dateString.split(" · ");
        const time = parts.length > 1 ? ` • ${parts[1]}` : "";
        return `${monthDay}${time}`;
      }
      return dateString;
    };

    // --- THE FOMO STATUS LOGIC ---
    let statusLabel = null;
    let statusColor = "";
    let diffDays: number | null = null;
    let isPastTime = false;
    
    // Cards are served from cached pages built hours earlier, on a UTC server. A badge worked out
    // from the server's clock disagreed with the visitor's ("Live Today" vs "Past Event"), React
    // threw #418 and re-rendered the page in the browser. The badge waits for the visitor's clock.
    const hasVisitorClock = useSyncExternalStore(subscribeToNothing, () => true, () => false);
    const eventDate = parseEventDateString(date);
    if (eventDate && hasVisitorClock) {
      const today = new Date();
      // Counted to the last day, so a multi-day event stays live on its later days.
      diffDays = differenceInCalendarDays(parseEventDateString(endDateString || "") ?? eventDate, today);
      isPastTime = checkIsEventPast(date, endDateString, endTime, startTime);

      if (diffDays < 0 || isPastTime) {
        statusLabel = "Past Event";
        statusColor = "bg-slate-800 text-white border border-slate-700";
      } else if (differenceInCalendarDays(eventDate, today) <= 0) {
        statusLabel = "Live Today";
        statusColor = "bg-emerald-600 text-white shadow-md shadow-emerald-600/30";
      }  
    }
    const isPast = Boolean((diffDays !== null && diffDays < 0) || isPastTime);

    useEffect(() => {
      // Skip auto-hide if: user is viewing a specific past date, or user is admin/curator
      const isTrustedRole = userRole === 'admin' || userRole === 'curator';
      if (layout && !isPastDateView && !isTrustedRole) {
        const checkDate = parseEventDateString(endDateString || date);
        if (checkDate) {
          const today = new Date();
          const pastDate = differenceInCalendarDays(checkDate, today) < 0;
          
          // Same-day past events stay visible (with a "Past Event" badge),
          // keeping the UI counts perfectly synchronized with the server counts.
          if (pastDate) {
            setIsVisible(false);
          }
        }
      }
    }, [date, endDateString, layout, isPastDateView, userRole]);
    
    // --- NEW: TEMPLATE ENGINE LOGIC ---
    // Added a fallback to prevent crashes if the category is not found
    const config = getCategoryConfig(category) || { backgroundImage: '/card-backgrounds/default.webp', dateColor: '#6C47FF' };
    // Only use uploaded image if it's featured AND an actual image was uploaded (not a placeholder)
    const isCustomUpload = imageUrl && imageUrl.startsWith('http');
    const finalImageSrc = (isFeatured && isCustomUpload) ? imageUrl : config.backgroundImage;

    const dateLabel = formatEventDateRange(date, endDateString);

    const handleShare = async (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const shareData = {
        title: title,
        text: `${title} on ${date} in ${city}\nPosted on EvenTime 🎉`,
        url: `${window.location.origin}/events/${slug}`, // Updated to use slug
      };

      if (navigator.share) {
        try {
          await navigator.share(shareData);
        } catch (err) { console.error("Share failed", err); }
      } else {
        // Fallback
        await navigator.clipboard.writeText(shareData.url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    };

    const cardVariantClass = isFeatured
      ? "w-[280px] sm:w-[320px] shrink-0 snap-start" 
      : "w-full";

    return (
      <>
        <AnimatePresence>
          {isVisible && (
            <motion.div 
              layout={layout}
              initial={{ opacity: 1 }}
              exit={{ opacity: 0, scale: 1.05, filter: "blur(10px)" }}
              animate={{}}
              transition={{ duration: 0.3 }}
              onMouseEnter={() => { if (isNewState) markEventAsSeen(id); }}
              onClick={() => { if (isNewState) markEventAsSeen(id); }}
              className={`group relative flex flex-col bg-white p-3 rounded-[24px] border-[0.2px] border-transparent shadow-sm transition-shadow duration-200 ease-out motion-reduce:transition-none hover:shadow-md hover:ring-1 hover:ring-brand-primary/20 focus-within:ring-2 focus-within:ring-brand-primary/40 ${cardVariantClass}`}
            >

              
              {/* --- IMAGE LAYER --- */}
              <div 
                className="relative w-full aspect-video rounded-[16px] overflow-hidden bg-slate-100 shrink-0"
              >
                <Link href={eventHref} className="absolute inset-0 z-0">
                  <Image 
                    src={finalImageSrc}
                    alt={title} 
                    fill 
                    unoptimized={true}
                    priority={priority}
                    sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                    className="object-cover"
                  />
                  
                    {/* NEW: Dynamic Category Text for Fallback/Custom Categories */}
                    {finalImageSrc.includes('default.webp') && (
                      <div className="absolute inset-0 flex items-center justify-center p-4 z-10">
                        <span 
                          className="font-black text-center uppercase tracking-tight w-full px-2 -mt-8"
                          style={{ 
                            fontSize: 'clamp(10px, 5vw, 20px)', 
                            lineHeight: 1.2, 
                            fontFamily: "var(--font-heading)",
                            color: config.dateColor,
                            wordBreak: 'break-word'
                          }}
                        >
                          {category}
                        </span>
                      </div>
                    )}              
                    </Link>

                {isNewState && (
                  <span
                    className="absolute top-3 right-3 z-10 font-black uppercase tracking-wider px-1.5 py-0.5 rounded-md text-white bg-brand-primary shadow-sm flex items-center gap-1 animate-in fade-in zoom-in-95 duration-200"
                    style={{ fontSize: 'clamp(8px, 1.8vw, 10px)', fontFamily: "var(--font-heading)" }}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0 animate-pulse" />
                    NEW
                  </span>
                )}

                {/* Badges Overlay (FOMO & Status) — below the top row */}
                <div className="absolute bottom-3 left-3 flex flex-col gap-1.5 items-start z-10">
                  {isRegisteredState && (
                    <span className="bg-emerald-600/95 text-white text-[10px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider shadow-sm flex items-center gap-1 backdrop-blur-md">
                      <Check className="w-2.5 h-2.5" weight="bold" /> Registered
                    </span>
                  )}

                  {statusLabel && !(hidePastBadge && statusLabel === "Past Event") && (
                    <span className={`${statusColor} text-[10px] font-bold px-2 py-1 rounded-md uppercase tracking-widest flex items-center gap-2 backdrop-blur-md`}>
                      {statusLabel === "Live Today" && <span className="w-1.5 h-1.5 rounded-full bg-white/90" />}
                      {statusLabel}
                    </span>
                  )}

                  {matchLabel && (
                    <span className="bg-amber-500 text-white text-[10px] font-bold px-2 py-1 rounded-md uppercase tracking-widest shadow-md flex items-center gap-1 backdrop-blur-md">
                      ⭐ {matchLabel}
                    </span>
                  )}

                   {isFeatured && !matchLabel && (
                    <span className="bg-linear-to-r from-amber-400 to-amber-600 text-white text-[10px] font-bold px-2 py-1 rounded-md uppercase tracking-widest shadow-md shadow-amber-500/30 flex items-center gap-1 backdrop-blur-md">
                      Featured
                    </span>
                  )}
                </div>
              </div>

              {/* Typography strip — mt-3 gap, left-aligned, right padding to prevent button overlap */}
              <div className="mt-3 flex min-w-0 flex-col gap-0.5 flex-1 text-left relative">
                <Link href={eventHref} className="block transition-opacity hover:opacity-80">
                  <h3 
                    className="font-bold text-[18px] leading-snug truncate text-left text-slate-900"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    {title}
                  </h3>
                </Link>

                <div 
                  className="min-h-6 font-medium text-[13px] text-slate-500 truncate text-left flex items-center gap-1.5"
                  style={{ fontFamily: "var(--font-sans)" }}
                >
                  {!hideOrganizer && <>Curated by {organizerUsername ? (
                    <Link
                      href={`/${organizerUsername}`}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-block min-w-0 truncate leading-6 hover:text-brand-primary hover:underline transition-colors"
                    >
                      {organizerName}
                    </Link>
                  ) : (
                    organizerName
                  )}</>}
                  {!isFree && (
                    <>
                      <span className="text-slate-300">|</span>
                      <div className="relative flex items-center justify-center w-5 h-5">
                        <div className="absolute inset-0 bg-emerald-500 rounded-full" />
                        <div className="relative flex items-center justify-center w-4 h-4 bg-emerald-500 rounded-full">
                          <IndianRupee className="w-2.5 h-2.5 text-white" />
                        </div>
                      </div>
                    </>
                  )}
                </div>

                <div className="min-h-6 flex items-center gap-1.5 text-[12px] text-slate-500 font-medium text-left">
                  {dateLabel && (
                    <>
                      <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                      <span className="shrink-0 font-semibold text-slate-700">{dateLabel}</span>
                    </>
                  )}
                  {dynamicInterestCount > 0 && (
                    <>
                      {dateLabel && <span className="mx-0.5 text-slate-300 shrink-0" aria-hidden="true">|</span>}
                      <CardInterestFaces faces={interestSummary?.faces ?? []} />
                      <span className="flex items-center gap-1 whitespace-nowrap">
                        <span className="font-bold tabular-nums text-slate-700">{dynamicInterestCount}</span>
                        <span>interested</span>
                      </span>
                    </>
                  )}
                </div>

                {/* The place sits beside the actions so this row is never empty. 28px high centres it on the
                    44px save and share buttons, and the right padding keeps it clear of them. */}
                <div className="mt-auto flex h-7 min-w-0 items-center gap-1.5 pr-20 text-[12px] text-slate-500 font-medium">
                  {city && <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />}
                  {collegeName ? (
                    <span className="truncate">{collegeName}, {city}</span>
                  ) : city ? (
                    <Link
                      href={`/cities/${city.toLowerCase().replace(/\s+/g, '-')}`}
                      onClick={(e) => e.stopPropagation()}
                      className="block truncate leading-6 hover:text-brand-primary hover:underline transition-colors"
                    >
                      {city}
                    </Link>
                  ) : null}
                </div>
              </div>

              {/* Save + Share — bottom-right of the main white card container */}
              <div className="absolute bottom-1 right-1 flex items-center z-20">
                {ownerNotice && (
                  <div className="bg-[#0F172A] text-[#F8FAFC] text-[10px] font-bold px-2 py-1 rounded-md shadow-md whitespace-nowrap pointer-events-none animate-in fade-in duration-150">
                    Your Event
                  </div>
                )}
                <button 
                  onClick={(e) => { e.preventDefault(); handleSave(e); }}
                  disabled={isSaving || (isPast && !savedState)}
                  title={
                    isPast && !savedState
                      ? "Event Concluded"
                      : ownerNotice
                      ? "Your Event"
                      : savedState
                      ? "Remove from Saved"
                      : "Save Event"
                  }
                  aria-label={savedState ? "Remove from saved" : "Save event"}
                  className={`w-11 h-11 rounded-full active:scale-95 transition-colors flex items-center justify-center shrink-0 ${
                    isPast && !savedState
                      ? "cursor-not-allowed opacity-50"
                      : "disabled:opacity-70 hover:bg-slate-100"
                  }`}
                >
                  <Bookmark
                    className="w-4 h-4 text-slate-400 transition-colors hover:text-slate-900"
                    style={{ fill: savedState ? 'currentColor' : 'none' }}
                  />
                </button>
                <button 
                  onClick={(e) => { e.preventDefault(); handleShare(e); }}
                  aria-label="Share event"
                  className="w-11 h-11 rounded-full active:scale-95 transition-colors flex items-center justify-center hover:bg-slate-100 shrink-0"
                >
                  {copied
                    ? <Check className="w-4 h-4 text-emerald-500" />
                    : <Share2 className="w-4 h-4 text-slate-400 transition-colors hover:text-slate-900" />
                  }
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

          {/* Portalled: a card inside a transformed parent, like the hero row, would trap a fixed overlay. */}
          {showAuthModal && createPortal(
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
              <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => setShowAuthModal(false)} />
              <div className="relative w-full max-w-sm bg-white rounded-[32px] overflow-hidden shadow-[0_24px_64px_rgba(0,0,0,0.12),0_0_0_1px_rgba(0,0,0,0.06)] flex flex-col p-8 text-center z-10">
                <button onClick={() => setShowAuthModal(false)} className="absolute top-4 right-4 p-2 bg-slate-50 text-slate-500 hover:bg-[#E8E5FF] hover:text-brand-primary rounded-full transition-colors">
                  <X className="w-5 h-5" />
                </button>
                <div className="w-14 h-14 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4 mt-2">
                  <Bookmark className="w-6 h-6 text-slate-700" />
                </div>
                <h3 className="font-heading font-bold text-xl text-slate-900 leading-tight">Save Events</h3>
                <p className="text-[15px] text-slate-500 mt-2 mb-6 font-medium">Please sign in to save this event to your profile.</p>
                <div className="flex gap-3">
                  <button onClick={() => setShowAuthModal(false)} className="flex-1 bg-slate-50 text-slate-900 font-bold py-3.5 rounded-full hover:bg-[#E8E5FF] transition-colors">
                    Cancel
                  </button>
                  <Link href="/login" onClick={() => setShowAuthModal(false)} className="flex-1 bg-brand-primary text-white font-bold py-3.5 rounded-full hover:brightness-110 transition-colors flex items-center justify-center">
                    Sign In
                  </Link>
                </div>
              </div>
            </div>,
            document.body
          )}
      </>
    );
  }