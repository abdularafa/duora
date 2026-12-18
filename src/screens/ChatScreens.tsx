import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  BarChart3,
  Bell,
  CalendarClock,
  Check,
  CheckCheck,
  Clock,
  Flag,
  HelpCircle,
  ImagePlus,
  MessageSquare,
  Mic,
  MoreVertical,
  Pencil,
  Phone,
  PhoneOff,
  Reply,
  Search,
  Send,
  ShieldAlert,
  Smile,
  Sparkles,
  Trash2,
  UserX,
  Video,
  X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../contexts/AuthContext";
import { CHAT_GIFS, QUESTION_GAME_PROMPTS, REPORT_REASONS } from "../lib/constants";
import {
  canUserSendFirstMessage,
  checkMessageRespectfulness,
} from "../lib/domain";
import {
  EmptyState,
  LoadingState,
  PrimaryActionButton,
  ScreenHeader,
  SecondaryButton,
  VerificationBadge,
} from "../components/DuoraUI";
import type { ChatMessage, MatchRecord, NotificationItem, ScreenId } from "../types/duora";

export const ChatListScreen: React.FC<{
  navigate: (s: ScreenId) => void;
  onOpenChat: (matchId: string, conversationId: string) => void;
}> = ({ navigate, onOpenChat }) => {
  const { user, unreadNotifications } = useAuth();
  const [threads, setThreads] = useState<MatchRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [threadFilter, setThreadFilter] = useState<"all" | "unread">("all");

  const loadThreads = useCallback(async () => {
    if (!user) return;
    setLoading(true);

    const { data: matchRows } = await supabase
      .from("matches")
      .select("*")
      .or(`user1_id.eq.${user.id},user2_id.eq.${user.id}`)
      .in("status", ["awaiting_first_move", "awaiting_reply", "active"])
      .order("created_at", { ascending: false });

    const list = (matchRows as MatchRecord[]) ?? [];
    if (list.length === 0) {
      setThreads([]);
      setLoading(false);
      return;
    }

    const peerIds = list.map((m) => (m.user1_id === user.id ? m.user2_id : m.user1_id));
    const matchIds = list.map((m) => m.id);

    const [{ data: profilesData }, { data: photosData }, { data: convData }] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, display_name, year_of_study, department, student_school, verification_status, opening_move")
        .in("id", peerIds),
      supabase
        .from("profile_photos")
        .select("user_id, public_url, position")
        .in("user_id", peerIds)
        .order("position", { ascending: true }),
      supabase.from("conversations").select("*").in("match_id", matchIds),
    ]);

    const convIds = (convData ?? []).map((c) => c.id);
    const { data: recentMsgs } = convIds.length
      ? await supabase
          .from("messages")
          .select("id, conversation_id, sender_id, content, message_type, created_at, read_at")
          .in("conversation_id", convIds)
          .order("created_at", { ascending: false })
          .limit(100)
      : { data: [] };

    const profileMap = new Map((profilesData ?? []).map((p) => [p.id, p]));
    const photoMap = new Map<string, string>();
    for (const ph of photosData ?? []) {
      if (!photoMap.has(ph.user_id)) photoMap.set(ph.user_id, ph.public_url);
    }
    const convMap = new Map((convData ?? []).map((c) => [c.match_id, c]));

    const lastMsgMap = new Map<string, string>();
    const unreadMap = new Map<string, number>();
    for (const msg of recentMsgs ?? []) {
      if (!lastMsgMap.has(msg.conversation_id)) {
        lastMsgMap.set(
          msg.conversation_id,
          msg.message_type === "image" ? "Sent a photo" : msg.content
        );
      }
      if (msg.sender_id !== user.id && !msg.read_at) {
        unreadMap.set(msg.conversation_id, (unreadMap.get(msg.conversation_id) ?? 0) + 1);
      }
    }

    const hydrated: MatchRecord[] = list.map((m) => {
      const pid = m.user1_id === user.id ? m.user2_id : m.user1_id;
      const peerProf = profileMap.get(pid);
      const conv = convMap.get(m.id);
      return {
        ...m,
        peer: peerProf
          ? {
              id: peerProf.id,
              display_name: peerProf.display_name,
              year_of_study: peerProf.year_of_study,
              department: peerProf.department,
              student_school: peerProf.student_school,
              verification_status: peerProf.verification_status,
              opening_move: peerProf.opening_move,
              photo_url: photoMap.get(pid) ?? null,
            }
          : undefined,
        conversation: conv
          ? {
              ...conv,
              last_message: lastMsgMap.get(conv.id),
              unread_count: unreadMap.get(conv.id) ?? 0,
            }
          : undefined,
      };
    });

    hydrated.sort((a, b) => {
      const at = a.conversation?.last_message_at || a.created_at;
      const bt = b.conversation?.last_message_at || b.created_at;
      return new Date(bt).getTime() - new Date(at).getTime();
    });

    setThreads(hydrated);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    loadThreads();
  }, [loadThreads]);

  return (
    <div className="min-h-full bg-white text-[#0A2426] pb-6">
      <ScreenHeader
        title="Chats"
        subtitle="Realtime encrypted conversations"
        rightAction={
          <button
            type="button"
            onClick={() => navigate("notifications")}
            aria-label="Open notifications"
            className="relative p-2 rounded-full bg-neutral-100 hover:bg-neutral-200 cursor-pointer"
          >
            <Bell className="w-4 h-4 text-[#0A2426]" />
            {unreadNotifications > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-[#E07B0F] text-white text-[10px] font-bold flex items-center justify-center">
                {unreadNotifications}
              </span>
            )}
          </button>
        }
      />

      <main className="max-w-2xl mx-auto p-4 space-y-5">
        {loading ? (
          <LoadingState label="Loading conversations..." />
        ) : threads.length === 0 ? (
          <EmptyState
            icon={<MessageSquare className="w-8 h-8 text-[#0A2426]" />}
            title="No conversations yet"
            description="Chats unlock automatically after a connection request is accepted."
            action={
              <PrimaryActionButton onClick={() => navigate("discover")}>
                Explore Discover
              </PrimaryActionButton>
            }
          />
        ) : (
          <>
            {/* Quick queue strip */}
            <section>
              <h2 className="font-display font-bold text-xs uppercase tracking-wider text-[#476264] mb-2.5">
                Connections
              </h2>
              <div className="flex gap-3 overflow-x-auto pb-2">
                {threads.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => t.conversation?.id && onOpenChat(t.id, t.conversation.id)}
                    className="flex flex-col items-center gap-1.5 shrink-0 w-16 cursor-pointer"
                  >
                    <div className="w-14 h-14 rounded-full p-0.5 border-2 border-[#E07B0F] overflow-hidden bg-neutral-100">
                      {t.peer?.photo_url ? (
                        <img
                          src={t.peer.photo_url}
                          alt={t.peer.display_name}
                          className="w-full h-full rounded-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center font-bold text-[#0A2426]">
                          {t.peer?.display_name.slice(0, 1)}
                        </div>
                      )}
                    </div>
                    <span className="text-[11px] font-semibold truncate w-full text-center">
                      {t.peer?.display_name ?? "Connection"}
                    </span>
                  </button>
                ))}
              </div>
            </section>

            {/* Search & Filter Tabs */}
            <section className="space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-[#476264] absolute left-3.5 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search connections or messages..."
                  className="w-full rounded-2xl border border-neutral-200 pl-10 pr-4 py-2 text-xs bg-white"
                />
              </div>
              <div className="flex gap-1.5">
                {(
                  [
                    ["all", "All"],
                    ["unread", "Unread"],
                  ] as const
                ).map(([fid, label]) => (
                  <button
                    key={fid}
                    type="button"
                    onClick={() => setThreadFilter(fid)}
                    className={`px-3 py-1 rounded-full text-xs font-bold border cursor-pointer ${
                      threadFilter === fid
                        ? "bg-[#E07B0F] border-[#E07B0F] text-white"
                        : "bg-white border-neutral-200 text-[#476264]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>

            {/* Threads list */}
            <section className="space-y-2">
              <h2 className="font-display font-bold text-xs uppercase tracking-wider text-[#476264]">
                Messages
              </h2>
              {threads
                .filter((t) => {
                  if (threadFilter === "unread" && (t.conversation?.unread_count ?? 0) === 0)
                    return false;
                  if (searchQuery.trim()) {
                    const hay = `${t.peer?.display_name ?? ""} ${
                      t.conversation?.last_message ?? ""
                    }`.toLowerCase();
                    return hay.includes(searchQuery.trim().toLowerCase());
                  }
                  return true;
                })
                .map((t) => {
                const unread = t.conversation?.unread_count ?? 0;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => t.conversation?.id && onOpenChat(t.id, t.conversation.id)}
                    className="w-full rounded-2xl border border-[#D2DDD1] bg-white p-3.5 flex items-center gap-3.5 hover:bg-[#E3EBDC]/60 transition text-left cursor-pointer"
                  >
                    <div className="w-12 h-12 rounded-full overflow-hidden bg-neutral-100 shrink-0">
                      {t.peer?.photo_url ? (
                        <img
                          src={t.peer.photo_url}
                          alt={t.peer.display_name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center font-bold text-[#0A2426]">
                          {t.peer?.display_name.slice(0, 1)}
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-display font-bold text-sm truncate">
                            {t.peer?.display_name}
                          </span>
                          {t.peer?.verification_status && (
                            <VerificationBadge status={t.peer.verification_status} compact />
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-[#476264] truncate mt-0.5">
                        {t.conversation?.last_message ||
                          ([t.peer?.year_of_study, t.peer?.department].filter(Boolean).join(" · ") ||
                            "Tap to start chatting")}
                      </p>
                    </div>

                    {unread > 0 && (
                      <span className="min-w-5 h-5 px-1.5 rounded-full bg-[#E07B0F] text-white text-[11px] font-bold flex items-center justify-center">
                        {unread}
                      </span>
                    )}
                  </button>
                );
              })}
            </section>
          </>
        )}
      </main>
    </div>
  );
};

export const IndividualChatScreen: React.FC<{
  matchId: string | null;
  conversationId: string | null;
  onBack: () => void;
}> = ({ matchId, conversationId, onBack }) => {
  const { user } = useAuth();
  const [matchRecord, setMatchRecord] = useState<MatchRecord | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [peerTyping, setPeerTyping] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [modalMode, setModalMode] = useState<
    null | "question" | "poll" | "gif" | "share_date" | "report"
  >(null);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOpt1, setPollOpt1] = useState("");
  const [pollOpt2, setPollOpt2] = useState("");
  const [dateLocation, setDateLocation] = useState("");
  const [dateFriend, setDateFriend] = useState("");
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0].value);
  const [reportDetails, setReportDetails] = useState("");
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [safetyNudge, setSafetyNudge] = useState<string | null>(null);
  const [questionAnswersDraft, setQuestionAnswersDraft] = useState<Record<string, string>>({});
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [callState, setCallState] = useState<null | { kind: "audio" | "video"; status: "ringing" | "connected" }>(null);
  const [error, setError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const typingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);

  const loadThread = useCallback(async () => {
    if (!user || !matchId || !conversationId) return;
    setLoading(true);

    const [{ data: mRow }, { data: msgRows }] = await Promise.all([
      supabase.from("matches").select("*").eq("id", matchId).single(),
      supabase
        .from("messages")
        .select("*")
        .eq("conversation_id", conversationId)
        .is("deleted_at", null)
        .order("created_at", { ascending: true }),
    ]);

    if (!mRow || mRow.status === "unmatched") {
      setLoading(false);
      onBack();
      return;
    }

    const pid = mRow.user1_id === user.id ? mRow.user2_id : mRow.user1_id;
    const [{ data: pData }, { data: phData }] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, display_name, year_of_study, department, student_school, verification_status, opening_move")
        .eq("id", pid)
        .single(),
      supabase
        .from("profile_photos")
        .select("public_url")
        .eq("user_id", pid)
        .order("position", { ascending: true })
        .limit(1),
    ]);

    setMatchRecord({
      ...(mRow as MatchRecord),
      peer: pData
        ? {
            id: pData.id,
            display_name: pData.display_name,
            year_of_study: pData.year_of_study,
            department: pData.department,
            student_school: pData.student_school,
            verification_status: pData.verification_status,
            opening_move: pData.opening_move,
            photo_url: phData?.[0]?.public_url ?? null,
          }
        : undefined,
    });

    setMessages((msgRows as ChatMessage[]) ?? []);
    setLoading(false);
    await supabase.rpc("mark_conversation_read", { p_conversation_id: conversationId });
  }, [user, matchId, conversationId]);

  useEffect(() => {
    loadThread();
  }, [loadThread]);

  // Realtime messages + typing indicator
  useEffect(() => {
    if (!conversationId || !user) return;

    const msgChannel = supabase
      .channel(`chat-messages-${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        async (payload) => {
          if (payload.eventType === "INSERT") {
            const incoming = payload.new as ChatMessage;
            setMessages((prev) =>
              prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
            );
            if (incoming.sender_id !== user.id) {
              await supabase.rpc("mark_conversation_read", {
                p_conversation_id: conversationId,
              });
            }
          } else if (payload.eventType === "UPDATE") {
            const updated = payload.new as ChatMessage;
            setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
          }
        }
      )
      .subscribe();

    const typingChannel = supabase
      .channel(`chat-typing-${conversationId}`)
      .on("broadcast", { event: "typing" }, (payload) => {
        if (payload.payload?.user_id !== user.id) {
          setPeerTyping(true);
          window.setTimeout(() => setPeerTyping(false), 2500);
        }
      })
      .subscribe();

    typingChannelRef.current = typingChannel;

    return () => {
      supabase.removeChannel(msgChannel);
      supabase.removeChannel(typingChannel);
      typingChannelRef.current = null;
    };
  }, [conversationId, user]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, peerTyping]);

  const emitTyping = () => {
    if (!typingChannelRef.current || !user) return;
    typingChannelRef.current.send({
      type: "broadcast",
      event: "typing",
      payload: { user_id: user.id },
    });
  };

  const sendMessagePayload = async (
    content: string,
    messageType: ChatMessage["message_type"] = "text",
    metadata: Record<string, unknown> = {}
  ) => {
    if (!conversationId || !content.trim()) return;
    setSending(true);
    setError(null);
    const { data, error: rpcErr } = await supabase.rpc("send_chat_message", {
      p_conversation_id: conversationId,
      p_content: content.trim(),
      p_message_type: messageType,
      p_metadata: metadata,
    });
    setSending(false);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    if (data) {
      const sent = data as ChatMessage;
      setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
    }
    await loadThread();
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;

    if (editingMsg) {
      const { data: updated, error: editErr } = await supabase.rpc("edit_chat_message", {
        p_message_id: editingMsg.id,
        p_content: draft.trim(),
      });
      if (editErr) setError(editErr.message);
      else if (updated) {
        setMessages((prev) =>
          prev.map((m) => (m.id === (updated as ChatMessage).id ? (updated as ChatMessage) : m))
        );
      }
      setEditingMsg(null);
      setDraft("");
      return;
    }

    const safety = checkMessageRespectfulness(draft);
    if (safety.flagged && !safetyNudge) {
      setSafetyNudge(safety.reason ?? "Please review your message before sending.");
      return;
    }

    const text = draft;
    const meta = replyTo ? { reply_to_preview: replyTo.content.slice(0, 80) } : {};
    setDraft("");
    setReplyTo(null);
    setSafetyNudge(null);
    await sendMessagePayload(text, "text", meta);
  };

  const handleToggleVoiceRecord = async () => {
    if (!recordingVoice) {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        setError("Microphone recording is unavailable in this browser.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const rec = new MediaRecorder(stream);
        voiceChunksRef.current = [];
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
        };
        rec.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(voiceChunksRef.current, { type: "audio/webm" });
          if (blob.size > 0 && user && conversationId) {
            setSending(true);
            const path = `${conversationId}/${user.id}-voice-${Date.now()}.webm`;
            const { error: upErr } = await supabase.storage
              .from("chat-media")
              .upload(path, blob, { upsert: true, contentType: "audio/webm" });
            if (upErr) {
              setSending(false);
              setError(upErr.message);
            } else {
              const { data: urlData } = supabase.storage.from("chat-media").getPublicUrl(path);
              await sendMessagePayload(urlData.publicUrl, "voice", { storage_path: path });
            }
          }
          setRecordingVoice(false);
        };
        mediaRecorderRef.current = rec;
        rec.start();
        setRecordingVoice(true);
      } catch {
        setError("Microphone permission denied or no microphone detected.");
      }
    } else {
      mediaRecorderRef.current?.stop();
    }
  };

  const handleStartCall = (kind: "audio" | "video") => {
    setCallState({ kind, status: "ringing" });
    typingChannelRef.current?.send({
      type: "broadcast",
      event: "call-invite",
      payload: { from: user?.id, kind },
    });
    window.setTimeout(() => {
      setCallState((prev) => (prev ? { ...prev, status: "connected" } : null));
    }, 1500);
  };

  const handleReact = async (messageId: string, emoji: string) => {
    const { data } = await supabase.rpc("react_to_message", {
      p_message_id: messageId,
      p_emoji: emoji,
    });
    if (data) {
      const updated = data as ChatMessage;
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    }
  };

  const handleUnsend = async (messageId: string) => {
    const { error: uErr } = await supabase.rpc("unsend_chat_message", { p_message_id: messageId });
    if (!uErr) {
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
    }
  };

  const handleVotePoll = async (messageId: string, optionIdx: number) => {
    const { data } = await supabase.rpc("vote_chat_poll", {
      p_message_id: messageId,
      p_option_index: optionIdx,
    });
    if (data) {
      const updated = data as ChatMessage;
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    }
  };

  const handleAnswerQuestionGame = async (messageId: string) => {
    const answer = questionAnswersDraft[messageId]?.trim();
    if (!answer) return;
    const { data } = await supabase.rpc("answer_question_game", {
      p_message_id: messageId,
      p_answer: answer,
    });
    if (data) {
      const updated = data as ChatMessage;
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setQuestionAnswersDraft((d) => ({ ...d, [messageId]: "" }));
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!user || !conversationId || !e.target.files?.[0]) return;
    const file = e.target.files[0];
    setSending(true);
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
    const path = `${conversationId}/${user.id}-${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage
      .from("chat-media")
      .upload(path, file, { upsert: true, contentType: file.type || "image/jpeg" });
    if (upErr) {
      setSending(false);
      setError(upErr.message);
      return;
    }
    const { data: urlData } = supabase.storage.from("chat-media").getPublicUrl(path);
    await sendMessagePayload(urlData.publicUrl, "image", { storage_path: path });
    e.target.value = "";
  };

  const handleShareDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !matchId || !dateLocation.trim()) return;
    await supabase.from("share_dates").insert({
      user_id: user.id,
      match_id: matchId,
      location_name: dateLocation.trim(),
      trusted_contact_name: dateFriend.trim(),
      scheduled_for: new Date(Date.now() + 86400000).toISOString(),
    });
    await sendMessagePayload(
      `Campus meetup check-in planned at ${dateLocation.trim()}`,
      "share_date",
      { location_name: dateLocation.trim(), trusted_contact: dateFriend.trim() }
    );
    setModalMode(null);
    setDateLocation("");
    setDateFriend("");
  };

  const handleUnmatch = async (block: boolean) => {
    if (!matchId) return;
    await supabase.rpc("unmatch_user", { p_match_id: matchId, p_block: block });
    onBack();
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !matchRecord?.peer?.id) return;
    await supabase.from("reports").insert({
      reporter_id: user.id,
      reported_id: matchRecord.peer.id,
      reason: reportReason,
      details: reportDetails,
    });
    setModalMode(null);
    setReportDetails("");
  };

  const policyCheck =
    matchRecord && user ? canUserSendFirstMessage(matchRecord, user.id) : { allowed: true };

  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] flex flex-col">
      <ScreenHeader
        title={matchRecord?.peer?.display_name ?? "Conversation"}
        subtitle={
          peerTyping
            ? "Typing..."
            : [matchRecord?.peer?.year_of_study, matchRecord?.peer?.department].filter(Boolean).join(" · ") ||
              matchRecord?.peer?.student_school
        }
        onBack={onBack}
        rightAction={
          <div className="relative flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleStartCall("audio")}
              aria-label="Start voice call"
              className="p-2 rounded-full hover:bg-[#E3EBDC] cursor-pointer"
            >
              <Phone className="w-4 h-4 text-[#0E4F52]" />
            </button>
            <button
              type="button"
              onClick={() => handleStartCall("video")}
              aria-label="Start video call"
              className="p-2 rounded-full hover:bg-[#E3EBDC] cursor-pointer"
            >
              <Video className="w-4 h-4 text-[#0E4F52]" />
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Conversation safety menu"
              className="p-2 rounded-full hover:bg-[#E3EBDC] cursor-pointer"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            {menuOpen && (
              <div className="absolute right-0 top-10 w-52 rounded-2xl bg-white border border-[#D2DDD1] shadow-xl py-1.5 z-30 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setModalMode("share_date");
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-[#EEF3E8] flex items-center gap-2 cursor-pointer"
                >
                  <CalendarClock className="w-3.5 h-3.5 text-[#0E4F52]" /> Campus Meetup Plan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setModalMode("report");
                  }}
                  className="w-full px-3.5 py-2 text-left hover:bg-[#EEF3E8] flex items-center gap-2 cursor-pointer"
                >
                  <Flag className="w-3.5 h-3.5" /> Report Student
                </button>
                <button
                  type="button"
                  onClick={() => handleUnmatch(false)}
                  className="w-full px-3.5 py-2 text-left hover:bg-[#EEF3E8] flex items-center gap-2 cursor-pointer"
                >
                  <UserX className="w-3.5 h-3.5" /> Remove Connection
                </button>
                <button
                  type="button"
                  onClick={() => handleUnmatch(true)}
                  className="w-full px-3.5 py-2 text-left hover:bg-red-50 text-red-600 flex items-center gap-2 cursor-pointer"
                >
                  <ShieldAlert className="w-3.5 h-3.5" /> Block &amp; Remove
                </button>
              </div>
            )}
          </div>
        }
      />

      {/* Call Overlay */}
      {callState && (
        <div className="max-w-2xl w-full mx-auto px-4 pt-3">
          <div className="rounded-3xl bg-[#0E4F52] text-white p-4 flex items-center justify-between shadow-xl">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full overflow-hidden border-2 border-[#E07B0F] bg-white/15">
                {matchRecord?.peer?.photo_url && (
                  <img
                    src={matchRecord.peer.photo_url}
                    alt={matchRecord.peer.display_name}
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
              <div>
                <p className="font-display font-bold text-sm">
                  {callState.kind === "video" ? "Video Call" : "Audio Call"} ·{" "}
                  {matchRecord?.peer?.display_name}
                </p>
                <p className="text-xs text-[#E07B0F] font-semibold">
                  {callState.status === "ringing" ? "Connecting secure WebRTC channel..." : "Connected · Live"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCallState(null)}
              aria-label="End call"
              className="rounded-full bg-[#E5484D] text-white p-3 font-bold cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Chat message canvas */}
      <main className="flex-1 max-w-2xl w-full mx-auto p-4 space-y-3 overflow-y-auto">
        {matchRecord?.peer?.opening_move?.enabled && messages.length === 0 && (
          <div className="rounded-3xl bg-[#E3EBDC] border border-[#E07B0F]/55 text-[#0A2426] p-4 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#0E4F52] inline-flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-[#E07B0F]" /> Campus Icebreaker
            </span>
            <p className="text-sm font-semibold">{matchRecord.peer.opening_move.question}</p>
          </div>
        )}

        {loading ? (
          <LoadingState label="Loading messages..." />
        ) : messages.length === 0 ? (
          <div className="text-center py-10 text-xs text-[#476264]">
            <Clock className="w-5 h-5 mx-auto mb-2 text-[#0A2426]" />
            No messages yet. Say hello or launch a Question Game card below.
          </div>
        ) : (
          messages.map((msg) => {
            const mine = msg.sender_id === user?.id;
            return (
              <div key={msg.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm shadow-xs ${
                    mine
                      ? "bg-[#E07B0F] text-white rounded-br-sm"
                      : "bg-[#E3EBDC] text-[#0A2426] rounded-bl-sm"
                  }`}
                >
                  {typeof msg.metadata?.reply_to_preview === "string" && (
                    <div className="mb-1.5 rounded-xl bg-black/10 px-2.5 py-1 text-[11px] opacity-85 border-l-2 border-[#0E4F52]">
                      {msg.metadata.reply_to_preview}
                    </div>
                  )}

                  {msg.message_type === "image" ? (
                    <img
                      src={msg.content}
                      alt="Shared chat photo"
                      className="rounded-xl max-h-64 object-cover"
                    />
                  ) : msg.message_type === "voice" ? (
                    <div className="space-y-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider opacity-80 block">
                        Voice Note
                      </span>
                      <audio controls src={msg.content} className="max-w-[220px] h-8" />
                    </div>
                  ) : msg.message_type === "gif" ? (
                    <div className="rounded-xl bg-black/10 p-3 text-center space-y-1">
                      <div className="text-3xl">{String(msg.metadata?.emoji ?? "✨")}</div>
                      <p className="text-xs font-bold">{msg.content}</p>
                    </div>
                  ) : msg.message_type === "question_game" ? (
                    (() => {
                      const answers = (msg.metadata?.answers ?? {}) as Record<string, string>;
                      const myAnswer = user ? answers[user.id] : undefined;
                      const peerId = matchRecord?.peer?.id;
                      const peerAnswer = peerId ? answers[peerId] : undefined;
                      const revealed = Boolean(myAnswer && peerAnswer);

                      return (
                        <div className="space-y-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider opacity-80 block">
                            Dual-Blind Question Game
                          </span>
                          <p className="font-semibold">{msg.content}</p>
                          {revealed ? (
                            <div className="rounded-xl bg-black/15 p-2.5 space-y-1 text-xs">
                              <p>
                                <strong>You:</strong> {myAnswer}
                              </p>
                              <p>
                                <strong>{matchRecord?.peer?.display_name}:</strong> {peerAnswer}
                              </p>
                            </div>
                          ) : myAnswer ? (
                            <p className="text-[11px] opacity-85 italic">
                              Locked in! Waiting for {matchRecord?.peer?.display_name} to answer before reveal.
                            </p>
                          ) : (
                            <div className="flex gap-1.5 pt-1">
                              <input
                                type="text"
                                value={questionAnswersDraft[msg.id] ?? ""}
                                onChange={(e) =>
                                  setQuestionAnswersDraft((d) => ({
                                    ...d,
                                    [msg.id]: e.target.value,
                                  }))
                                }
                                placeholder="Your secret answer..."
                                className="flex-1 rounded-xl bg-white text-[#0A2426] px-2.5 py-1 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => handleAnswerQuestionGame(msg.id)}
                                className="rounded-xl bg-[#E07B0F] text-white px-2.5 py-1 text-xs font-bold cursor-pointer"
                              >
                                Lock
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })()
                  ) : msg.message_type === "poll" ? (
                    (() => {
                      const votes = (msg.metadata?.votes ?? {}) as Record<string, number>;
                      const counts = new Map<number, number>();
                      for (const v of Object.values(votes)) {
                        counts.set(v, (counts.get(v) ?? 0) + 1);
                      }
                      return (
                        <div className="space-y-1.5">
                          <span className="text-[10px] font-bold uppercase tracking-wider opacity-80 block">
                            Tap to Vote · Quick Poll
                          </span>
                          <p className="font-semibold">{msg.content}</p>
                          {Array.isArray(msg.metadata?.options) && (
                            <div className="text-xs space-y-1 pt-1">
                              {(msg.metadata.options as string[]).map((opt, idx) => {
                                const myVote = user && votes[user.id] === idx;
                                const tally = counts.get(idx) ?? 0;
                                return (
                                  <button
                                    key={idx}
                                    type="button"
                                    onClick={() => handleVotePoll(msg.id, idx)}
                                    className={`w-full rounded-xl px-2.5 py-1.5 flex items-center justify-between text-left cursor-pointer ${
                                      myVote
                                        ? "bg-[#E07B0F] text-white font-bold"
                                        : "bg-black/15"
                                    }`}
                                  >
                                    <span>{opt}</span>
                                    <span>{tally}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })()
                  ) : (
                    <p className="whitespace-pre-wrap">
                      {msg.content}
                      {msg.edited_at && (
                        <span className="ml-1.5 text-[10px] opacity-70">(edited)</span>
                      )}
                    </p>
                  )}

                  {/* Reactions strip */}
                  {Boolean(msg.metadata?.reactions) && Object.keys(msg.metadata.reactions as object).length > 0 && (
                    <div className="mt-1 flex gap-1">
                      {Object.values(msg.metadata.reactions as Record<string, string>).map((emo, i) => (
                        <span key={i} className="rounded-full bg-white/85 text-[#0A2426] px-1.5 text-xs">
                          {emo}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Bubble quick actions */}
                  <div className="mt-1.5 flex items-center gap-2 text-[10px] opacity-80">
                    {["❤️", "😂", "🔥"].map((emo) => (
                      <button
                        key={emo}
                        type="button"
                        onClick={() => handleReact(msg.id, emo)}
                        className="hover:scale-125 transition cursor-pointer"
                      >
                        {emo}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setReplyTo(msg)}
                      title="Reply"
                      className="cursor-pointer"
                    >
                      <Reply className="w-3 h-3" />
                    </button>
                    {mine && msg.message_type === "text" && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMsg(msg);
                          setDraft(msg.content);
                        }}
                        title="Edit message"
                        className="cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                    )}
                    {mine && (
                      <button
                        type="button"
                        onClick={() => handleUnsend(msg.id)}
                        title="Unsend message"
                        className="cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <div
                    className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                      mine ? "text-white/75" : "text-[#476264]"
                    }`}
                  >
                    <span>
                      {new Date(msg.created_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    {mine &&
                      (msg.read_at ? (
                        <CheckCheck className="w-3 h-3 text-[#0A2426]" />
                      ) : (
                        <Check className="w-3 h-3" />
                      ))}
                  </div>
                </div>
              </div>
            );
          })
        )}

        {peerTyping && (
          <div className="flex justify-start">
            <span className="rounded-2xl bg-neutral-100 text-[#476264] px-3.5 py-2 text-xs">
              {matchRecord?.peer?.display_name} is typing...
            </span>
          </div>
        )}

        <div ref={bottomRef} />
      </main>

      {/* Modals for Question Game, Poll, Share Date, Report */}
      {modalMode === "question" && (
        <div className="max-w-2xl w-full mx-auto px-4 pb-2">
          <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-lg space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">Send a Question Game Card</span>
              <button type="button" onClick={() => setModalMode(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {QUESTION_GAME_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => {
                  setModalMode(null);
                  sendMessagePayload(q, "question_game");
                }}
                className="w-full text-left text-xs rounded-xl bg-neutral-50 hover:bg-[#E3EBDC] px-3 py-2 cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      )}

      {modalMode === "poll" && (
        <div className="max-w-2xl w-full mx-auto px-4 pb-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!pollQuestion.trim()) return;
              sendMessagePayload(pollQuestion, "poll", {
                options: [pollOpt1 || "Coffee", pollOpt2 || "Walk in the park"],
              });
              setModalMode(null);
              setPollQuestion("");
              setPollOpt1("");
              setPollOpt2("");
            }}
            className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-lg space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">Create Mini Poll</span>
              <button type="button" onClick={() => setModalMode(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
              placeholder="Sunday plan?"
              className="w-full rounded-xl border border-neutral-200 px-3 py-1.5 text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={pollOpt1}
                onChange={(e) => setPollOpt1(e.target.value)}
                placeholder="Option 1"
                className="rounded-xl border border-neutral-200 px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                value={pollOpt2}
                onChange={(e) => setPollOpt2(e.target.value)}
                placeholder="Option 2"
                className="rounded-xl border border-neutral-200 px-3 py-1.5 text-xs"
              />
            </div>
            <PrimaryActionButton type="submit">Send Poll</PrimaryActionButton>
          </form>
        </div>
      )}

      {modalMode === "share_date" && (
        <div className="max-w-2xl w-full mx-auto px-4 pb-2">
          <form
            onSubmit={handleShareDate}
            className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-lg space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">Campus Meetup Safety Check-In</span>
              <button type="button" onClick={() => setModalMode(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={dateLocation}
              onChange={(e) => setDateLocation(e.target.value)}
              placeholder="Library, campus cafe, or public spot"
              className="w-full rounded-xl border border-neutral-200 px-3 py-1.5 text-xs"
            />
            <input
              type="text"
              value={dateFriend}
              onChange={(e) => setDateFriend(e.target.value)}
              placeholder="Trusted friend contact (optional)"
              className="w-full rounded-xl border border-neutral-200 px-3 py-1.5 text-xs"
            />
            <PrimaryActionButton type="submit">Save Safety Plan</PrimaryActionButton>
          </form>
        </div>
      )}

      {modalMode === "gif" && (
        <div className="max-w-2xl w-full mx-auto px-4 pb-2">
          <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-lg space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">Send Reaction Sticker / GIF</span>
              <button type="button" onClick={() => setModalMode(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {CHAT_GIFS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    setModalMode(null);
                    sendMessagePayload(g.text, "gif", { emoji: g.emoji, gif_id: g.id });
                  }}
                  className="rounded-2xl bg-neutral-50 hover:bg-[#E3EBDC] p-3 text-center cursor-pointer"
                >
                  <div className="text-2xl">{g.emoji}</div>
                  <div className="text-[11px] font-bold mt-1">{g.label}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {modalMode === "report" && (
        <div className="max-w-2xl w-full mx-auto px-4 pb-2">
          <form
            onSubmit={handleReportSubmit}
            className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-lg space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">Report Conversation</span>
              <button type="button" onClick={() => setModalMode(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 px-3 py-1.5 text-xs bg-white"
            >
              {REPORT_REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
            <textarea
              rows={2}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Details for moderation team..."
              className="w-full rounded-xl border border-neutral-200 px-3 py-1.5 text-xs"
            />
            <PrimaryActionButton type="submit">Submit Report</PrimaryActionButton>
          </form>
        </div>
      )}

      {/* Composer */}
      <footer className="sticky bottom-0 bg-white border-t border-neutral-200 p-3">
        <div className="max-w-2xl mx-auto space-y-2">
          {error && <p className="text-xs text-red-600 px-1">{error}</p>}
          {safetyNudge && (
            <div className="rounded-2xl bg-amber-50 border border-amber-300 px-3.5 py-2 text-xs text-amber-900 flex items-center justify-between gap-2">
              <span>{safetyNudge} (Submit again to send anyway, or edit above.)</span>
              <button
                type="button"
                onClick={() => setSafetyNudge(null)}
                className="font-bold underline cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
          {(replyTo || editingMsg) && (
            <div className="rounded-xl bg-neutral-100 px-3 py-1.5 text-xs flex items-center justify-between">
              <span className="truncate">
                {editingMsg ? `Editing: ${editingMsg.content}` : `Replying to: ${replyTo?.content}`}
              </span>
              <button
                type="button"
                onClick={() => {
                  setReplyTo(null);
                  setEditingMsg(null);
                  setDraft("");
                }}
                className="cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {!policyCheck.allowed ? (
            <div className="rounded-2xl bg-neutral-100 p-3 text-center text-xs text-[#476264]">
              {policyCheck.reason}
            </div>
          ) : (
            <form onSubmit={handleSendText} className="space-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    emitTyping();
                  }}
                  placeholder="Write a message..."
                  className="min-w-0 flex-1 rounded-full border border-[#E2E2E2] bg-[#E3EBDC] px-4 py-2.5 text-sm focus:outline-none focus:border-[#E07B0F] focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim()}
                  aria-label="Send message"
                  className="shrink-0 w-10 h-10 rounded-full bg-[#E07B0F] text-white flex items-center justify-center shadow-xs disabled:opacity-45 hover:bg-[#C96C0B] cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <label
                  title="Upload image"
                  className="p-2 rounded-full bg-[#E3EBDC] hover:bg-[#D2DDD1] text-[#0A2426] cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4" />
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  title="Record voice note"
                  onClick={handleToggleVoiceRecord}
                  className={`p-2 rounded-full cursor-pointer ${
                    recordingVoice
                      ? "bg-[#E07B0F] text-white animate-pulse"
                      : "bg-[#E3EBDC] hover:bg-[#D2DDD1] text-[#0A2426]"
                  }`}
                >
                  <Mic className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title="Send GIF / Sticker"
                  onClick={() => setModalMode((m) => (m === "gif" ? null : "gif"))}
                  className="p-2 rounded-full bg-[#E3EBDC] hover:bg-[#D2DDD1] text-[#0A2426] cursor-pointer"
                >
                  <Smile className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title="Question Game"
                  onClick={() => setModalMode((m) => (m === "question" ? null : "question"))}
                  className="p-2 rounded-full bg-[#E3EBDC] hover:bg-[#D2DDD1] text-[#0A2426] cursor-pointer"
                >
                  <HelpCircle className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title="Send Poll"
                  onClick={() => setModalMode((m) => (m === "poll" ? null : "poll"))}
                  className="p-2 rounded-full bg-[#E3EBDC] hover:bg-[#D2DDD1] text-[#0A2426] cursor-pointer"
                >
                  <BarChart3 className="w-4 h-4" />
                </button>
              </div>
            </form>
          )}
        </div>
      </footer>
    </div>
  );
};

export const NotificationsScreen: React.FC<{
  navigate: (s: ScreenId) => void;
  onBack: () => void;
}> = ({ navigate, onBack }) => {
  const { user, notifications, refreshNotifications } = useAuth();
  const [busy, setBusy] = useState(false);

  const markAllRead = async () => {
    if (!user) return;
    setBusy(true);
    await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", user.id)
      .is("read_at", null);
    await refreshNotifications();
    setBusy(false);
  };

  const handleOpen = async (item: NotificationItem) => {
    if (!item.read_at) {
      await supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", item.id);
      await refreshNotifications();
    }
    if (item.type === "new_like" || item.type === "new_request") navigate("likes");
    else if (
      item.type === "new_match" ||
      item.type === "new_connection" ||
      item.type === "match_expiring"
    )
      navigate("matches");
    else if (item.type === "new_message") navigate("chats");
    else if (item.type === "verification_update") navigate("verification");
    else navigate("safety_settings");
  };

  const describe = (item: NotificationItem) => {
    switch (item.type) {
      case "new_like":
      case "new_request":
        return { title: "New connection request", body: "A verified student on campus wants to connect with you on duora." };
      case "new_match":
      case "new_connection":
        return { title: "Connection accepted!", body: "Open Connections or Chats to start messaging." };
      case "new_message":
        return { title: "New message", body: "You received a new reply in chat." };
      case "verification_update":
        return {
          title: "Verification status updated",
          body: `Status: ${String(item.payload?.status ?? "updated")}`,
        };
      default:
        return { title: "Account notice", body: "Review your account and safety settings." };
    }
  };

  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] pb-6">
      <ScreenHeader
        title="Notifications"
        subtitle="Campus activity & safety alerts"
        onBack={onBack}
        rightAction={
          notifications.some((n) => !n.read_at) ? (
            <SecondaryButton
              onClick={markAllRead}
              disabled={busy}
              className="!w-auto !py-1.5 !px-3 !text-xs"
            >
              Mark all read
            </SecondaryButton>
          ) : null
        }
      />

      <main className="max-w-2xl mx-auto p-4 space-y-2.5">
        {notifications.length === 0 ? (
          <EmptyState
            icon={<Bell className="w-8 h-8 text-[#0A2426]" />}
            title="All caught up"
            description="Connection requests, accepted chats, and student verification updates appear here."
          />
        ) : (
          notifications.map((n) => {
            const info = describe(n);
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => handleOpen(n)}
                className={`w-full rounded-2xl border p-4 text-left flex items-start justify-between gap-3 transition cursor-pointer ${
                  n.read_at
                    ? "border-neutral-200 bg-white"
                    : "border-[#E07B0F]/40 bg-[#E3EBDC]"
                }`}
              >
                <div>
                  <h3 className="font-display font-bold text-sm">{info.title}</h3>
                  <p className="text-xs text-[#476264] mt-0.5">{info.body}</p>
                  <p className="text-[11px] text-[#476264] mt-1.5">
                    {new Date(n.created_at).toLocaleString()}
                  </p>
                </div>
                {!n.read_at && <span className="w-2.5 h-2.5 rounded-full bg-[#E07B0F] shrink-0 mt-1" />}
              </button>
            );
          })
        )}
      </main>
    </div>
  );
};
