import React from "react";
import { ArrowLeft, BadgeCheck, ShieldCheck } from "lucide-react";
import { DEPARTMENT_OPTIONS } from "../lib/constants";
import type { VerificationStatus } from "../types/duora";

export const DuoraLogo: React.FC<{ variant?: "light" | "honey" | "orange"; size?: "sm" | "md" | "lg" }> = ({
  variant = "light",
  size = "md",
}) => {
  const sizes = { sm: "text-lg", md: "text-xl", lg: "text-3xl" }[size];
  const isTealBg = variant === "honey" || variant === "orange";
  const textColor = isTealBg ? "text-white" : "text-[#0E4F52]";

  return (
    <div className="inline-flex items-center select-none">
      <span className={`font-display font-extrabold tracking-tight ${sizes} ${textColor}`}>
        duora
      </span>
    </div>
  );
};

export const ScreenHeader: React.FC<{
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightAction?: React.ReactNode;
  variant?: "white" | "honey" | "orange";
}> = ({ title, subtitle, onBack, rightAction, variant = "white" }) => {
  const isTeal = variant === "honey" || variant === "orange";
  return (
    <header
      className={`sticky top-0 z-20 flex items-center justify-between px-4 py-3 border-b ${
        isTeal
          ? "bg-[#0E4F52] text-white border-white/10"
          : "bg-[#EEF3E8] text-[#0A2426] border-[#D2DDD1]"
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Go back"
            className={`p-2 -ml-1 rounded-full transition cursor-pointer ${
              isTeal ? "hover:bg-white/10 text-white" : "hover:bg-[#E3EBDC] text-[#0E4F52]"
            }`}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        )}
        <div className="min-w-0">
          <h1 className="font-display font-extrabold text-[19px] leading-tight tracking-tight truncate">
            {title}
          </h1>
          {subtitle && (
            <p className={`text-xs truncate ${isTeal ? "text-white/80" : "text-[#476264]"}`}>
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {rightAction && <div className="shrink-0">{rightAction}</div>}
    </header>
  );
};

export const VerificationBadge: React.FC<{
  status: VerificationStatus;
  compact?: boolean;
  onMedia?: boolean;
}> = ({ status, compact = false, onMedia = false }) => {
  if (status !== "photo_verified" && status !== "id_verified") return null;
  const label = status === "id_verified" ? "ID Verified" : "Photo Verified";
  return (
    <span
      title={label}
      className={`inline-flex items-center gap-1 rounded-full font-bold ${
        compact
          ? onMedia
            ? "bg-white/95 text-[#1C7DFF] p-0.5 shadow-xs"
            : "bg-[#EEF6FF] text-[#1C7DFF] px-1.5 py-0.5 text-[11px]"
          : "bg-[#EEF3E8] text-[#0E4F52] border border-[#0E4F52]/25 px-2.5 py-0.5 text-[11px]"
      }`}
    >
      {status === "id_verified" ? (
        <ShieldCheck className="w-3.5 h-3.5 text-[#1C7DFF]" />
      ) : (
        <BadgeCheck className="w-4 h-4 text-[#1C7DFF]" />
      )}
      {!compact && <span>{label}</span>}
    </span>
  );
};

export const PrimaryActionButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }
> = ({ children, loading, className = "", disabled, ...rest }) => (
  <button
    {...rest}
    disabled={disabled || loading}
    className={`w-full min-h-[48px] rounded-full bg-[#E07B0F] text-white font-display font-bold py-3 px-6 text-[15px] tracking-tight shadow-xs hover:bg-[#C96C0B] active:scale-[0.98] transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${className}`}
  >
    {loading ? "Working..." : children}
  </button>
);

export const SecondaryButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({
  children,
  className = "",
  ...rest
}) => (
  <button
    {...rest}
    className={`w-full min-h-[46px] rounded-full bg-transparent text-[#0E4F52] border border-[#0E4F52] font-semibold py-2.5 px-6 text-sm hover:bg-[#0E4F52]/10 active:scale-[0.98] transition disabled:opacity-50 cursor-pointer ${className}`}
  >
    {children}
  </button>
);

export const LoadingState: React.FC<{ label?: string; onHoney?: boolean; onOrange?: boolean }> = ({
  label = "Loading...",
  onHoney = false,
  onOrange = false,
}) => {
  const isWarm = onHoney || onOrange;
  return (
    <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
      <div
        className={`w-9 h-9 rounded-full border-[3.5px] animate-spin mb-3.5 ${
          isWarm
            ? "border-white/25 border-t-[#E07B0F]"
            : "border-[#D2DDD1] border-t-[#E07B0F]"
        }`}
      />
      <p className={`text-sm font-medium ${isWarm ? "text-white/85" : "text-[#476264]"}`}>{label}</p>
    </div>
  );
};

export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  onOrange?: boolean;
}> = ({ icon, title, description, action }) => (
  <div className="rounded-[24px] p-7 text-center max-w-sm mx-auto bg-[#EEF3E8] border border-[#D2DDD1] shadow-xs">
    {icon && (
      <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E07B0F]/15 text-[#0E4F52]">
        {icon}
      </div>
    )}
    <h3 className="font-display font-bold text-lg text-[#0A2426] mb-1.5">{title}</h3>
    <p className="text-sm text-[#476264] leading-relaxed mb-5">{description}</p>
    {action}
  </div>
);

export const CUSTOM_DEPARTMENT_VALUE = "__custom__";

/** Shared department/course picker supporting MGU presets plus manual entry for unlisted courses. */
export const DepartmentInput: React.FC<{
  value: string;
  onChange: (value: string) => void;
  selectClassName?: string;
  inputClassName?: string;
}> = ({
  value,
  onChange,
  selectClassName = "w-full rounded-2xl border border-[#D2DDD1] px-3 py-2 text-sm bg-white",
  inputClassName = "w-full rounded-2xl border border-[#D2DDD1] px-3.5 py-2 text-sm bg-white mt-2",
}) => {
  const isPreset = (DEPARTMENT_OPTIONS as readonly string[]).includes(value);
  const [manualMode, setManualMode] = React.useState<boolean>(() => Boolean(value) && !isPreset);

  React.useEffect(() => {
    if (value && !(DEPARTMENT_OPTIONS as readonly string[]).includes(value)) {
      setManualMode(true);
    }
  }, [value]);

  const showManualInput = manualMode || !isPreset;

  return (
    <div>
      <select
        aria-label="Department"
        value={showManualInput ? CUSTOM_DEPARTMENT_VALUE : value}
        onChange={(e) => {
          const next = e.target.value;
          if (next === CUSTOM_DEPARTMENT_VALUE) {
            setManualMode(true);
            if (isPreset) onChange("");
          } else {
            setManualMode(false);
            onChange(next);
          }
        }}
        className={selectClassName}
      >
        {DEPARTMENT_OPTIONS.map((d) => (
          <option key={d} value={d}>
            {d}
          </option>
        ))}
        <option value={CUSTOM_DEPARTMENT_VALUE}>Other (type course manually)</option>
      </select>

      {showManualInput && (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type your department or course (e.g. BBA, BCA, B.Com)"
          aria-label="Custom department or course"
          className={inputClassName}
        />
      )}
    </div>
  );
};
