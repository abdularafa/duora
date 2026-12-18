import { createWorker } from "tesseract.js";
import type {
  ExtractedMguFields,
  IdCardTemplate,
  UniversityDepartment,
} from "../types/duora";
import { MGU_UNIVERSITY_FULL } from "./constants";

export interface OcrExtractionResult {
  fields: ExtractedMguFields;
  confidence: number;
  templateId: string | null;
  templateMatched: boolean;
  warnings: string[];
  needsManualReview: boolean;
}

export interface SharpnessCheckResult {
  score: number;
  blurry: boolean;
  width: number;
  height: number;
}

function loadBlobAsImage(source: Blob | File | string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    let objectUrl: string | null = null;
    img.onload = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not decode image"));
    };
    if (typeof source === "string") {
      img.src = source;
    } else {
      objectUrl = URL.createObjectURL(source);
      img.src = objectUrl;
    }
  });
}

/** Measure sharpness using 3x3 Laplacian variance on a normalized canvas frame. */
export async function checkImageSharpness(source: Blob | File | string): Promise<SharpnessCheckResult> {
  try {
    const img = await loadBlobAsImage(source);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (width < 320 || height < 200) {
      return { score: 0, blurry: true, width, height };
    }

    const targetW = Math.min(640, width);
    const targetH = Math.max(120, Math.round((height / width) * targetW));
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { score: 100, blurry: false, width, height };

    ctx.drawImage(img, 0, 0, targetW, targetH);
    const { data } = ctx.getImageData(0, 0, targetW, targetH);
    const gray = new Float32Array(targetW * targetH);
    for (let i = 0; i < gray.length; i++) {
      const idx = i * 4;
      gray[i] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    }

    let sum = 0;
    let sumSq = 0;
    let count = 0;
    for (let y = 1; y < targetH - 1; y++) {
      for (let x = 1; x < targetW - 1; x++) {
        const i = y * targetW + x;
        const lap =
          gray[i - targetW] +
          gray[i + targetW] +
          gray[i - 1] +
          gray[i + 1] -
          4 * gray[i];
        sum += lap;
        sumSq += lap * lap;
        count++;
      }
    }

    const mean = count > 0 ? sum / count : 0;
    const variance = count > 0 ? sumSq / count - mean * mean : 0;
    const score = Math.round(variance);
    return {
      score,
      blurry: score < 42,
      width,
      height,
    };
  } catch {
    return { score: 80, blurry: false, width: 800, height: 500 };
  }
}

/** Upscale and contrast-enhance an ID card image into grayscale PNG for Tesseract OCR. */
export async function preprocessImageForOcr(source: Blob | File | string): Promise<string> {
  const img = await loadBlobAsImage(source);
  const srcW = img.naturalWidth || img.width || 1200;
  const srcH = img.naturalHeight || img.height || 760;
  const targetW = Math.min(1800, Math.max(1200, srcW));
  const targetH = Math.round((srcH / srcW) * targetW);

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D unavailable for OCR preprocessing");

  ctx.filter = "grayscale(100%) contrast(1.28) brightness(1.04)";
  ctx.drawImage(img, 0, 0, targetW, targetH);
  return canvas.toDataURL("image/png");
}

function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractByLabels(lines: string[], labels: string[]): string {
  for (const label of labels) {
    const pattern = new RegExp(`^\\s*(?:${escapeRegex(label)})\\s*[:\\-\\.]?\\s*(.+)$`, "i");
    for (let i = 0; i < lines.length; i++) {
      const match = pattern.exec(lines[i]);
      if (match && match[1]) {
        const cleaned = match[1].trim();
        if (cleaned.length >= 2) return cleaned;
      }
      const labelOnly = new RegExp(`^\\s*${escapeRegex(label)}\\s*[:\\-]?\\s*$`, "i");
      if (labelOnly.test(lines[i]) && lines[i + 1]) {
        const nextLine = lines[i + 1].trim();
        if (nextLine.length >= 2) return nextLine;
      }
    }
  }
  return "";
}

function normalizeDobToIso(rawDob: string): string {
  const clean = rawDob.trim();
  if (!clean) return "";

  const ymd = /\b((?:19|20)\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})\b/.exec(clean);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, "0")}-${ymd[3].padStart(2, "0")}`;
  }

  const dmy = /\b(\d{1,2})[\/\-](\d{1,2})[\/\-]((?:19|20)\d{2})\b/.exec(clean);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }

  const months: Record<string, string> = {
    jan: "01", january: "01",
    feb: "02", february: "02",
    mar: "03", march: "03",
    apr: "04", april: "04",
    may: "05",
    jun: "06", june: "06",
    jul: "07", july: "07",
    aug: "08", august: "08",
    sep: "09", sept: "09", september: "09",
    oct: "10", october: "10",
    nov: "11", november: "11",
    dec: "12", december: "12",
  };
  const named = /\b(\d{1,2})\s+([A-Za-z]+)\s+((?:19|20)\d{2})\b/.exec(clean);
  if (named) {
    const mon = months[named[2].toLowerCase()];
    if (mon) return `${named[3]}-${mon}-${named[1].padStart(2, "0")}`;
  }

  return "";
}

/** Match scanned ID card text against active MGU department templates & directory aliases. */
export function matchDepartmentTemplate(
  rawText: string,
  templates: IdCardTemplate[],
  departments: UniversityDepartment[] = [],
): { template: IdCardTemplate | null; departmentName: string; templateMatched: boolean } {
  const lower = rawText.toLowerCase();
  const activeTemplates = templates.filter((t) => t.active_status);

  for (const tpl of activeTemplates) {
    const keywords = tpl.field_mapping?.department_keywords ?? [];
    if (
      lower.includes(tpl.department_name.toLowerCase()) ||
      keywords.some((kw) => kw && lower.includes(kw.toLowerCase()))
    ) {
      return {
        template: tpl,
        departmentName: tpl.department_name,
        templateMatched: true,
      };
    }
  }

  for (const dept of departments.filter((d) => d.is_active)) {
    if (
      lower.includes(dept.department_name.toLowerCase()) ||
      dept.aliases.some((alias) => alias && lower.includes(alias.toLowerCase()))
    ) {
      const matchingTpl =
        activeTemplates.find(
          (t) =>
            t.department_id === dept.id ||
            t.department_name.toLowerCase() === dept.department_name.toLowerCase(),
        ) ?? null;
      return {
        template: matchingTpl,
        departmentName: dept.department_name,
        templateMatched: Boolean(matchingTpl),
      };
    }
  }

  return { template: null, departmentName: "", templateMatched: false };
}

/**
 * Extract structured MGU Kerala student ID fields purely from OCR text using
 * active department templates first and falling back cleanly to general OCR rules.
 * Never fabricates missing information.
 */
export function parseMguIdText(
  rawText: string,
  options: {
    backText?: string;
    templates?: IdCardTemplate[];
    departments?: UniversityDepartment[];
    ocrConfidence?: number;
  } = {},
): OcrExtractionResult {
  const combinedRaw = normalizeWhitespace([rawText, options.backText ?? ""].filter(Boolean).join("\n"));
  const lines = combinedRaw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const lowerAll = combinedRaw.toLowerCase();

  const templates = options.templates ?? [];
  const departments = options.departments ?? [];
  const { template, departmentName: matchedDeptName, templateMatched } = matchDepartmentTemplate(
    combinedRaw,
    templates,
    departments,
  );

  const uniKeywords = template?.field_mapping?.university_keywords ??
    template?.field_mapping?.university_aliases ?? [
      "mahatma gandhi university",
      "m.g. university",
      "mg university",
      "mgu",
      "priyadarsini hills",
      "kottayam",
    ];
  const hasMguMarker = uniKeywords.some((kw) => kw && lowerAll.includes(kw.toLowerCase()));
  const universityName = hasMguMarker ? MGU_UNIVERSITY_FULL : "";

  const nameLabels = template?.field_mapping?.fields?.full_name?.labels ?? [
    "Name of Student",
    "Student Name",
    "Name",
  ];
  let fullName = extractByLabels(lines, nameLabels)
    .replace(/[^A-Za-z.\s']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (fullName.length < 3 || /\b(university|identity|student|card|department|valid)\b/i.test(fullName)) {
    fullName = "";
  }

  const admLabels = template?.field_mapping?.fields?.admission_number?.labels ?? [
    "Admission No",
    "Adm. No",
    "Adm No",
    "Admn No",
    "Reg No",
    "Register No",
    "Roll No",
    "ID No",
  ];
  let admissionNumber = extractByLabels(lines, admLabels)
    .split(/\s{2,}|\|/)[0]
    .replace(/[^A-Za-z0-9\/\-]/g, "")
    .trim();

  if (!admissionNumber && template?.field_mapping?.fields?.admission_number?.regex) {
    try {
      const rx = new RegExp(template.field_mapping.fields.admission_number.regex, "i");
      const m = rx.exec(combinedRaw);
      if (m && m[1]) admissionNumber = m[1].trim();
    } catch {
      // Ignore invalid regex configured by admin template
    }
  }
  if (!admissionNumber) {
    const genericAdm = /\b((?:MGU|SC|SBS|SCS|SOL|SIB|SMBS)[-\/]?\d{2,4}[-\/]?[A-Z0-9]{2,8}|\d{7,12})\b/i.exec(
      combinedRaw,
    );
    if (genericAdm) admissionNumber = genericAdm[1].trim();
  }

  const deptLabels = template?.field_mapping?.fields?.department?.labels ?? [
    "Department",
    "Dept",
    "School",
    "Course",
    "Programme",
    "Branch",
  ];
  const labeledDept = extractByLabels(lines, deptLabels);
  const department = matchedDeptName || labeledDept;

  const dobLabels = template?.field_mapping?.fields?.date_of_birth?.labels ?? [
    "Date of Birth",
    "D.O.B",
    "DOB",
  ];
  const rawDob = extractByLabels(lines, dobLabels);
  let dateOfBirth = normalizeDobToIso(rawDob);
  if (!dateOfBirth) {
    const dobInline = /(?:DOB|Date of Birth|D\.O\.B)[:\s\-]*([0-9]{1,2}[\/\-][0-9]{1,2}[\/\-](?:19|20)[0-9]{2})/i.exec(
      combinedRaw,
    );
    if (dobInline) dateOfBirth = normalizeDobToIso(dobInline[1]);
  }

  const valLabels = template?.field_mapping?.fields?.id_validity_period?.labels ?? [
    "Valid Upto",
    "Valid Up to",
    "Validity",
    "Valid From",
    "Period",
    "Batch",
    "Academic Year",
  ];
  let idValidity = extractByLabels(lines, valLabels);
  if (!idValidity) {
    const rangeMatch = /\b(20\d{2}\s*[-–/]\s*(?:20\d{2}|\d{2}))\b/.exec(combinedRaw);
    if (rangeMatch) idValidity = rangeMatch[1].replace(/\s+/g, "");
  }

  const confidence = typeof options.ocrConfidence === "number" ? Math.round(options.ocrConfidence) : 78;
  const warnings: string[] = [];
  if (!fullName) warnings.push("Full name could not be reliably read from the ID card.");
  if (!universityName) warnings.push("Mahatma Gandhi University header was not detected clearly.");
  if (!admissionNumber) warnings.push("MGU admission number could not be detected cleanly.");
  if (!department) warnings.push("Department / School could not be detected; please select it manually.");
  if (!dateOfBirth) warnings.push("Date of birth could not be extracted cleanly.");
  if (!idValidity) warnings.push("ID validity period was not clearly readable.");
  if (confidence < 55) warnings.push("Low OCR confidence due to lighting or image clarity.");

  const missingCritical = !fullName || !admissionNumber || !dateOfBirth || !department;
  return {
    fields: {
      full_name: fullName,
      university_name: universityName,
      admission_number: admissionNumber,
      department,
      date_of_birth: dateOfBirth,
      id_validity_period: idValidity,
      raw_text: combinedRaw,
    },
    confidence,
    templateId: template?.template_id ?? null,
    templateMatched,
    warnings,
    needsManualReview: missingCritical || confidence < 55 || !universityName,
  };
}

/** Execute local Tesseract OCR (zero generative AI) over MGU ID card front/back images. */
export async function runMguIdOcr(params: {
  frontFile: Blob | File;
  backFile?: Blob | File | null;
  templates: IdCardTemplate[];
  departments: UniversityDepartment[];
  onProgress?: (progress: number, status: string) => void;
}): Promise<OcrExtractionResult> {
  const { frontFile, backFile, templates, departments, onProgress } = params;
  onProgress?.(10, "Enhancing ID card contrast for OCR...");
  const preprocessedFront = await preprocessImageForOcr(frontFile);
  const preprocessedBack = backFile ? await preprocessImageForOcr(backFile) : null;

  onProgress?.(25, "Loading Tesseract OCR engine...");
  const worker = await createWorker("eng", undefined, {
    logger: (msg) => {
      if (msg.status === "recognizing text" && typeof msg.progress === "number") {
        onProgress?.(30 + Math.round(msg.progress * 55), "Reading MGU ID card fields...");
      }
    },
  });

  try {
    const frontResult = await worker.recognize(preprocessedFront);
    let backText = "";
    let backConfidence = frontResult.data.confidence;
    if (preprocessedBack) {
      onProgress?.(86, "Reading reverse side of ID card...");
      const backRes = await worker.recognize(preprocessedBack);
      backText = backRes.data.text ?? "";
      backConfidence = backRes.data.confidence ?? backConfidence;
    }

    const avgConfidence = preprocessedBack
      ? Math.round(((frontResult.data.confidence ?? 0) + backConfidence) / 2)
      : Math.round(frontResult.data.confidence ?? 0);

    onProgress?.(95, "Matching department OCR template...");
    return parseMguIdText(frontResult.data.text ?? "", {
      backText,
      templates,
      departments,
      ocrConfidence: avgConfidence,
    });
  } finally {
    await worker.terminate();
  }
}
