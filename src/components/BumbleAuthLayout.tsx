import React from "react";
import { ArrowLeft, ArrowRight, Eye, Lock } from "lucide-react";

interface BumbleAuthScreenProps {
  /** Optional 0-100 progress bar rendered at top edge (`ProgressBarComponent`) */
  progress?: number;
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightAction?: React.ReactNode;
  /** Left privacy hint in footer (`component_reg_footer.xml`) */
  footerHint?: string;
  footerHintIcon?: "eye" | "lock";
  /** Circular forward-arrow button (`reg_footer_button`) */
  onNext?: () => void;
  nextDisabled?: boolean;
  nextLoading?: boolean;
  nextType?: "button" | "submit";
  /** Optional alternative full-width footer override */
  customFooter?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Mirrors `rib_name_screen.xml`, `rib_bumble_birthday_screen.xml`, and `component_reg_footer.xml`:
 * thin top progress bar, clean back button, bold 28px single-question headline,
 * spacious canvas, and signature bottom-right circular forward arrow + privacy hint.
 */
export const BumbleAuthScreen: React.FC<BumbleAuthScreenProps> = ({
  progress,
  title,
  subtitle,
  onBack,
  rightAction,
  footerHint,
  footerHintIcon = "eye",
  onNext,
  nextDisabled = false,
  nextLoading = false,
  nextType = "button",
  customFooter,
  children,
}) => {
  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] flex flex-col">
      {/* Top thin progress track + navigation bar */}
      <div className="shrink-0 px-5 pt-3 pb-2 space-y-3">
        {typeof progress === "number" && (
          <div className="w-full h-1 rounded-full bg-[#D2DDD1] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#E07B0F] transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(4, progress))}%` }}
            />
          </div>
        )}

        <div className="flex items-center justify-between min-h-[36px]">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="p-2 -ml-2 rounded-full text-[#0E4F52] hover:bg-[#E3EBDC] transition cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          ) : (
            <span />
          )}
          {rightAction && <div>{rightAction}</div>}
        </div>
      </div>

      {/* Main spacious question area */}
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-6 pt-2 pb-6">
        <div className="space-y-2 mb-6">
          <h1 className="font-display font-extrabold text-[27px] leading-[1.15] tracking-tight text-[#0A2426]">
            {title}
          </h1>
          {subtitle && (
            <p className="text-[14px] leading-relaxed text-[#476264]">{subtitle}</p>
          )}
        </div>
        {children}
      </div>

      {/* Signature footer */}
      {(onNext || customFooter || footerHint) && (
        <div className="shrink-0 px-6 pt-3 pb-6 bg-gradient-to-t from-[#EEF3E8] via-[#EEF3E8] to-[#EEF3E8]/80">
          {customFooter ? (
            customFooter
          ) : (
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-xs text-[#476264] min-w-0">
                {footerHint && (
                  <>
                    {footerHintIcon === "lock" ? (
                      <Lock className="w-3.5 h-3.5 shrink-0 text-[#476264]" />
                    ) : (
                      <Eye className="w-3.5 h-3.5 shrink-0 text-[#476264]" />
                    )}
                    <span className="leading-snug">{footerHint}</span>
                  </>
                )}
              </div>

              {onNext && (
                <button
                  type={nextType}
                  onClick={nextType === "button" ? onNext : undefined}
                  disabled={nextDisabled || nextLoading}
                  aria-label={nextLoading ? "Working" : "Continue"}
                  className="shrink-0 w-12 h-12 rounded-full bg-[#E07B0F] text-white shadow-md flex items-center justify-center hover:bg-[#C96C0B] active:scale-95 transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  {nextLoading ? (
                    <span className="w-4 h-4 rounded-full border-2 border-white/25 border-t-white animate-spin" />
                  ) : (
                    <ArrowRight className="w-5 h-5 stroke-[2.4]" />
                  )}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const BumbleOptionRow: React.FC<{
  selected: boolean;
  label: string;
  description?: string;
  multi?: boolean;
  onClick: () => void;
}> = ({ selected, label, description, multi = false, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full text-left rounded-2xl px-4 py-3.5 border transition flex items-center justify-between gap-3 cursor-pointer ${
      selected
        ? "bg-[#E07B0F]/12 border-[#0E4F52] text-[#0A2426]"
        : "bg-white/80 border-[#D2DDD1] text-[#0A2426] hover:bg-white"
    }`}
  >
    <div className="min-w-0">
      <div className="font-display font-bold text-[15px]">{label}</div>
      {description && <div className="text-xs text-[#476264] mt-0.5">{description}</div>}
    </div>
    <span
      className={`shrink-0 w-5 h-5 ${multi ? "rounded-md" : "rounded-full"} border-2 flex items-center justify-center transition ${
        selected ? "border-[#0E4F52] bg-[#E07B0F]" : "border-[#9EB0AF] bg-white"
      }`}
    >
      {selected && <span className="w-2 h-2 rounded-full bg-white" />}
    </span>
  </button>
);

export function normalizeIndiaPhone(raw: string): string | null {
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  return digits.length === 10 ? `+91${digits}` : null;
}

export const IndiaPhoneInput: React.FC<{
  value: string;
  onChange: (digitsOnly: string) => void;
  autoFocus?: boolean;
  required?: boolean;
  placeholder?: string;
  compact?: boolean;
}> = ({
  value,
  onChange,
  autoFocus = false,
  required = false,
  placeholder = "98765 43210",
  compact = false,
}) => (
  <div className="flex items-center gap-2">
    <div
      aria-label="Country code India +91"
      className={`shrink-0 rounded-2xl border-2 border-[#EBEBEB] bg-[#F6F6F6] flex items-center gap-1.5 font-display font-bold text-[#141414] select-none ${
        compact ? "px-3 py-3 text-sm" : "px-3.5 py-3.5 text-base"
      }`}
    >
      <span aria-hidden="true">🇮🇳</span>
      <span>+91</span>
    </div>
    <input
      type="tel"
      inputMode="numeric"
      autoFocus={autoFocus}
      required={required}
      maxLength={10}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 10))}
      placeholder={placeholder}
      className={`min-w-0 flex-1 rounded-2xl border-2 border-[#EBEBEB] bg-[#F6F6F6] font-semibold tracking-wide focus:outline-none focus:border-[#FFC629] focus:bg-white ${
        compact ? "px-3.5 py-3 text-sm" : "px-4 py-3.5 text-lg"
      }`}
    />
  </div>
);
