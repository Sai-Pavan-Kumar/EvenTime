"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { revalidatePath, updateTag } from "next/cache";
import { eventInterestTag } from "@/lib/events/interestedAvatars";
import { curatorTag } from "@/app/[username]/curatorData";
import { CITIES } from "@/lib/constants/cities";

export async function updateProfileSettings(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Please login to update settings." };
  }

  // Fetch profile to check if user is admin and current score
  const { data: profile } = await supabase.from('profiles').select('user_type, role, username').eq('id', user.id).single();
  // Only role: users can edit their own user_type, and database triggers protect role alone.
  const isAdmin = profile?.role === 'admin';

  const fullName = formData.get("fullName") as string;
  const username = (formData.get("username") as string).toLowerCase().trim();
  const college = formData.get("college") as string;
  const collegeId = formData.get("collegeId") as string | null;
  const graduationYear = formData.get("graduationYear") as string;
  const branch = formData.get("branch") as string;
  const user_type = formData.get("user_type") as string;

  const ALLOWED_USER_TYPES = ["student", "founder", "investor", "recent graduate", "professional", "prefer not to say"];
  if (isAdmin) ALLOWED_USER_TYPES.push("admin"); // Allow admin to bypass user_type validation

  if (!user_type || !ALLOWED_USER_TYPES.includes(user_type.toLowerCase())) {
    return { error: "Please select what you are." };
  }

  // Validate username
  const USERNAME_REGEX = /^[a-z0-9_.-]{3,30}$/;
  if (!fullName || fullName.length > 100) return { error: "Full name must be 1–100 characters." };
  if (!USERNAME_REGEX.test(username)) return { error: "Username: 3–30 chars, letters/numbers/._- only." };
  if (college && college.length > 200) return { error: "College name too long." };

  // Parse preferred_cities (array, max 3)
  const citiesString = formData.get("preferred_cities") as string;
  let preferred_cities: string[] = [];
  if (citiesString) {
    try {
      const parsed = JSON.parse(citiesString);
      if (!Array.isArray(parsed)) throw new Error();
      preferred_cities = parsed.filter((c): c is string => typeof c === "string" && CITIES.some((city) => city === c));
      
      if (!isAdmin) {
        preferred_cities = preferred_cities.slice(0, 3);
      }
    } catch {
      return { error: "Invalid cities format." };
    }
  }

  // Parse goals (categories, max 6)
  const goalsString = formData.get("goals") as string;
  let goals: string[] = [];
  if (goalsString) {
    try {
      const parsed = JSON.parse(goalsString);
      if (!Array.isArray(parsed)) throw new Error();
      goals = parsed.filter((g): g is string => typeof g === "string").map(g => g.slice(0, 50));
      
      if (!isAdmin) {
        goals = goals.slice(0, 6);
      }
    } catch {
      return { error: "Invalid goals format." };
    }
  }

  // Check username uniqueness
  const { data: existingUser } = await supabase
    .from("profiles")
    .select("id")
    .eq("username", username)
    .neq("id", user.id)
    .single();

  if (existingUser) {
    return { error: "This username is already taken. Please choose another." };
  }

  const isStudent = user_type.toLowerCase() === "student";

  const { error } = await supabase
    .from("profiles")
    .update({
      username,
      full_name: fullName,
      user_type: user_type.toLowerCase(),
      preferred_cities,
      college: isStudent ? college : null,
      college_id: isStudent ? (collegeId || null) : null,
      graduation_year: isStudent ? graduationYear : null,
      branch: isStudent ? branch : null,
      goals,
      is_onboarded: true,
    })
    .eq("id", user.id);

  if (error) {
    console.error("Settings Update Error: ", error);
    return { error: "Failed to update profile. Please try again." };
  }

  revalidatePath("/profile");
  revalidatePath("/profile/settings");
  revalidatePath("/leaderboard");
  // The public profile is cached: clear the old name (now gone), the new one (may hold a cached
  // 404) and the id link, so the change shows at once.
  [profile?.username, username, user.id].forEach((key) => key && updateTag(curatorTag(key)));

  return { success: true };
}

export async function deleteAccountAction() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Please login to perform this action." };
  }

  try {
    const adminClient = createAdminClient();

    const { data: deletedProfile } = await adminClient
      .from("profiles")
      .select("username")
      .eq("id", user.id)
      .maybeSingle();

    // Read before deleting: the interest caches have no timer, so a deleted user's face would stay
    // on these events until someone else tapped. Each one is cleared after the rows are gone.
    const { data: interestRows } = await adminClient
      .from("interested_events")
      .select("event_id")
      .eq("user_id", user.id);

    // Clean up user specific references to prevent any foreign key issues
    await adminClient.from("saved_events").delete().eq("user_id", user.id);
    await adminClient.from("interested_events").delete().eq("user_id", user.id);
    (interestRows || []).forEach((row) => updateTag(eventInterestTag(row.event_id)));
    await adminClient.from("registered_events").delete().eq("user_id", user.id);
    await adminClient.from("platform_feedback").delete().eq("user_id", user.id);
    await adminClient.from("events").update({ creator_id: null }).eq("creator_id", user.id);
    await adminClient.from("profiles").delete().eq("id", user.id);

    // Permanently remove from auth.users
    const { error } = await adminClient.auth.admin.deleteUser(user.id);
    if (error) {
      console.error("Admin deleteUser error:", error);
      return { error: "Failed to delete account." };
    }

    revalidatePath("/", "layout");
    // The public profile is cached by name and by id; a deleted person must vanish at once.
    [deletedProfile?.username, user.id].forEach((key) => key && updateTag(curatorTag(key)));
    return { success: true };
  } catch (err: any) {
    console.error("deleteAccountAction unexpected error:", err);
    return { error: "Failed to delete account." };
  }
}
