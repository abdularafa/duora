import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import type {
  InterestItem,
  NotificationItem,
  Preferences,
  Profile,
  ProfilePhoto,
  StudentVerification,
  Subscription,
  SubscriptionPlan,
  UserSettings,
} from "../types/duora";

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  studentVerification: StudentVerification | null;
  photos: ProfilePhoto[];
  preferences: Preferences | null;
  settings: UserSettings | null;
  userInterests: InterestItem[];
  allInterests: InterestItem[];
  plans: SubscriptionPlan[];
  activeSubscription: Subscription | null;
  isPremium: boolean;
  isAdmin: boolean;
  unreadNotifications: number;
  notifications: NotificationItem[];
  loading: boolean;
  profileLoaded: boolean;
  refreshAll: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [studentVerification, setStudentVerification] = useState<StudentVerification | null>(null);
  const [photos, setPhotos] = useState<ProfilePhoto[]>([]);
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [userInterests, setUserInterests] = useState<InterestItem[]>([]);
  const [allInterests, setAllInterests] = useState<InterestItem[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [activeSubscription, setActiveSubscription] = useState<Subscription | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [profileLoaded, setProfileLoaded] = useState(false);

  const loadReferenceData = useCallback(async () => {
    const [{ data: interestRows }, { data: planRows }] = await Promise.all([
      supabase.from("interests").select("*").order("category").order("name"),
      supabase.from("subscription_plans").select("*").eq("is_active", true).order("sort_order"),
    ]);
    if (interestRows) setAllInterests(interestRows as InterestItem[]);
    if (planRows) setPlans(planRows as SubscriptionPlan[]);
  }, []);

  const refreshNotifications = useCallback(async () => {
    const { data: sessData } = await supabase.auth.getSession();
    const uid = sessData.session?.user?.id;
    if (!uid) return;
    const { data } = await supabase
      .from("notifications")
      .select("*")
      .eq("user_id", uid)
      .order("created_at", { ascending: false })
      .limit(50);
    if (data) setNotifications(data as NotificationItem[]);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const { data: sessData } = await supabase.auth.getSession();
      const currentSession = sessData.session;
      setSession(currentSession);
      if (!currentSession?.user) {
        setProfile(null);
        setStudentVerification(null);
        setPhotos([]);
        setPreferences(null);
        setSettings(null);
        setUserInterests([]);
        setActiveSubscription(null);
        setIsAdmin(false);
        setNotifications([]);
        return;
      }

      const uid = currentSession.user.id;
      const [
        profRes,
        photoRes,
        prefRes,
        settRes,
        uiRes,
        subRes,
        roleRes,
        svRes,
        notifRes,
      ] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", uid).maybeSingle(),
        supabase.from("profile_photos").select("*").eq("user_id", uid).order("position"),
        supabase.from("preferences").select("*").eq("user_id", uid).maybeSingle(),
        supabase.from("user_settings").select("*").eq("user_id", uid).maybeSingle(),
        supabase
          .from("user_interests")
          .select("is_favorite, caption, interests(id, name, category, icon)")
          .eq("user_id", uid),
        supabase
          .from("subscriptions")
          .select("*")
          .eq("user_id", uid)
          .eq("status", "active")
          .neq("plan", "spotlight")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase.from("user_roles").select("role").eq("user_id", uid).maybeSingle(),
        supabase.from("student_verifications").select("*").eq("user_id", uid).maybeSingle(),
        supabase
          .from("notifications")
          .select("*")
          .eq("user_id", uid)
          .order("created_at", { ascending: false })
          .limit(50),
      ]);

      setProfile((profRes.data as Profile) ?? null);
      setStudentVerification((svRes.data as StudentVerification) ?? null);
      setPhotos((photoRes.data as ProfilePhoto[]) ?? []);
      setPreferences((prefRes.data as Preferences) ?? null);
      setSettings((settRes.data as UserSettings) ?? null);

      if (uiRes.data) {
        const mapped = (uiRes.data as Array<Record<string, unknown>>).reduce<InterestItem[]>(
          (acc, row) => {
            const inner = row.interests as InterestItem | null;
            if (!inner) return acc;
            acc.push({
              ...inner,
              is_favorite: Boolean(row.is_favorite),
              caption: String(row.caption ?? ""),
            });
            return acc;
          },
          []
        );
        setUserInterests(mapped);
      }

      const sub = (subRes.data as Subscription) ?? null;
      if (sub && sub.expires_at && new Date(sub.expires_at).getTime() <= Date.now()) {
        setActiveSubscription(null);
      } else {
        setActiveSubscription(sub);
      }

      const appRole = (currentSession.user.app_metadata as Record<string, unknown> | undefined)?.role;
      setIsAdmin(
        roleRes.data?.role === "admin" ||
          roleRes.data?.role === "moderator" ||
          appRole === "admin" ||
          appRole === "moderator"
      );

      setNotifications((notifRes.data as NotificationItem[]) ?? []);
    } catch (err) {
      console.error("duora auth hydration error:", err);
    } finally {
      setProfileLoaded(true);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReferenceData();
    void refreshAll();
    const fallbackTimer = window.setTimeout(() => {
      setProfileLoaded(true);
      setLoading(false);
    }, 8000);

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setProfileLoaded(false);
      void refreshAll();
    });

    return () => {
      window.clearTimeout(fallbackTimer);
      authListener.subscription.unsubscribe();
    };
  }, [loadReferenceData, refreshAll]);

  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid) return;
    const channel = supabase
      .channel(`notifications:${uid}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${uid}` },
        () => {
          void refreshNotifications();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [session?.user?.id, refreshNotifications]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    await refreshAll();
  }, [refreshAll]);

  // All DUORA features are 100% free for every signed-in member
  const isPremium = Boolean(session?.user);

  const unreadNotifications = notifications.filter((n) => !n.read_at).length;

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        studentVerification,
        photos,
        preferences,
        settings,
        userInterests,
        allInterests,
        plans,
        activeSubscription,
        isPremium,
        isAdmin,
        unreadNotifications,
        notifications,
        loading,
        profileLoaded,
        refreshAll,
        refreshNotifications,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
