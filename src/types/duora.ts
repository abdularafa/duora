export type DiscoveryMode = "date" | "bff" | "bizz";
export type IdentityVerificationState =
  | "not_started"
  | "id_uploaded"
  | "processing"
  | "face_verification_pending"
  | "automatic_verification_passed"
  | "manual_review"
  | "retry_required"
  | "approved"
  | "rejected";
export type VerificationStatus = "unverified" | "pending" | "photo_verified" | "id_verified" | "rejected";
export type AccountStatus = "active" | "snoozed" | "suspended" | "pending_deletion" | "deleted";
export type MatchStatus = "awaiting_first_move" | "awaiting_reply" | "active" | "expired" | "unmatched";
export type SubscriptionPlanCode = "free" | "boost" | "premium" | "premium_plus" | "spotlight";
export type ReportReason =
  | "stolen_photo"
  | "rude_or_abusive"
  | "scammer"
  | "spam"
  | "inappropriate_content"
  | "underage"
  | "other";

export type ScreenId =
  | "splash"
  | "welcome"
  | "register"
  | "login"
  | "age_verification"
  | "onboarding"
  | "id_upload"
  | "face_verification"
  | "ocr_processing"
  | "profile_confirmation"
  | "profile_photo_setup"
  | "interest_selection"
  | "photo_upload"
  | "verification_status"
  | "profile_completion"
  | "discover"
  | "profile_details"
  | "likes"
  | "match_celebration"
  | "global_chat"
  | "chats"
  | "chat_thread"
  | "notifications"
  | "profile"
  | "edit_profile"
  | "discovery_settings"
  | "safety_settings"
  | "verification"
  | "subscription"
  | "payment_status"
  | "help_support"
  | "security_center"
  | "account_deletion"
  | "admin_dashboard";

export interface PromptEntry {
  question: string;
  answer: string;
}

export interface WorkEntry {
  title: string;
  company: string;
  school?: string;
}

export interface OpeningMoveConfig {
  enabled: boolean;
  question: string;
  type: "text" | "image";
  image_url?: string;
}

export interface ProfilePhoto {
  id: string;
  user_id?: string;
  storage_path?: string;
  public_url: string;
  position: number;
  is_primary: boolean;
  moderation_status?: "pending" | "approved" | "rejected";
}

export interface InterestItem {
  id: string;
  name: string;
  category: string;
  icon: string;
  is_favorite?: boolean;
  caption?: string;
  is_shared?: boolean;
}

export interface Profile {
  id: string;
  display_name: string;
  date_of_birth: string;
  bio: string;
  gender: string;
  pronouns: string;
  show_gender: boolean;
  occupation: string;
  education: string;
  height_cm: number | null;
  exercise: string;
  drinking: string;
  smoking: string;
  cannabis: string;
  politics: string;
  religion: string;
  family_plans: string;
  star_sign: string;
  languages: string[];
  prompts: PromptEntry[];
  opening_move: OpeningMoveConfig;
  opening_moves?: OpeningMoveConfig[];
  work_history?: WorkEntry[];
  hometown?: string;
  ethnicity?: string;
  best_photo_enabled?: boolean;
  spotify_artists?: string[];
  student_verified?: boolean;
  student_school?: string;
  year_of_study?: string;
  department?: string;
  looking_for?: string[];
  college_email?: string;
  full_name?: string | null;
  admission_number_display?: string | null;
  admission_number_normalized?: string | null;
  id_validity_start?: string | null;
  id_validity_end?: string | null;
  hobbies?: string[];
  preferred_activities?: string[];
  identity_verification_state?: IdentityVerificationState;
  biometric_consent_at?: string | null;
  location: string;
  city_display: string;
  travel_city: string;
  travel_expires_at: string | null;
  verification_status: VerificationStatus;
  account_status: AccountStatus;
  active_mode: DiscoveryMode;
  onboarding_completed: boolean;
  spotlight_expires_at: string | null;
  last_active_at: string;
  created_at: string;
  updated_at: string;
}

export interface DiscoveryCandidate {
  id: string;
  display_name: string;
  age: number;
  bio: string;
  gender: string;
  pronouns: string;
  show_gender: boolean;
  occupation: string;
  education: string;
  height_cm: number | null;
  exercise: string;
  drinking: string;
  smoking: string;
  cannabis: string;
  politics: string;
  religion: string;
  family_plans: string;
  star_sign: string;
  languages: string[];
  prompts: PromptEntry[];
  opening_move: OpeningMoveConfig;
  opening_moves?: OpeningMoveConfig[];
  hometown?: string;
  spotify_artists?: string[];
  student_verified?: boolean;
  student_school?: string;
  year_of_study?: string;
  department?: string;
  looking_for?: string[];
  is_saved?: boolean;
  city_display?: string;
  is_traveling?: boolean;
  verification_status: VerificationStatus;
  active_mode?: DiscoveryMode;
  is_spotlight?: boolean;
  distance_km?: number | null;
  photos: ProfilePhoto[];
  interests: InterestItem[];
  shared_interests_count: number;
  compatibility_score?: number;
  liked_me: boolean;
}

export interface Preferences {
  user_id: string;
  min_age: number;
  max_age: number;
  age_dealbreaker: boolean;
  max_distance: number;
  distance_dealbreaker: boolean;
  gender_preferences: string[];
  relationship_intentions: string[];
  verified_only: boolean;
  advanced_filters: Record<string, string | string[] | number | boolean | null>;
}

export interface UserSettings {
  user_id: string;
  notification_preferences: {
    new_likes: boolean;
    new_matches: boolean;
    new_messages: boolean;
    match_expiring: boolean;
    push_enabled: boolean;
    email_enabled: boolean;
  };
  privacy_settings: {
    incognito: boolean;
    snooze_until: string | null;
    snooze_status: string;
    hide_name_initial: boolean;
    show_distance: boolean;
    show_online_status: boolean;
    biometric_enabled?: boolean;
    require_pin_on_launch?: boolean;
    pin_hash?: string;
    consent_analytics?: boolean;
    consent_location?: boolean;
  };
  discovery_visibility: boolean;
}

export interface SubscriptionPlan {
  code: SubscriptionPlanCode;
  name: string;
  description: string;
  price_cents: number;
  currency: string;
  billing_interval: string;
  features: string[];
  is_active: boolean;
  sort_order: number;
}

export interface Subscription {
  id: string;
  user_id: string;
  plan: SubscriptionPlanCode;
  status: "active" | "cancelled" | "expired" | "past_due";
  provider: string;
  provider_transaction_id: string | null;
  amount_cents: number;
  currency: string;
  started_at: string;
  expires_at: string | null;
  created_at: string;
}

export interface MatchRecord {
  id: string;
  user1_id: string;
  user2_id: string;
  status: MatchStatus;
  first_mover_id: string | null;
  matched_via: "swipe" | "superswipe" | "compliment" | "instant_qr" | "rematch" | "request" | "qr";
  extended_count: number;
  created_at: string;
  expires_at: string | null;
  peer?: {
    id: string;
    display_name: string;
    age?: number;
    city_display?: string;
    year_of_study?: string;
    department?: string;
    student_school?: string;
    verification_status: VerificationStatus;
    opening_move: OpeningMoveConfig;
    photo_url: string | null;
  };
  conversation?: {
    id: string;
    status: string;
    first_message_at: string | null;
    first_reply_at: string | null;
    last_message_at: string | null;
    unread_count?: number;
    last_message?: string;
  };
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  message_type: "text" | "image" | "gif" | "voice" | "question_game" | "poll" | "share_date" | "system";
  metadata: Record<string, unknown>;
  created_at: string;
  delivered_at: string;
  read_at: string | null;
  edited_at: string | null;
  deleted_at: string | null;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  type:
    | "new_like"
    | "new_request"
    | "new_match"
    | "new_connection"
    | "new_message"
    | "match_expiring"
    | "match_expired"
    | "verification_update"
    | "subscription_update"
    | "moderation_notice"
    | "global_reply"
    | "global_mention"
    | "global_pinned"
    | "global_announcement";
  payload: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}

export interface IncomingLikeItem {
  like_id: string;
  sender_id?: string;
  display_name?: string;
  age?: number;
  city_display?: string;
  year_of_study?: string;
  department?: string;
  student_school?: string;
  student_verified?: boolean;
  looking_for?: string[];
  bio?: string;
  verification_status?: VerificationStatus;
  like_type: "like" | "superswipe" | "compliment";
  compliment_text?: string;
  target_section?: string;
  has_compliment?: boolean;
  blurred?: boolean;
  photo_url?: string | null;
  created_at: string;
}

export interface LikesSentItem {
  like_id: string;
  receiver_id: string;
  display_name: string;
  age?: number;
  city_display?: string;
  year_of_study?: string;
  department?: string;
  student_school?: string;
  student_verified?: boolean;
  looking_for?: string[];
  verification_status: VerificationStatus;
  like_type: "like" | "superswipe" | "compliment";
  compliment_text?: string;
  photo_url?: string | null;
  created_at: string;
}

export interface ProfileInsights {
  likes_received: number;
  compliments_received: number;
  likes_sent: number;
  total_matches: number;
  active_conversations: number;
  photo_count: number;
  interest_count: number;
}

export interface BffPlan {
  id: string;
  creator_id: string;
  title: string;
  description: string;
  category: string;
  city_display: string;
  scheduled_for: string;
  max_attendees: number;
  status: "open" | "cancelled" | "completed";
  created_at: string;
  rsvp_count?: number;
  joined?: boolean;
}

export interface UniversityDepartment {
  id: string;
  university_id: string;
  university_name: string;
  department_name: string;
  aliases: string[];
  is_active: boolean;
  created_at: string;
}

export interface TemplateFieldRule {
  labels: string[];
  regex?: string;
  region?: { x: number; y: number; w: number; h: number };
}

export interface IdCardTemplateMapping {
  photo_box?: { x: number; y: number; w: number; h: number };
  university_aliases?: string[];
  university_keywords?: string[];
  department_keywords?: string[];
  fields: {
    full_name?: TemplateFieldRule;
    admission_number?: TemplateFieldRule;
    department?: TemplateFieldRule;
    date_of_birth?: TemplateFieldRule;
    id_validity_period?: TemplateFieldRule;
  };
}

export interface IdCardTemplate {
  template_id: string;
  university_id: string;
  department_id?: string | null;
  department_name: string;
  template_version: number;
  field_mapping: IdCardTemplateMapping;
  active_status: boolean;
  created_by?: string | null;
  approved_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExtractedMguFields {
  full_name: string;
  university_name: string;
  admission_number: string;
  department: string;
  date_of_birth: string;
  id_validity_period: string;
  raw_text?: string;
}

export interface StudentVerification {
  id: string;
  user_id: string;
  state: IdentityVerificationState;
  id_front_path: string | null;
  id_back_path: string | null;
  selfie_path: string | null;
  template_id: string | null;
  template_matched: boolean;
  extracted_fields: Partial<ExtractedMguFields>;
  confirmed_fields: Partial<ExtractedMguFields>;
  ocr_confidence: number | null;
  ocr_warnings: string[];
  face_result: "pending" | "passed" | "failed" | "uncertain" | "manual_review_required";
  face_confidence: number | null;
  liveness_passed: boolean;
  liveness_challenges: string[];
  verification_method: string;
  retry_count: number;
  failure_reason: string | null;
  consent_accepted_at: string | null;
  admin_decision: "approved" | "rejected" | "retry_required" | null;
  admin_notes: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  evidence_expires_at: string | null;
  evidence_deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface VerificationAuditLog {
  id: string;
  actor_id: string | null;
  student_user_id: string;
  verification_id: string | null;
  event_type: string;
  previous_state: string | null;
  next_state: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface GlobalReactionSummary {
  emoji: string;
  count: number;
  reacted_by_me: boolean;
}

export interface GlobalMessageItem {
  id: string;
  user_id: string;
  message_text: string;
  parent_message_id: string | null;
  image_path: string | null;
  created_at: string;
  expires_at: string;
  is_admin_announcement: boolean;
  is_pinned: boolean;
  author: {
    id: string;
    display_name: string;
    avatar_url: string | null;
    is_admin: boolean;
  };
  parent_preview: {
    id: string;
    author_name: string;
    message_text: string;
    available: boolean;
  } | null;
  reactions: GlobalReactionSummary[];
}

export interface GlobalPinnedItem {
  pinned_id: string;
  message_id: string;
  admin_id: string;
  pinned_at: string;
  display_order: number;
  message_text: string;
  image_path: string | null;
  created_at: string;
  expires_at: string;
  author_name: string;
  author_avatar: string | null;
}

export interface GlobalMuteStatus {
  id: string;
  reason: string;
  expires_at: string;
}

export interface GlobalBanStatus {
  banned: boolean;
  ban_type: "temporary" | "permanent";
  reason: string;
  expires_at: string | null;
}

export interface GlobalNotificationPreferences {
  replies_enabled: boolean;
  mentions_enabled: boolean;
  pinned_announcements_enabled: boolean;
  admin_announcements_enabled: boolean;
}
