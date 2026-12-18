import React, { useMemo, useState } from "react";
import {
  BookOpen,
  GraduationCap,
  Handshake,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import { DEPARTMENT_OPTIONS, LOOKING_FOR_OPTIONS } from "../lib/constants";
import { VerificationBadge } from "../components/DuoraUI";
import type { DiscoveryCandidate } from "../types/duora";

export const ForYouPicksView: React.FC<{
  candidates: DiscoveryCandidate[];
  onInspect: (c: DiscoveryCandidate) => void;
  onSave?: (c: DiscoveryCandidate) => Promise<void>;
  onSwipeCandidate: (c: DiscoveryCandidate, action: "like" | "pass") => Promise<void>;
}> = ({ candidates, onInspect, onSave, onSwipeCandidate }) => {
  const topPicks = useMemo(
    () =>
      [...candidates]
        .sort((a, b) => (b.shared_interests_count ?? 0) - (a.shared_interests_count ?? 0))
        .slice(0, 6),
    [candidates]
  );

  if (topPicks.length === 0) {
    return (
      <div className="w-full bg-white text-[#0A2426] rounded-3xl p-8 text-center border border-[#D2DDD1] shadow-xs">
        <Sparkles className="w-8 h-8 text-[#E07B0F] mx-auto mb-2" />
        <h3 className="font-display font-bold text-lg">No Picks Available Right Now</h3>
        <p className="text-xs text-[#476264] mt-1">
          Check back soon to discover more verified students with shared campus interests.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full space-y-4">
      <div className="rounded-2xl bg-white border border-[#D2DDD1] text-[#0A2426] px-4 py-3 text-xs flex items-center justify-between">
        <span className="font-semibold inline-flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-[#E07B0F]" />
          For You · Shared Campus Interests
        </span>
        <span className="rounded-full bg-[#0E4F52] text-white px-2.5 py-0.5 font-bold">
          {topPicks.length} students
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {topPicks.map((cand) => (
          <StudentMiniCard
            key={cand.id}
            cand={cand}
            onInspect={onInspect}
            onSave={onSave}
            onSwipeCandidate={onSwipeCandidate}
          />
        ))}
      </div>
    </div>
  );
};

export const DepartmentsView: React.FC<{
  candidates: DiscoveryCandidate[];
  onInspect: (c: DiscoveryCandidate) => void;
  onSave?: (c: DiscoveryCandidate) => Promise<void>;
  onSwipeCandidate: (c: DiscoveryCandidate, action: "like" | "pass") => Promise<void>;
}> = ({ candidates, onInspect, onSave, onSwipeCandidate }) => {
  const [selectedDept, setSelectedDept] = useState<string>("All");
  const [selectedTag, setSelectedTag] = useState<string>("All");

  const availableDepts = useMemo(() => {
    const set = new Set<string>(DEPARTMENT_OPTIONS);
    for (const c of candidates) {
      if (c.department) set.add(c.department);
    }
    return ["All", ...Array.from(set)];
  }, [candidates]);

  const filtered = useMemo(
    () =>
      candidates.filter((c) => {
        const deptOk = selectedDept === "All" || c.department === selectedDept;
        const tagOk =
          selectedTag === "All" || (c.looking_for ?? []).includes(selectedTag);
        return deptOk && tagOk;
      }),
    [candidates, selectedDept, selectedTag]
  );

  return (
    <div className="w-full space-y-4">
      <div className="rounded-2xl bg-white border border-[#D2DDD1] p-3.5 space-y-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {availableDepts.map((dept) => (
            <button
              key={dept}
              type="button"
              onClick={() => setSelectedDept(dept)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                selectedDept === dept
                  ? "bg-[#0E4F52] text-white border-[#0E4F52]"
                  : "bg-[#EEF3E8] text-[#0A2426] border-[#D2DDD1] hover:bg-[#E3EBDC]"
              }`}
            >
              {dept}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {["All", ...LOOKING_FOR_OPTIONS].map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setSelectedTag(tag)}
              className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                selectedTag === tag
                  ? "bg-[#E07B0F] text-white border-[#E07B0F]"
                  : "bg-white text-[#476264] border-[#D2DDD1]"
              }`}
            >
              {tag === "All" ? "All Interests" : tag}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="w-full bg-white text-[#0A2426] rounded-3xl p-8 text-center border border-[#D2DDD1] shadow-xs">
          <GraduationCap className="w-8 h-8 text-[#0E4F52] mx-auto mb-2" />
          <h3 className="font-display font-bold text-base">No students match this filter</h3>
          <p className="text-xs text-[#476264] mt-1">
            Try switching departments or clearing the Looking For filter.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filtered.map((cand) => (
            <StudentMiniCard
              key={cand.id}
              cand={cand}
              onInspect={onInspect}
              onSave={onSave}
              onSwipeCandidate={onSwipeCandidate}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const StudentMiniCard: React.FC<{
  cand: DiscoveryCandidate;
  onInspect: (c: DiscoveryCandidate) => void;
  onSave?: (c: DiscoveryCandidate) => Promise<void>;
  onSwipeCandidate: (c: DiscoveryCandidate, action: "like" | "pass") => Promise<void>;
}> = ({ cand, onInspect, onSave, onSwipeCandidate }) => (
  <div className="rounded-3xl bg-white text-[#0A2426] border border-[#D2DDD1] overflow-hidden shadow-xs flex flex-col">
    <button
      type="button"
      onClick={() => onInspect(cand)}
      className="relative aspect-[4/3] bg-[#E3EBDC] text-left cursor-pointer"
    >
      {cand.photos?.[0]?.public_url ? (
        <img
          src={cand.photos[0].public_url}
          alt={cand.display_name}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center font-display font-bold text-3xl text-[#0A2426]">
          {cand.display_name.slice(0, 1)}
        </div>
      )}
      {cand.student_verified && (
        <span className="absolute top-3 left-3 rounded-full bg-[#0E4F52] text-white px-2.5 py-0.5 text-[10px] font-bold">
          Verified Student
        </span>
      )}
    </button>

    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
      <div className="space-y-1">
        <div className="flex items-center gap-1.5">
          <h3 className="font-display font-bold text-base">{cand.display_name}</h3>
          <VerificationBadge status={cand.verification_status} compact />
        </div>
        {(cand.year_of_study || cand.department) && (
          <p className="text-xs text-[#476264] flex items-center gap-1">
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {[cand.year_of_study, cand.department].filter(Boolean).join(" · ")}
            </span>
          </p>
        )}
        {cand.looking_for && cand.looking_for.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-1">
            {cand.looking_for.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-[#EEF3E8] border border-[#D2DDD1] px-2 py-0.5 text-[10px] font-semibold text-[#0E4F52]"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => onSwipeCandidate(cand, "pass")}
          aria-label={`Pass ${cand.display_name}`}
          className="flex-1 rounded-full bg-transparent border border-[#0E4F52] text-[#0E4F52] py-2 flex items-center justify-center hover:bg-[#0E4F52]/10 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
        {onSave && (
          <button
            type="button"
            onClick={() => onSave(cand)}
            aria-label={`Save ${cand.display_name}`}
            className={`w-10 h-9 rounded-full border flex items-center justify-center cursor-pointer ${
              cand.is_saved
                ? "bg-[#0E4F52] border-[#0E4F52] text-[#E07B0F]"
                : "bg-white border-[#D2DDD1] text-[#0E4F52]"
            }`}
          >
            <Star className={`w-4 h-4 ${cand.is_saved ? "fill-current" : ""}`} />
          </button>
        )}
        <button
          type="button"
          onClick={() => onSwipeCandidate(cand, "like")}
          aria-label={`Send connection request to ${cand.display_name}`}
          className="flex-1 rounded-full bg-[#E07B0F] text-white py-2 flex items-center justify-center hover:bg-[#C96C0B] cursor-pointer"
        >
          <Handshake className="w-4 h-4" />
        </button>
      </div>
    </div>
  </div>
);
