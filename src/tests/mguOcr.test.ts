import { describe, expect, it } from "vitest";
import { parseMguIdText, matchDepartmentTemplate } from "../lib/mguOcr";
import { isExpiredValidity, normalizeAdmissionNumber } from "../lib/domain";
import type { IdCardTemplate, UniversityDepartment } from "../types/duora";

const sampleTemplates: IdCardTemplate[] = [
  {
    template_id: "tpl-scs",
    university_id: "mgu-kerala",
    department_id: "dept-scs",
    department_name: "School of Computer Sciences",
    template_version: 1,
    active_status: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    field_mapping: {
      department_keywords: ["School of Computer Sciences", "Computer Science", "SCS", "MCA"],
      university_keywords: ["Mahatma Gandhi University", "MGU", "Priyadarsini Hills", "Kottayam"],
      fields: {
        full_name: { labels: ["Name", "Student Name"] },
        admission_number: {
          labels: ["Admission No", "Adm No", "Reg No"],
          regex: "([A-Z]{2,6}[-/ ]?[0-9]{2,4}[-/ ]?[A-Z0-9]{2,8}|[0-9]{6,12})",
        },
        department: { labels: ["Department", "School"] },
        date_of_birth: { labels: ["DOB", "Date of Birth"] },
        id_validity_period: { labels: ["Valid Upto", "Validity", "Academic Year"] },
      },
    },
  },
  {
    template_id: "tpl-arch",
    university_id: "mgu-kerala",
    department_id: "dept-arch",
    department_name: "Architecture",
    template_version: 1,
    active_status: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    field_mapping: {
      department_keywords: ["Architecture", "B.Arch", "M.Arch"],
      fields: {
        full_name: { labels: ["Student Name", "Name"] },
        admission_number: { labels: ["Reg No", "Adm. No", "Admission No"] },
        department: { labels: ["Course", "Department"] },
        date_of_birth: { labels: ["D.O.B", "DOB"] },
        id_validity_period: { labels: ["Batch", "Valid Upto"] },
      },
    },
  },
];

const sampleDepts: UniversityDepartment[] = [
  {
    id: "dept-scs",
    university_id: "mgu-kerala",
    university_name: "Mahatma Gandhi University, Kerala, India",
    department_name: "School of Computer Sciences",
    aliases: ["SCS", "Computer Science"],
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
  },
];

describe("MGU Kerala OCR Template Parser & Validation", () => {
  it("extracts full MGU Computer Sciences ID card cleanly using active template", () => {
    const raw = `
      MAHATMA GANDHI UNIVERSITY
      Priyadarsini Hills, Kottayam, Kerala
      STUDENT IDENTITY CARD
      Name: ARJUN K NAIR
      Admission No: MGU24SCS042
      Department: School of Computer Sciences
      DOB: 14/08/2003
      Valid Upto: 31/05/2027
    `;

    const res = parseMguIdText(raw, {
      templates: sampleTemplates,
      departments: sampleDepts,
      ocrConfidence: 88,
    });

    expect(res.templateMatched).toBe(true);
    expect(res.templateId).toBe("tpl-scs");
    expect(res.fields.full_name).toBe("ARJUN K NAIR");
    expect(res.fields.university_name).toBe("Mahatma Gandhi University, Kerala, India");
    expect(res.fields.admission_number).toBe("MGU24SCS042");
    expect(res.fields.department).toBe("School of Computer Sciences");
    expect(res.fields.date_of_birth).toBe("2003-08-14");
    expect(res.fields.id_validity_period).toBe("31/05/2027");
    expect(res.warnings).toHaveLength(0);
    expect(res.needsManualReview).toBe(false);
  });

  it("matches alternate Architecture layout including next-line back side DOB/validity", () => {
    const front = `
      M.G. University, Kottayam
      Student Name:
      Meera Thomas
      Reg No: MGU23ARCH017
      Course: B.Arch Architecture
    `;
    const back = `
      D.O.B: 02-11-2002
      Batch: 2023-2028
    `;

    const tplMatch = matchDepartmentTemplate(`${front}\n${back}`, sampleTemplates, sampleDepts);
    expect(tplMatch.templateMatched).toBe(true);
    expect(tplMatch.departmentName).toBe("Architecture");

    const res = parseMguIdText(front, {
      backText: back,
      templates: sampleTemplates,
      departments: sampleDepts,
      ocrConfidence: 81,
    });

    expect(res.fields.full_name).toBe("Meera Thomas");
    expect(res.fields.admission_number).toBe("MGU23ARCH017");
    expect(res.fields.date_of_birth).toBe("2002-11-02");
    expect(res.fields.id_validity_period).toBe("2023-2028");
    expect(res.needsManualReview).toBe(false);
  });

  it("never invents missing DOB or unreadable admission numbers and escalates to manual review", () => {
    const blurryText = `
      Mahatma Gandhi University
      Name: Devika S
      School of Biosciences
    `;

    const res = parseMguIdText(blurryText, {
      templates: sampleTemplates,
      departments: sampleDepts,
      ocrConfidence: 42,
    });

    expect(res.fields.admission_number).toBe("");
    expect(res.fields.date_of_birth).toBe("");
    expect(res.warnings.length).toBeGreaterThanOrEqual(3);
    expect(res.needsManualReview).toBe(true);
  });

  it("normalizes admission numbers consistently and detects past ID validity without rejecting", () => {
    expect(normalizeAdmissionNumber("mgu-24 / scs 042 ")).toBe("MGU24SCS042");

    const expired = isExpiredValidity("2020-2023", new Date("2026-12-18T00:00:00Z"));
    expect(expired.expired).toBe(true);
    expect(expired.endIso).toBe("2023-06-30");

    const active = isExpiredValidity("31/05/2028", new Date("2026-12-18T00:00:00Z"));
    expect(active.expired).toBe(false);
    expect(active.endIso).toBe("2028-05-31");
  });
});
