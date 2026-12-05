import { NextRequest, NextResponse } from "next/server";
import { apiRequireRole, DOCUMENT_READ_ROLES } from "@/lib/auth/guards";
import { extractIdentity } from "@/lib/harvest/extract-identity";
import type { DocumentKind } from "@/lib/harvest/read-document";

export const runtime = "nodejs";

const MAX_BYTES = 10_000_000;

function empty() {
  return {
    nombres: null,
    apellidos: null,
    cui: null,
    birthDate: null,
    lowConfidence: [] as string[],
    read: false,
  };
}

export async function POST(request: NextRequest) {
  const auth = await apiRequireRole(...DOCUMENT_READ_ROLES);
  if (auth instanceof NextResponse) return auth;

  let body: { imageBase64?: string; kind?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  const kind: DocumentKind | null = body.kind === "DPI" || body.kind === "PARTIDA" ? body.kind : null;
  const imageBase64 = body.imageBase64?.replace(/^data:image\/\w+;base64,/, "") ?? "";
  if (!kind || !imageBase64) {
    return NextResponse.json({ error: "Falta la foto" }, { status: 400 });
  }
  const bytes = Buffer.from(imageBase64, "base64");
  if (bytes.length === 0 || bytes.length > MAX_BYTES) {
    return NextResponse.json(empty());
  }
  if (!process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY) {
    return NextResponse.json(empty());
  }

  try {
    const extracted = await extractIdentity(bytes, kind);
    return NextResponse.json({
      nombres: extracted.nombres,
      apellidos: extracted.apellidos,
      cui: extracted.cui,
      birthDate: extracted.birthDate,
      lowConfidence: extracted.lowConfidence,
      read: extracted.read,
    });
  } catch (err) {
    console.error("POST /api/cosecha/leer-documento:", err);
    return NextResponse.json(empty());
  }
}
