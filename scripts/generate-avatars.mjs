import fs from "node:fs";
import path from "node:path";

const outDir = path.resolve("public/avatars");
fs.mkdirSync(outDir, { recursive: true });

const PEOPLE = [
  { file: "alex.svg", name: "Alex", bg: "#171717", accent: "#CCFF00", skin: "#F2C6A0", hair: "#2C1D11", shirt: "#F42902" },
  { file: "maya.svg", name: "Maya", bg: "#2B193D", accent: "#CCFF00", skin: "#D99B78", hair: "#1B1412", shirt: "#F42902" },
  { file: "rohan.svg", name: "Rohan", bg: "#0F3D3E", accent: "#CCFF00", skin: "#C88A65", hair: "#181818", shirt: "#FDFDFF" },
  { file: "aisha.svg", name: "Aisha", bg: "#3B182F", accent: "#FDFDFF", skin: "#E0AC8B", hair: "#2A1B18", shirt: "#CCFF00" },
  { file: "kabir.svg", name: "Kabir", bg: "#1E293B", accent: "#F42902", skin: "#BA7B57", hair: "#141414", shirt: "#CCFF00" },
  { file: "neha.svg", name: "Neha", bg: "#4A1C17", accent: "#CCFF00", skin: "#D79874", hair: "#1E1614", shirt: "#FDFDFF" },
  { file: "vikram.svg", name: "Vikram", bg: "#1B3A2D", accent: "#CCFF00", skin: "#B87A56", hair: "#1A1A1A", shirt: "#F42902" },
  { file: "tara.svg", name: "Tara", bg: "#2C2340", accent: "#F42902", skin: "#ECC1A1", hair: "#3B2417", shirt: "#CCFF00" },
  { file: "dev.svg", name: "Dev", bg: "#262626", accent: "#CCFF00", skin: "#C98D68", hair: "#171717", shirt: "#FDFDFF" },
];

for (const p of PEOPLE) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800">
  <rect width="600" height="800" fill="${p.bg}"/>
  <circle cx="510" cy="110" r="140" fill="${p.accent}" fill-opacity="0.18"/>
  <circle cx="90" cy="680" r="180" fill="#F42902" fill-opacity="0.16"/>
  <ellipse cx="300" cy="760" rx="220" ry="210" fill="${p.shirt}"/>
  <rect x="262" y="455" width="76" height="90" rx="34" fill="${p.skin}"/>
  <path d="M185 330 C185 185 415 185 415 330 L415 410 C415 450 385 480 350 480 L250 480 C215 480 185 450 185 410 Z" fill="${p.hair}"/>
  <ellipse cx="300" cy="345" rx="108" ry="128" fill="${p.skin}"/>
  <path d="M190 315 C205 220 395 215 410 315 C370 275 240 275 190 315 Z" fill="${p.hair}"/>
  <circle cx="258" cy="342" r="9" fill="#171717"/>
  <circle cx="342" cy="342" r="9" fill="#171717"/>
  <path d="M268 398 Q300 422 332 398" fill="none" stroke="#171717" stroke-width="7" stroke-linecap="round"/>
</svg>`;
  fs.writeFileSync(path.join(outDir, p.file), svg, "utf8");
}

console.log(`Generated ${PEOPLE.length} avatars in ${outDir}`);
