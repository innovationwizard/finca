// =============================================================================
// src/app/api/planilla/auditoria/route.ts — Planillas Anteriores → Excel Auditoría
// Streams the audit workbook for the newest CLOSED pay period (by start date).
// The button on Planillas anteriores labels this same period, and it is the
// chip Pagos marks "más reciente". A period closed today is included immediately.
//
// The workbook itself is built by @/lib/planilla/auditoria-xlsx, shared with the
// open-period download on Revisión y Autorización (./abierto). This route only
// picks the period and enforces the audience.
//
// Honors ?trabajador= (single-worker filter), like the other two downloads.
// =============================================================================

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { apiRequireRole, READ_ALL_ROLES } from "@/lib/auth/guards";
import { buildAuditoriaWorkbook } from "@/lib/planilla/auditoria-xlsx";
import { pickMostRecentClosed } from "@/lib/planilla/recent-closed-period";

export const runtime = "nodejs"; // the xlsx writer needs Node APIs, not edge
export const dynamic = "force-dynamic"; // auth + always-fresh period data

export async function GET(request: NextRequest) {
  // Same audience as the Planillas Anteriores page (read-all roles + FIELD).
  const auth = await apiRequireRole(...READ_ALL_ROLES, "FIELD");
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(request.url);
  const workerId = searchParams.get("trabajador");

  // THE period: newest closed one, same pick as the button label. Not scoped
  // by agricultural year — a new cosecha has no closed period of its own yet.
  const now = new Date();
  const period = pickMostRecentClosed(
    await prisma.payPeriod.findMany({
      where: { isClosed: true },
      select: { id: true, periodNumber: true, startDate: true, endDate: true, isClosed: true },
    }),
  );
  if (!period) {
    return NextResponse.json({ error: "No hay ningún período cerrado" }, { status: 404 });
  }

  const { buffer, filename } = await buildAuditoriaWorkbook(prisma, period, workerId ?? undefined, now);

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
