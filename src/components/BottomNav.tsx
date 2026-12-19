import React from "react";
import { Globe, Layers, MessageCircle, User, UserPlus } from "lucide-react";
import type { ScreenId } from "../types/duora";

interface BottomNavProps {
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
  likesCount?: number;
  unreadChats?: number;
}

const TABS: { id: ScreenId; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: "discover", label: "Discover", icon: Layers },
  { id: "likes", label: "Requests", icon: UserPlus },
  { id: "global_chat", label: "Global Chat", icon: Globe },
  { id: "chats", label: "Chats", icon: MessageCircle },
  { id: "profile", label: "Profile", icon: User },
];

/**
 * Mirrors Bumble `main_app_activity.xml` / `component_bumble_tab_bar_item.xml`:
 * crisp 5-tab bar (`tabbar_height`: 52-60dp, 24dp icons, 10-11px labels, dot badge)
 * inside the centered mobile app container.
 */
export const BottomNav: React.FC<BottomNavProps> = ({
  activeScreen,
  onNavigate,
  likesCount = 0,
  unreadChats = 0,
}) => {
  return (
    <nav
      aria-label="Primary Navigation"
      className="shrink-0 z-30 h-[62px] bg-[#EEF3E8] border-t border-[#D2DDD1] px-2 flex items-center justify-around select-none"
    >
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const active = activeScreen === tab.id;
        const badge =
          tab.id === "likes" ? likesCount : tab.id === "chats" ? unreadChats : 0;

        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onNavigate(tab.id)}
            aria-label={tab.label}
            aria-current={active ? "page" : undefined}
            className={`relative flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 transition cursor-pointer ${
              active ? "text-[#0E4F52]" : "text-[#476264] hover:text-[#0E4F52]"
            }`}
          >
            <span
              className={`relative inline-flex items-center justify-center rounded-full px-3 py-1 transition-all ${
                active ? "bg-[#0E4F52]/12 scale-105" : ""
              }`}
            >
              <Icon className={`w-[22px] h-[22px] ${active ? "stroke-[2.4] text-[#0E4F52]" : "stroke-[1.9]"}`} />
              {badge > 0 && (
                <span className="absolute -top-0.5 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#E07B0F] text-white border border-[#EEF3E8] text-[9.5px] font-extrabold flex items-center justify-center shadow-2xs">
                  {badge > 9 ? "9+" : badge}
                </span>
              )}
            </span>
            <span
              className={`text-[10.5px] leading-tight tracking-tight ${
                active ? "font-bold text-[#0E4F52]" : "font-medium text-[#476264]"
              }`}
            >
              {tab.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
};
