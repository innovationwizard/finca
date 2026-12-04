export type DocumentKind = "DPI" | "PARTIDA";

export type ReadFields = {
  nombres: string | null;
  apellidos: string | null;
  cui: string | null;
};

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
  };
}

function countThirteen(lines: Line[]): number {
  const found = new Set<string>();
  for (const line of lines) {
    const value = thirteenDigits(line.raw);
    if (value) found.add(value);
  }
  return found.size;
}
