/** Security helpers for DUORA authentication, CAPTCHA defense, PIN hashing, and password hygiene. */

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: "Too weak" | "Fair" | "Good" | "Strong";
  valid: boolean;
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  let score = 0;
  if (password.length >= 8) score++;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password) || password.length >= 12) score++;

  const clamped = Math.min(4, score) as 0 | 1 | 2 | 3 | 4;
  const label =
    clamped <= 1 ? "Too weak" : clamped === 2 ? "Fair" : clamped === 3 ? "Good" : "Strong";
  return {
    score: clamped,
    label,
    valid: password.length >= 8 && clamped >= 2,
  };
}

export async function hashSecuritySecret(raw: string): Promise<string> {
  const normalized = `duora:sec:v1:${raw.trim()}`;
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  let h = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    h ^= normalized.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function generateCaptchaChallenge(): { code: string; svgDataUrl: string } {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 5; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  const letters = code
    .split("")
    .map((ch, idx) => {
      const x = 28 + idx * 34;
      const y = 38 + ((idx % 2 === 0 ? -4 : 5));
      const rot = (idx % 2 === 0 ? -12 : 11);
      return `<text x="${x}" y="${y}" transform="rotate(${rot} ${x} ${y})" font-family="monospace" font-size="26" font-weight="800" fill="#171717">${ch}</text>`;
    })
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="210" height="58" viewBox="0 0 210 58">
    <rect width="210" height="58" rx="12" fill="#FDFDFF"/>
    <path d="M8 20 Q70 5 202 32" stroke="#F42902" stroke-opacity="0.35" stroke-width="2" fill="none"/>
    <path d="M12 44 Q110 22 198 46" stroke="#777777" stroke-opacity="0.3" stroke-width="1.5" fill="none"/>
    ${letters}
  </svg>`;
  return {
    code,
    svgDataUrl: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`,
  };
}

export function detectWebAuthnSupport(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential !== "undefined";
}

const BIOMETRIC_HINT_KEY = "duora_biometric_hint";

export function saveBiometricHint(hint: { email: string; displayName: string; method: string } | null) {
  if (typeof localStorage === "undefined") return;
  if (!hint) localStorage.removeItem(BIOMETRIC_HINT_KEY);
  else localStorage.setItem(BIOMETRIC_HINT_KEY, JSON.stringify(hint));
}

export function readBiometricHint(): { email: string; displayName: string; method: string } | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(BIOMETRIC_HINT_KEY);
    return raw ? (JSON.parse(raw) as { email: string; displayName: string; method: string }) : null;
  } catch {
    return null;
  }
}
