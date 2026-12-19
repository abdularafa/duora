import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Ban,
  Bell,
  ChevronDown,
  ChevronUp,
  Flag,
  Globe,
  Megaphone,
  Pin,
  PinOff,
  Reply,
  Send,
  ShieldCheck,
  Smile,
  Trash2,
  VolumeX,
  X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../contexts/AuthContext";
import {
  GLOBAL_CHAT_MAX_CHARS,
  GLOBAL_REPORT_REASONS,
  GLOBAL_SUGGESTED_EMOJIS,
  formatDurationRemaining,
  formatGlobalChatError,
  formatRelativeTimestamp,
  mergeAndFilterActiveMessages,
} from "../lib/globalChatHelpers";
import { EmptyState, LoadingState, PrimaryActionButton, SecondaryButton } from "../components/DuoraUI";
import { GlobalChatAdminPanel } from "../components/GlobalChatAdminPanel";
import type {
  GlobalBanStatus,
  GlobalMessageItem,
  GlobalMuteStatus,
  GlobalNotificationPreferences,
  GlobalPinnedItem,
  ScreenId,
} from "../types/duora";

export const GlobalChatScreen: React.FC<{ navigate: (s: ScreenId) => void }> = ({ navigate }) => {
  const { user, isAdmin } = useAuth();
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [allowed, setAllowed] = useState(true);
  const [accessReason, setAccessReason] = useState<string | null>(null);
  const [banStatus, setBanStatus] = useState<GlobalBanStatus | null>(null);
  const [muteStatus, setMuteStatus] = useState<GlobalMuteStatus | null>(null);

  const [pinned, setPinned] = useState<GlobalPinnedItem[]>([]);
  const [pinnedExpanded, setPinnedExpanded] = useState(true);
  const [messages, setMessages] = useState<GlobalMessageItem[]>([]);
  const [signedImages, setSignedImages] = useState<Record<string, string>>({});
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const [composerText, setComposerText] = useState("");
  const [replyTarget, setReplyTarget] = useState<GlobalMessageItem | null>(null);
  const [composerEmojiOpen, setComposerEmojiOpen] = useState(false);
  const [activeReactMsgId, setActiveReactMsgId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Modals & sheets
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifPrefs, setNotifPrefs] = useState<GlobalNotificationPreferences>({
    replies_enabled: true,
    mentions_enabled: true,
    pinned_announcements_enabled: true,
    admin_announcements_enabled: true,
  });
  const [adminDrawerOpen, setAdminDrawerOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<GlobalMessageItem | null>(null);
  const [reportTarget, setReportTarget] = useState<GlobalMessageItem | null>(null);
  const [reportReason, setReportReason] = useState<string>(GLOBAL_REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState("");

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const initialScrollDoneRef = useRef(false);

  const signAnnouncementImages = useCallback(async (paths: string[]) => {
    const missing = paths.filter((p) => p && !signedImages[p]);
    if (missing.length === 0) return;
    const entries: Record<string, string> = {};
    await Promise.all(
      missing.map(async (path) => {
        const { data } = await supabase.storage
          .from("global-announcements")
          .createSignedUrl(path, 3600);
        if (data?.signedUrl) entries[path] = data.signedUrl;
      }),
    );
    if (Object.keys(entries).length > 0) {
      setSignedImages((prev) => ({ ...prev, ...entries }));
    }
  }, [signedImages]);

  const loadFeed = useCallback(async (scrollToBottom = false) => {
    if (!user) return;
    const { data, error: rpcErr } = await supabase.rpc("get_global_chat_feed", {
      p_before: null,
      p_limit: 40,
    });
    setLoading(false);
    if (rpcErr || !data) {
      setError(formatGlobalChatError(rpcErr?.message, "Could not load Global Chat."));
      return;
    }

    const res = data as {
      allowed: boolean;
      reason?: string;
      ban?: GlobalBanStatus | null;
      mute?: GlobalMuteStatus | null;
      pinned?: GlobalPinnedItem[];
      messages?: GlobalMessageItem[];
    };

    setAllowed(res.allowed);
    setAccessReason(res.reason ?? null);
    setBanStatus(res.ban ?? null);
    setMuteStatus(res.mute ?? null);

    if (!res.allowed) return;

    const nextPinned = res.pinned ?? [];
    const nextMsgs = res.messages ?? [];
    setPinned(nextPinned);
    setMessages((prev) => mergeAndFilterActiveMessages(scrollToBottom ? [] : prev, nextMsgs));
    setHasMore(nextMsgs.length >= 40);

    const imgPaths = [
      ...nextPinned.map((p) => p.image_path),
      ...nextMsgs.map((m) => m.image_path),
    ].filter((p): p is string => Boolean(p));
    void signAnnouncementImages(imgPaths);

    if (scrollToBottom || !initialScrollDoneRef.current) {
      initialScrollDoneRef.current = true;
      window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 60);
    }
  }, [signAnnouncementImages, user]);

  const loadNotificationPrefs = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase
      .from("global_notification_preferences")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();
    if (data) {
      setNotifPrefs({
        replies_enabled: Boolean(data.replies_enabled),
        mentions_enabled: Boolean(data.mentions_enabled),
        pinned_announcements_enabled: Boolean(data.pinned_announcements_enabled),
        admin_announcements_enabled: Boolean(data.admin_announcements_enabled),
      });
    }
  }, [user]);

  useEffect(() => {
    void loadFeed(true);
    void loadNotificationPrefs();
  }, [loadFeed, loadNotificationPrefs]);

  // Client-side exact 24-hour expiry enforcement + relative timestamp ticker (every 15s)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      setMessages((prev) => prev.filter((m) => new Date(m.expires_at).getTime() > now));
      setMuteStatus((curr) =>
        curr && new Date(curr.expires_at).getTime() <= now ? null : curr,
      );
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  // Re-sync when device reconnects or tab returns to foreground
  useEffect(() => {
    const sync = () => void loadFeed(false);
    const onVisible = () => {
      if (document.visibilityState === "visible") sync();
    };
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loadFeed]);

  // Realtime subscriptions for messages, reactions, pinned announcements, and mute changes
  useEffect(() => {
    if (!user || !allowed) return;
    const channel = supabase
      .channel("duora:global-chat-room")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "global_messages" },
        (payload) => {
          if (payload.eventType === "UPDATE") {
            const row = payload.new as { id?: string; is_deleted?: boolean };
            if (row?.is_deleted && row.id) {
              setMessages((prev) => prev.filter((m) => m.id !== row.id));
              return;
            }
          }
          if (payload.eventType === "DELETE") {
            const oldRow = payload.old as { id?: string };
            if (oldRow?.id) {
              setMessages((prev) => prev.filter((m) => m.id !== oldRow.id));
              return;
            }
          }
          void loadFeed(false);
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "global_reactions" },
        () => void loadFeed(false),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "global_pinned_items" },
        () => void loadFeed(false),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "global_user_mutes",
          filter: `user_id=eq.${user.id}`,
        },
        () => void loadFeed(false),
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [allowed, loadFeed, user]);

  const loadOlderMessages = async () => {
    if (loadingOlder || messages.length === 0) return;
    setLoadingOlder(true);
    const oldest = messages[0].created_at;
    const { data } = await supabase.rpc("get_global_chat_feed", {
      p_before: oldest,
      p_limit: 40,
    });
    setLoadingOlder(false);
    const older = ((data as { messages?: GlobalMessageItem[] } | null)?.messages) ?? [];
    setHasMore(older.length >= 40);
    if (older.length > 0) {
      setMessages((prev) => mergeAndFilterActiveMessages(older, prev));
    }
  };

  const isMuted = Boolean(
    muteStatus && new Date(muteStatus.expires_at).getTime() > nowMs,
  );
  const remainingChars = GLOBAL_CHAT_MAX_CHARS - composerText.length;

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = composerText.trim();
    if (!trimmed || sending || isMuted || remainingChars < 0) return;
    setSending(true);
    setError(null);

    const { error: sendErr } = await supabase.rpc("send_global_message", {
      p_message_text: trimmed,
      p_parent_message_id: replyTarget?.id ?? null,
    });

    setSending(false);
    if (sendErr) {
      setError(formatGlobalChatError(sendErr.message, "Could not send message. Please try again."));
      return;
    }

    setComposerText("");
    setReplyTarget(null);
    setComposerEmojiOpen(false);
    await loadFeed(true);
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    if (isMuted) return;
    setActiveReactMsgId(null);

    // Safe optimistic update
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId) return m;
        const existing = m.reactions.find((r) => r.emoji === emoji);
        let nextReactions = m.reactions;
        if (existing) {
          if (existing.reacted_by_me) {
            nextReactions =
              existing.count <= 1
                ? m.reactions.filter((r) => r.emoji !== emoji)
                : m.reactions.map((r) =>
                    r.emoji === emoji ? { ...r, count: r.count - 1, reacted_by_me: false } : r,
                  );
          } else {
            nextReactions = m.reactions.map((r) =>
              r.emoji === emoji ? { ...r, count: r.count + 1, reacted_by_me: true } : r,
            );
          }
        } else {
          nextReactions = [...m.reactions, { emoji, count: 1, reacted_by_me: true }];
        }
        return { ...m, reactions: nextReactions };
      }),
    );

    const { error: reactErr } = await supabase.rpc("toggle_global_reaction", {
      p_message_id: messageId,
      p_emoji: emoji,
    });
    if (reactErr) {
      setError(formatGlobalChatError(reactErr.message, "Could not update reaction right now."));
      await loadFeed(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    const { data, error: delErr } = await supabase.rpc("delete_own_global_message", {
      p_message_id: target.id,
    });
    if (delErr) {
      setError(formatGlobalChatError(delErr.message, "Could not delete message right now."));
      return;
    }
    const imgPath = (data as { image_path?: string | null } | null)?.image_path;
    if (imgPath) {
      await supabase.storage.from("global-announcements").remove([imgPath]);
    }
    setMessages((prev) => prev.filter((m) => m.id !== target.id));
    setPinned((prev) => prev.filter((p) => p.message_id !== target.id));
  };

  const handleSubmitReport = async () => {
    if (!reportTarget) return;
    const { error: repErr } = await supabase.rpc("report_global_message", {
      p_message_id: reportTarget.id,
      p_reason: reportReason,
      p_details: reportDetails.trim(),
    });
    setReportTarget(null);
    setReportDetails("");
    if (repErr) setError(formatGlobalChatError(repErr.message, "Could not submit report right now."));
    else {
      setError(null);
    }
  };

  const handleSaveNotifPref = async (key: keyof GlobalNotificationPreferences, value: boolean) => {
    if (!user) return;
    const next = { ...notifPrefs, [key]: value };
    setNotifPrefs(next);
    await supabase.from("global_notification_preferences").upsert({
      user_id: user.id,
      ...next,
      updated_at: new Date().toISOString(),
    });
  };

  const visibleMessages = useMemo(
    () => messages.filter((m) => new Date(m.expires_at).getTime() > nowMs),
    [messages, nowMs],
  );

  if (loading) {
    return (
      <div className="min-h-full bg-[#EEF3E8] flex items-center justify-center">
        <LoadingState label="Opening Global Chat..." />
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="min-h-full bg-[#EEF3E8] text-[#123B3D] flex flex-col">
        <header className="px-4 py-3.5 bg-[#EEF3E8] border-b border-[#D2DDD1]">
          <h1 className="font-display font-extrabold text-xl text-[#0E4F52]">Global Chat</h1>
          <p className="text-xs text-[#637A78]">A shared space for the duora community.</p>
        </header>
        <div className="flex-1 flex items-center justify-center p-6">
          <EmptyState
            icon={<Ban className="w-7 h-7 text-[#E07B0F]" />}
            title={banStatus?.banned ? "Global Chat access restricted" : "Approval required"}
            description={
              banStatus?.banned
                ? `${banStatus.reason || "Your account is restricted from Global Chat."} ${
                    banStatus.expires_at ? `(${formatDurationRemaining(banStatus.expires_at)})` : "(Permanent)"
                  }`
                : accessReason || "Only approved duora accounts can participate in Global Chat."
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="h-full bg-[#EEF3E8] text-[#123B3D] flex flex-col relative">
      {/* Minimalist Header (no search button, no online count) */}
      <header className="shrink-0 bg-[#EEF3E8]/95 backdrop-blur-xs border-b border-[#D2DDD1] px-4 py-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#E07B0F] shrink-0" />
            <h1 className="font-display font-extrabold text-lg text-[#0E4F52] truncate">
              Global Chat
            </h1>
          </div>
          <p className="text-[11px] text-[#637A78] truncate">
            A shared space for the duora community.
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setAdminDrawerOpen((v) => !v)}
              className="rounded-full bg-[#E07B0F] text-white px-3 py-1.5 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-[#C96C0B]"
            >
              <Megaphone className="w-3.5 h-3.5" />
              <span>Announce</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setNotifOpen((v) => !v)}
            aria-label="Global Chat notification preferences"
            className="p-2 rounded-full bg-white border border-[#D2DDD1] hover:bg-[#E3EBDC] text-[#0E4F52] cursor-pointer"
          >
            <Bell className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Notification Preferences Popover */}
      {notifOpen && (
        <div className="shrink-0 bg-white border-b border-[#D2DDD1] px-4 py-3 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <strong className="text-[#0E4F52]">Global Chat Notifications</strong>
            <button
              type="button"
              onClick={() => setNotifOpen(false)}
              className="text-[11px] font-bold text-[#637A78] hover:text-[#123B3D] cursor-pointer"
            >
              Done
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {(
              [
                ["replies_enabled", "Replies to my messages"],
                ["mentions_enabled", "Mentions (@name)"],
                ["pinned_announcements_enabled", "New pinned announcements"],
                ["admin_announcements_enabled", "Admin announcements"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center justify-between rounded-xl bg-[#EEF3E8]/60 px-3 py-1.5 cursor-pointer">
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={notifPrefs[key]}
                  onChange={(e) => void handleSaveNotifPref(key, e.target.checked)}
                  className="accent-[#0E4F52]"
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Admin Announcement & Moderation Drawer */}
      {isAdmin && adminDrawerOpen && (
        <div className="shrink-0 max-h-[60%] overflow-y-auto bg-[#EEF3E8] border-b border-[#0E4F52]/25 p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#0E4F52]">Super Admin Global Chat Console</span>
            <button
              type="button"
              onClick={() => setAdminDrawerOpen(false)}
              className="p-1 rounded-full hover:bg-white cursor-pointer"
              aria-label="Close admin panel"
            >
              <X className="w-4 h-4 text-[#0E4F52]" />
            </button>
          </div>
          <GlobalChatAdminPanel
            onStatus={() => void loadFeed(false)}
            onError={(m) => setError(m)}
            onPublished={() => void loadFeed(false)}
          />
        </div>
      )}

      {/* Fixed Pinned Announcements Section (Top — never auto-expires) */}
      {pinned.length > 0 && (
        <section className="shrink-0 bg-[#0E4F52] text-white border-b border-white/10">
          <button
            type="button"
            onClick={() => setPinnedExpanded((v) => !v)}
            className="w-full px-4 py-2 flex items-center justify-between text-xs cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5 font-bold">
              <Pin className="w-3.5 h-3.5 text-[#E07B0F]" />
              <span>Pinned Announcements ({pinned.length})</span>
            </span>
            {pinnedExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {pinnedExpanded && (
            <div className="max-h-48 overflow-y-auto px-4 pb-3 space-y-2.5">
              {pinned.map((item) => {
                const imgUrl = item.image_path ? signedImages[item.image_path] : null;
                return (
                  <div
                    key={item.pinned_id}
                    className="rounded-2xl bg-white/10 border border-white/15 p-3 text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-white/80">
                      <span className="font-bold text-white inline-flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#E07B0F]" />
                        {item.author_name} · Pinned
                      </span>
                      <div className="flex items-center gap-2">
                        <span>{new Date(item.created_at).toLocaleDateString()}</span>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={async () => {
                              await supabase.rpc("admin_unpin_global_message", {
                                p_pinned_id: item.pinned_id,
                              });
                              void loadFeed(false);
                            }}
                            className="text-white/90 hover:text-[#E07B0F] cursor-pointer"
                            title="Unpin announcement"
                          >
                            <PinOff className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    {item.message_text && (
                      <p className="text-white leading-relaxed whitespace-pre-wrap break-words">
                        {item.message_text}
                      </p>
                    )}
                    {imgUrl && (
                      <button
                        type="button"
                        onClick={() => setLightboxUrl(imgUrl)}
                        className="block rounded-xl overflow-hidden border border-white/15 cursor-pointer"
                      >
                        <img
                          src={imgUrl}
                          alt="Pinned announcement"
                          className="max-h-32 w-auto object-cover"
                        />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Chronological X-Style Timeline (Newest at Bottom) */}
      <main className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3">
        {hasMore && visibleMessages.length > 0 && (
          <div className="text-center pb-3">
            <button
              type="button"
              disabled={loadingOlder}
              onClick={loadOlderMessages}
              className="rounded-full bg-white border border-[#D2DDD1] px-3.5 py-1 text-[11px] font-bold text-[#0E4F52] hover:bg-[#E3EBDC] cursor-pointer disabled:opacity-50"
            >
              {loadingOlder ? "Loading..." : "Load older active messages"}
            </button>
          </div>
        )}

        {error && (
          <div className="mb-3 rounded-2xl bg-white border border-[#E07B0F]/45 px-3.5 py-2 text-xs text-[#123B3D] flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="cursor-pointer">
              <X className="w-3.5 h-3.5 text-[#637A78]" />
            </button>
          </div>
        )}

        {visibleMessages.length === 0 ? (
          <div className="h-full flex items-center justify-center">
            <EmptyState
              icon={<Globe className="w-7 h-7 text-[#0E4F52]" />}
              title="Global Chat"
              description="No messages yet. Start the conversation!"
            />
          </div>
        ) : (
          <div className="divide-y divide-[#D2DDD1]/75">
            {visibleMessages.map((msg) => {
              const isMine = msg.user_id === user?.id;
              const imgUrl = msg.image_path ? signedImages[msg.image_path] : null;
              return (
                <article key={msg.id} className="py-3 flex items-start gap-3 animate-duora-pop">
                  {/* Small Profile Avatar */}
                  <button
                    type="button"
                    onClick={() => isMine && navigate("profile")}
                    aria-label={msg.author.display_name}
                    className="w-8 h-8 rounded-full overflow-hidden bg-[#0E4F52] text-white shrink-0 flex items-center justify-center font-display font-bold text-xs cursor-pointer"
                  >
                    {msg.author.avatar_url ? (
                      <img
                        src={msg.author.avatar_url}
                        alt={msg.author.display_name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      msg.author.display_name.slice(0, 1).toUpperCase()
                    )}
                  </button>

                  <div className="flex-1 min-w-0 space-y-1">
                    {/* Author Row */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-display font-bold text-[13px] text-[#123B3D] truncate">
                          {msg.author.display_name}
                        </span>
                        {msg.author.is_admin && (
                          <span className="rounded-full bg-[#0E4F52] text-white px-2 py-0.5 text-[9.5px] font-bold">
                            Admin
                          </span>
                        )}
                        {msg.is_admin_announcement && (
                          <span className="rounded-full bg-[#E07B0F]/15 text-[#E07B0F] px-2 py-0.5 text-[9.5px] font-bold">
                            Announcement
                          </span>
                        )}
                        <span className="text-[11px] text-[#637A78] shrink-0">
                          · {formatRelativeTimestamp(msg.created_at, nowMs)}
                        </span>
                      </div>
                    </div>

                    {/* Compact Reply Context */}
                    {msg.parent_message_id && (
                      <div className="rounded-xl bg-white/75 border-l-2 border-[#0E4F52] px-2.5 py-1.5 text-[11px] text-[#637A78]">
                        {msg.parent_preview?.available ? (
                          <span>
                            Replying to <strong className="text-[#123B3D]">{msg.parent_preview.author_name}</strong>:{" "}
                            {msg.parent_preview.message_text}
                          </span>
                        ) : (
                          <span className="italic">Original message expired or was deleted</span>
                        )}
                      </div>
                    )}

                    {/* Message Body (All Languages & Unicode) */}
                    {msg.message_text && (
                      <p className="text-[13.5px] leading-relaxed text-[#123B3D] whitespace-pre-wrap break-words">
                        {msg.message_text}
                      </p>
                    )}

                    {/* Admin Announcement Image */}
                    {imgUrl && (
                      <button
                        type="button"
                        onClick={() => setLightboxUrl(imgUrl)}
                        className="mt-1.5 block rounded-2xl overflow-hidden border border-[#D2DDD1] cursor-pointer"
                      >
                        <img src={imgUrl} alt="Announcement visual" className="max-h-56 w-auto object-cover" />
                      </button>
                    )}

                    {/* Active Emoji Reactions */}
                    {msg.reactions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {msg.reactions.map((r) => (
                          <button
                            key={r.emoji}
                            type="button"
                            disabled={isMuted}
                            onClick={() => void handleToggleReaction(msg.id, r.emoji)}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-50 ${
                              r.reacted_by_me
                                ? "bg-[#0E4F52] text-white"
                                : "bg-white border border-[#D2DDD1] text-[#123B3D] hover:border-[#0E4F52]"
                            }`}
                          >
                            <span>{r.emoji}</span>
                            <span>{r.count}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Timeline Actions */}
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-[#637A78]">
                      <button
                        type="button"
                        disabled={isMuted}
                        onClick={() => setReplyTarget(msg)}
                        className="inline-flex items-center gap-1 hover:text-[#0E4F52] cursor-pointer disabled:opacity-40"
                      >
                        <Reply className="w-3.5 h-3.5" /> Reply
                      </button>

                      <button
                        type="button"
                        disabled={isMuted}
                        onClick={() =>
                          setActiveReactMsgId((curr) => (curr === msg.id ? null : msg.id))
                        }
                        className="inline-flex items-center gap-1 hover:text-[#0E4F52] cursor-pointer disabled:opacity-40"
                      >
                        <Smile className="w-3.5 h-3.5" /> React
                      </button>

                      {(isMine || isAdmin) && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(msg)}
                          className="inline-flex items-center gap-1 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </button>
                      )}

                      {!isMine && (
                        <button
                          type="button"
                          onClick={() => setReportTarget(msg)}
                          className="inline-flex items-center gap-1 hover:text-[#E07B0F] cursor-pointer"
                        >
                          <Flag className="w-3.5 h-3.5" /> Report
                        </button>
                      )}

                      {isAdmin && !msg.is_pinned && (
                        <button
                          type="button"
                          onClick={async () => {
                            await supabase.rpc("admin_pin_global_message", { p_message_id: msg.id });
                            void loadFeed(false);
                          }}
                          className="inline-flex items-center gap-1 hover:text-[#E07B0F] cursor-pointer"
                        >
                          <Pin className="w-3.5 h-3.5" /> Pin
                        </button>
                      )}
                    </div>

                    {/* Suggested Emoji Quick Picker */}
                    {activeReactMsgId === msg.id && !isMuted && (
                      <div className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-white border border-[#D2DDD1] px-2 py-1 shadow-xs">
                        {GLOBAL_SUGGESTED_EMOJIS.map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => void handleToggleReaction(msg.id, em)}
                            className="w-7 h-7 rounded-full hover:bg-[#EEF3E8] text-sm flex items-center justify-center cursor-pointer"
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
            <div ref={bottomRef} />
          </div>
        )}
      </main>

      {/* Fixed Bottom Composer (Text + Emoji only for regular users) */}
      <footer className="shrink-0 bg-[#EEF3E8] border-t border-[#D2DDD1] px-3.5 py-2.5 space-y-2">
        {isMuted && muteStatus && (
          <div className="rounded-2xl bg-white border border-[#E07B0F]/45 px-3 py-2 text-xs text-[#123B3D] flex items-center gap-2">
            <VolumeX className="w-4 h-4 text-[#E07B0F] shrink-0" />
            <div className="min-w-0">
              <strong className="block text-[#0E4F52]">
                Temporarily muted · {formatDurationRemaining(muteStatus.expires_at, nowMs)}
              </strong>
              <span className="text-[11px] text-[#637A78]">
                {muteStatus.reason || "You can still read Global Chat while muted."}
              </span>
            </div>
          </div>
        )}

        {replyTarget && !isMuted && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-white border border-[#D2DDD1] px-3 py-1.5 text-[11px]">
            <span className="truncate text-[#637A78]">
              Replying to <strong className="text-[#0E4F52]">{replyTarget.author.display_name}</strong>:{" "}
              {replyTarget.message_text}
            </span>
            <button
              type="button"
              onClick={() => setReplyTarget(null)}
              aria-label="Cancel reply"
              className="text-[#637A78] hover:text-[#123B3D] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {composerEmojiOpen && !isMuted && (
          <div className="flex items-center gap-1.5 bg-white border border-[#D2DDD1] rounded-full px-3 py-1 w-fit">
            {GLOBAL_SUGGESTED_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() =>
                  setComposerText((prev) =>
                    prev.length + em.length <= GLOBAL_CHAT_MAX_CHARS ? prev + em : prev,
                  )
                }
                className="w-7 h-7 rounded-full hover:bg-[#EEF3E8] text-sm cursor-pointer"
              >
                {em}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleSend} className="flex items-end gap-2">
          <button
            type="button"
            disabled={isMuted}
            onClick={() => setComposerEmojiOpen((v) => !v)}
            aria-label="Insert emoji"
            className="p-2.5 rounded-full bg-white border border-[#D2DDD1] text-[#0E4F52] hover:bg-[#E3EBDC] cursor-pointer disabled:opacity-40"
          >
            <Smile className="w-4 h-4" />
          </button>

          <div className="flex-1 min-w-0 bg-white border border-[#D2DDD1] rounded-2xl px-3.5 py-2 focus-within:border-[#0E4F52]">
            <textarea
              rows={1}
              maxLength={GLOBAL_CHAT_MAX_CHARS}
              disabled={isMuted || sending}
              value={composerText}
              onChange={(e) => setComposerText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={isMuted ? "Sending disabled while muted" : "What’s happening?"}
              className="w-full text-sm text-[#123B3D] placeholder:text-[#637A78] bg-transparent resize-none focus:outline-none max-h-24"
            />
            <div className="flex justify-end">
              <span
                className={`text-[10px] font-semibold ${
                  remainingChars < 80 ? "text-[#E07B0F]" : "text-[#637A78]"
                }`}
              >
                {remainingChars} left
              </span>
            </div>
          </div>

          <button
            type="submit"
            disabled={isMuted || sending || !composerText.trim() || remainingChars < 0}
            aria-label="Send message"
            className="p-3 rounded-full bg-[#E07B0F] text-white hover:bg-[#C96C0B] transition cursor-pointer disabled:opacity-40 shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </footer>

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#EEF3E8] p-5 space-y-4 shadow-xl">
            <h2 className="font-display font-bold text-base text-[#123B3D]">Delete message?</h2>
            <p className="text-xs text-[#637A78]">
              This removes the message immediately from Global Chat for everyone.
            </p>
            <div className="flex gap-2">
              <SecondaryButton onClick={() => setDeleteTarget(null)}>Cancel</SecondaryButton>
              <PrimaryActionButton onClick={handleConfirmDelete}>Delete</PrimaryActionButton>
            </div>
          </div>
        </div>
      )}

      {/* Report Message Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#EEF3E8] p-5 space-y-3.5 shadow-xl text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base text-[#123B3D]">Report message</h2>
              <button type="button" onClick={() => setReportTarget(null)} className="cursor-pointer">
                <X className="w-4 h-4 text-[#637A78]" />
              </button>
            </div>
            <div className="space-y-1.5">
              {GLOBAL_REPORT_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReportReason(r)}
                  className={`w-full text-left rounded-xl px-3 py-2 font-semibold border cursor-pointer ${
                    reportReason === r
                      ? "bg-[#0E4F52] text-white border-[#0E4F52]"
                      : "bg-white text-[#123B3D] border-[#D2DDD1]"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              maxLength={400}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Optional context for moderators..."
              className="w-full rounded-xl border border-[#D2DDD1] bg-white px-3 py-2"
            />
            <PrimaryActionButton onClick={handleSubmitReport}>Submit Report</PrimaryActionButton>
          </div>
        </div>
      )}

      {/* Image Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <img src={lightboxUrl} alt="Announcement full size" className="max-h-[85vh] max-w-full rounded-2xl" />
        </div>
      )}
    </div>
  );
};
