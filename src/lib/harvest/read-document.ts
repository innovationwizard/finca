export type DocumentKind = "DPI" | "PARTIDA";

export type ReadFields = {
  nombres: string | null;
  apellidos: string | null;
  cui: string | null;
  birthDate: string | null;
};

export type FieldConfidence = {
  nombres: number | null;
  apellidos: number | null;
  cui: number | null;
  birthDate: number | null;
};

export const CONFIDENCE_MIN = 85;

const MONTHS: Record<string, string> = {
  ENE: "01",
  FEB: "02",
  MAR: "03",
  ABR: "04",
  MAY: "05",
  JUN: "06",
  JUL: "07",
  AGO: "08",
  SEP: "09",
  OCT: "10",
  NOV: "11",
  DIC: "12",
};

export const DPI_QUERIES = [
  { Text: "NOMBRE", Alias: "NOMBRE" },
  { Text: "APELLIDO", Alias: "APELLIDO" },
  { Text: "CUI", Alias: "CUI" },
  { Text: "FECHA DE NACIMIENTO", Alias: "FECHA_NACIMIENTO" },
] as const;

const NAME_LABELS = ["NOMBRES DEL INSCRITO", "NOMBRE DEL INSCRITO", "NOMBRES", "NOMBRE"];
const SURNAME_LABELS = ["APELLIDOS DEL INSCRITO", "APELLIDO DEL INSCRITO", "APELLIDOS", "APELLIDO"];
const CUI_LABELS = [
  "CODIGO UNICO DE IDENTIFICACION",
  "NUMERO DE DPI",
  "NO. DE DPI",
  "NO DE DPI",
  "CUI",
  "DPI",
];

const KNOWN = [
  ...NAME_LABELS,
  ...SURNAME_LABELS,
  ...CUI_LABELS,
  "REPUBLICA DE GUATEMALA",
  "DOCUMENTO PERSONAL DE IDENTIFICACION",
  "CERTIFICADO DE NACIMIENTO",
  "PARTIDA DE NACIMIENTO",
  "FECHA DE NACIMIENTO",
  "SEXO",
  "NACIONALIDAD",
  "LUGAR DE NACIMIENTO",
  "MUNICIPIO",
  "DEPARTAMENTO",
];

type Line = { raw: string; norm: string };

function norm(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9.: ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function knownLabel(value: string): boolean {
  return KNOWN.some((label) => value === label || value.startsWith(`${label} `) || value.startsWith(`${label}:`));
}

function cleanName(raw: string): string | null {
  const text = raw.replace(/\s+/g, " ").trim();
  const letters = text.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ ]/g, "");
  if (letters.trim().length < 2) return null;
  if ((text.match(/\d/g) ?? []).length > 2) return null;
  if (knownLabel(norm(text))) return null;
  return text;
}

function thirteenDigits(text: string): string | null {
  const groups = text.match(/\d[\d\s-]{10,20}\d/g) ?? [];
  const found = groups.map((group) => group.replace(/\D/g, "")).filter((digits) => digits.length === 13);
  const unique = [...new Set(found)];
  if (unique.length === 1) return unique[0];
  const only = text.replace(/\D/g, "");
  return only.length === 13 ? only : null;
}

function afterLabel(lines: Line[], labels: string[]): string | null {
  const ordered = [...labels].sort((a, b) => b.length - a.length);
  for (let i = 0; i < lines.length; i++) {
    for (const label of ordered) {
      const line = lines[i].norm;
      const hit = line === label || line.startsWith(`${label}:`) || line.startsWith(`${label} `);
      if (!hit) continue;
      const inlineNorm = line.slice(label.length).replace(/^[:.\s-]+/, "").trim();
      if (inlineNorm && !knownLabel(inlineNorm)) {
        const rawInline = lines[i].raw.slice(lines[i].raw.length - inlineNorm.length).trim();
        const named = cleanName(rawInline || lines[i].raw);
        if (named) return named;
        const cui = thirteenDigits(lines[i].raw);
        if (cui) return cui;
      }
      const next = lines[i + 1];
      if (!next || knownLabel(next.norm)) continue;
      return next.raw.replace(/\s+/g, " ").trim();
    }
  }
  return null;
}

/** Pull nombres, apellidos, and a 13-digit CUI from Textract lines. A bad read is null, not a guess. */
export function readIdentityLines(rawLines: string[], _kind: DocumentKind): ReadFields {
  const lines = rawLines
    .map((raw) => ({ raw: raw.replace(/\s+/g, " ").trim(), norm: norm(raw) }))
    .filter((line) => line.norm.length > 0);

  const nombres = cleanName(afterLabel(lines, NAME_LABELS) ?? "") ;
  const apellidos = cleanName(afterLabel(lines, SURNAME_LABELS) ?? "");
  const labeledCui = afterLabel(lines, CUI_LABELS);
  const fromLabel = labeledCui ? thirteenDigits(labeledCui) : null;
  const all = thirteenDigits(lines.map((line) => line.raw).join("\n"));

  return {
    nombres,
    apellidos,
    cui: fromLabel ?? (countThirteen(lines) === 1 ? all : null),
    birthDate: parseDpiDate(afterLabel(lines, ["FECHA DE NACIMIENTO"]) ?? ""),
  };
}

/** 09AGO1994 or 09 AGO 1994 → 1994-08-09. Anything else stays unparsed. */
export function parseDpiDate(raw: string): string | null {
  const compact = raw
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  const match = compact.match(/(\d{2})([A-Z]{3})(\d{4})/);
  if (!match) return null;
  const month = MONTHS[match[2]];
  if (!month) return null;
  const day = Number(match[1]);
  if (day < 1 || day > 31) return null;
  return `${match[3]}-${month}-${match[1]}`;
}

export function stripCui(raw: string): string | null {
  return thirteenDigits(raw);
}

export type PlacedLine = {
  text: string;
  confidence: number | null;
  top: number;
  left: number;
};

export type QueryAnswer = { alias: string; text: string; confidence: number | null };

export function fieldsFromQueries(answers: QueryAnswer[]): { fields: ReadFields; confidence: FieldConfidence } {
  const byAlias = new Map(answers.map((answer) => [answer.alias, answer]));
  const nombre = byAlias.get("NOMBRE");
  const apellido = byAlias.get("APELLIDO");
  const cui = byAlias.get("CUI");
  const fecha = byAlias.get("FECHA_NACIMIENTO");
  return {
    fields: {
      nombres: nombre ? cleanName(nombre.text) : null,
      apellidos: apellido ? cleanName(apellido.text) : null,
      cui: cui ? stripCui(cui.text) : null,
      birthDate: fecha ? parseDpiDate(fecha.text) : null,
    },
    confidence: {
      nombres: nombre?.confidence ?? null,
      apellidos: apellido?.confidence ?? null,
      cui: cui?.confidence ?? null,
      birthDate: fecha?.confidence ?? null,
    },
  };
}

type Placed = PlacedLine & { raw: string; norm: string };

/** Read the value printed under a DPI label, using line position rather than Textract reading order. */
export function fieldsFromLayout(lines: PlacedLine[]): { fields: ReadFields; confidence: FieldConfidence } {
  const placed: Placed[] = lines
    .map((line) => ({
      ...line,
      raw: line.text.replace(/\s+/g, " ").trim(),
      norm: norm(line.text),
    }))
    .filter((line) => line.norm.length > 0);

  const nombres = textUnder(placed, NAME_LABELS, "name");
  const apellidos = textUnder(placed, SURNAME_LABELS, "name");
  const fecha = textUnder(placed, ["FECHA DE NACIMIENTO"], "date");
  const cui = cuiNearLabel(placed);

  return {
    fields: {
      nombres: nombres?.text ?? null,
      apellidos: apellidos?.text ?? null,
      cui: cui?.text ? stripCui(cui.text) : null,
      birthDate: fecha ? parseDpiDate(fecha.text) : null,
    },
    confidence: {
      nombres: nombres?.confidence ?? null,
      apellidos: apellidos?.confidence ?? null,
      cui: cui?.confidence ?? null,
      birthDate: fecha?.confidence ?? null,
    },
  };
}

function findLabel(lines: Placed[], labels: string[]): Placed | null {
  const ordered = [...labels].sort((a, b) => b.length - a.length);
  for (const label of ordered) {
    const hit = lines.find(
      (line) => line.norm === label || line.norm.startsWith(`${label}:`) || line.norm.startsWith(`${label} `),
    );
    if (hit) return hit;
  }
  return null;
}

function textUnder(
  lines: Placed[],
  labels: string[],
  kind: "name" | "date",
): { text: string; confidence: number | null } | null {
  const label = findLabel(lines, labels);
  if (!label) return null;
  const nextLabelTop = Math.min(
    label.top + 0.22,
    ...lines
      .filter((line) => line !== label && knownLabel(line.norm) && line.top > label.top + 0.02 && Math.abs(line.left - label.left) < 0.15)
      .map((line) => line.top),
  );
  const under = lines
    .filter(
      (line) =>
        line !== label &&
        !knownLabel(line.norm) &&
        line.top > label.top + 0.008 &&
        line.top < nextLabelTop &&
        Math.abs(line.left - label.left) < 0.09,
    )
    .sort((a, b) => a.top - b.top);

  if (kind === "date") {
    const hit = under.find((line) => parseDpiDate(line.raw));
    return hit ? { text: hit.raw, confidence: hit.confidence } : null;
  }

  const names = under.filter((line) => cleanName(line.raw)).slice(0, 3);
  if (!names.length) return null;
  const scores = names.map((line) => line.confidence).filter((score): score is number => score != null);
  return {
    text: names.map((line) => line.raw).join(" "),
    confidence: scores.length ? Math.min(...scores) : null,
  };
}

function cuiNearLabel(lines: Placed[]): { text: string; confidence: number | null } | null {
  const withDigits = lines.flatMap((line) => {
    const digits = thirteenDigits(line.raw);
    return digits ? [{ line, digits }] : [];
  });
  const label = findLabel(lines, ["CUI"]);
  const near = label ? withDigits.filter((item) => Math.abs(item.line.top - label.top) < 0.08) : [];
  const chosen = near.sort((a, b) => Math.abs(a.line.top - (label?.top ?? 0)) - Math.abs(b.line.top - (label?.top ?? 0)))[0]
    ?? (withDigits.length === 1 ? withDigits[0] : null);
  if (!chosen) return null;
  return { text: chosen.line.raw, confidence: chosen.line.confidence };
}

export function lowConfidenceFields(confidence: FieldConfidence, fields: ReadFields): (keyof ReadFields)[] {
  const flagged: (keyof ReadFields)[] = [];
  for (const key of ["nombres", "apellidos", "cui", "birthDate"] as const) {
    if (!fields[key]) continue;
    const score = confidence[key];
    if (score == null || score < CONFIDENCE_MIN) flagged.push(key);
  }
  return flagged;
}

function countThirteen(lines: Line[]): number {
  const found = new Set<string>();
  for (const line of lines) {
    const value = thirteenDigits(line.raw);
    if (value) found.add(value);
  }
  return found.size;
}
