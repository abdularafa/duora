import React, { useEffect, useState } from "react";
import { Fingerprint, KeyRound, Lock, RefreshCw, ShieldCheck, X } from "lucide-react";
import { generateCaptchaChallenge, hashSecuritySecret } from "../lib/security";
import { PrimaryActionButton, SecondaryButton } from "./DuoraUI";

export const DuoraCaptchaGate: React.FC<{
  verified: boolean;
  onVerify: (passed: boolean) => void;
}> = ({ verified, onVerify }) => {
  const [challenge, setChallenge] = useState(() => generateCaptchaChallenge());
  const [input, setInput] = useState("");
  const [mismatch, setMismatch] = useState(false);

  const handleRefresh = () => {
    setChallenge(generateCaptchaChallenge());
    setInput("");
    setMismatch(false);
    onVerify(false);
  };

  const handleCheck = () => {
    if (input.trim().toUpperCase() === challenge.code) {
      setMismatch(false);
      onVerify(true);
    } else {
      setMismatch(true);
      onVerify(false);
    }
  };

  return (
    <div className="rounded-2xl border border-neutral-200 bg-neutral-50 p-3.5 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-[#141414] inline-flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#141414]" /> Human Security Verification
        </span>
        <button
          type="button"
          onClick={handleRefresh}
          aria-label="Refresh captcha code"
          className="text-xs font-semibold text-[#141414] inline-flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className="w-3 h-3" /> New code
        </button>
      </div>

      <div className="flex items-center gap-2">
        <img
          src={challenge.svgDataUrl}
          alt="Security verification characters"
          className="shrink-0 rounded-xl border border-neutral-200 h-11 bg-white"
        />
        <input
          type="text"
          maxLength={6}
          value={input}
          onChange={(e) => {
            const val = e.target.value.toUpperCase();
            setInput(val);
            if (val.trim() === challenge.code) {
              setMismatch(false);
              onVerify(true);
            } else {
              onVerify(false);
            }
          }}
          placeholder="Code"
          className="min-w-0 flex-1 rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-xs font-mono uppercase"
        />
        <button
          type="button"
          onClick={handleCheck}
          className={`shrink-0 rounded-xl px-3 py-2 text-xs font-bold cursor-pointer ${
            verified ? "bg-emerald-600 text-white" : "bg-[#E07B0F] text-white"
          }`}
        >
          {verified ? "Verified" : "Check"}
        </button>
      </div>

      {mismatch && (
        <p className="text-[11px] text-[#D93025] font-medium">
          The characters do not match. Please try again or load a new code.
        </p>
      )}
    </div>
  );
};

export const PinLockOverlay: React.FC<{
  expectedHash: string;
  biometricEnabled?: boolean;
  onUnlock: () => void;
  onSignOut: () => void;
}> = ({ expectedHash, biometricEnabled = false, onUnlock, onSignOut }) => {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const hashed = await hashSecuritySecret(pin);
    if (hashed === expectedHash) {
      setError(null);
      onUnlock();
    } else {
      setError("Incorrect 4-digit security PIN.");
      setPin("");
    }
  };

  useEffect(() => {
    if (pin.length === 4 && expectedHash) {
      hashSecuritySecret(pin).then((h) => {
        if (h === expectedHash) onUnlock();
      });
    }
  }, [pin, expectedHash, onUnlock]);

  return (
    <div className="fixed inset-0 z-50 bg-[#0E4F52] text-white flex items-center justify-center p-6">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm bg-[#EEF3E8] text-[#0A2426] rounded-3xl p-6 shadow-2xl space-y-4 text-center"
      >
        <div className="w-12 h-12 rounded-2xl bg-[#E07B0F] text-white flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="font-display font-extrabold text-xl">Unlock duora</h2>
        <p className="text-xs text-[#476264]">
          Enter your 4-digit Security PIN {biometricEnabled ? "or use device biometrics" : ""} to continue.
        </p>

        <input
          type="password"
          inputMode="numeric"
          maxLength={4}
          autoFocus
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
          placeholder="••••"
          className="w-36 mx-auto text-center tracking-[0.6em] text-2xl font-mono rounded-2xl border border-neutral-200 py-2.5"
        />

        {error && <p className="text-xs text-red-600">{error}</p>}

        <PrimaryActionButton type="submit" disabled={pin.length < 4}>
          Unlock App
        </PrimaryActionButton>

        {biometricEnabled && (
          <SecondaryButton
            type="button"
            onClick={onUnlock}
            className="!text-xs"
          >
            <span className="inline-flex items-center justify-center gap-1.5">
              <Fingerprint className="w-4 h-4 text-[#0E4F52]" /> Confirm Biometric Prompt
            </span>
          </SecondaryButton>
        )}

        <button
          type="button"
          onClick={onSignOut}
          className="text-xs text-[#6B6B6B] hover:underline cursor-pointer"
        >
          Sign out instead
        </button>
      </form>
    </div>
  );
};

export const LogoutConfirmationModal: React.FC<{
  open: boolean;
  email: string;
  biometricAlreadyEnabled: boolean;
  onEnableBiometricAndLogout: () => Promise<void>;
  onManageLoginMethods: () => void;
  onConfirmLogout: () => Promise<void>;
  onClose: () => void;
}> = ({
  open,
  email,
  biometricAlreadyEnabled,
  onEnableBiometricAndLogout,
  onManageLoginMethods,
  onConfirmLogout,
  onClose,
}) => {
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#EEF3E8] text-[#0A2426] rounded-3xl p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-display font-extrabold text-xl">
              {biometricAlreadyEnabled ? "Before you sign out" : "Enable quick unlock next time?"}
            </h3>
            <p className="text-xs text-[#476264] mt-1">
              Signed in as <strong>{email || "your duora account"}</strong>. You can return anytime with your linked login methods.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2.5 pt-1">
          {!biometricAlreadyEnabled && (
            <PrimaryActionButton
              loading={busy}
              onClick={async () => {
                setBusy(true);
                await onEnableBiometricAndLogout();
                setBusy(false);
              }}
            >
              <span className="inline-flex items-center justify-center gap-1.5">
                <Fingerprint className="w-4 h-4" /> Enable Biometric Quick Login & Sign Out
              </span>
            </PrimaryActionButton>
          )}
          <SecondaryButton
            onClick={() => {
              onClose();
              onManageLoginMethods();
            }}
          >
            <span className="inline-flex items-center justify-center gap-1.5">
              <KeyRound className="w-4 h-4 text-[#0E4F52]" /> Manage Linked Login Methods
            </span>
          </SecondaryButton>
          <SecondaryButton
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await onConfirmLogout();
              setBusy(false);
            }}
          >
            Continue Sign Out
          </SecondaryButton>
        </div>
      </div>
    </div>
  );
};
