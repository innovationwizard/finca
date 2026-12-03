// =============================================================================
// src/app/api/workers/route.ts — Worker list + create
// =============================================================================

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { apiRequireRole, REFERENCE_READ_ROLES, WORKER_CREATE_ROLES } from "@/lib/auth/guards";
import { workerCreateSchema, deriveFullName } from "@/lib/validators/worker";

export async function GET(request: NextRequest) {
  const auth = await apiRequireRole(...REFERENCE_READ_ROLES);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(request.url);
  const activeOnly = searchParams.get("active") === "true";
  const filter = searchParams.get("filter"); // "active" | "inactive" | "all"

  const where =
    filter === "active"
      ? { isActive: true }
      : filter === "inactive"
        ? { isActive: false }
        : activeOnly
          ? { isActive: true }
          : undefined;

  const workers = await prisma.worker.findMany({
    where,
    select: {
      id: true,
      fullName: true,
      cui: true,
      category: true,
      cuadrillaId: true,
      phone: true,
      isActive: true,
      isMinor: true,
      startDate: true,
    },
    orderBy: { fullName: "asc" },
  });

  return NextResponse.json(
    workers.map((w) => ({
      ...w,
      startDate: w.startDate?.toISOString().split("T")[0] ?? null,
    })),
  );
}

export async function POST(request: NextRequest) {
  const auth = await apiRequireRole(...WORKER_CREATE_ROLES);
  if (auth instanceof NextResponse) return auth;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "JSON inválido" },
      { status: 400 },
    );
  }

  const parsed = workerCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos inválidos", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { startDate, endDate, ...rest } = parsed.data;

  // CUI is the unique identity key — reject duplicates.
  const existing = await prisma.worker.findUnique({
    where: { cui: rest.cui },
  });
  if (existing) {
    return NextResponse.json(
      { error: "Ya existe un trabajador con ese CUI" },
      { status: 409 },
    );
  }

  const worker = await prisma.worker.create({
    data: {
      ...rest,
      fullName: deriveFullName(rest.nombres, rest.apellidos),
      startDate: startDate ? new Date(startDate) : null,
      endDate: endDate ? new Date(endDate) : null,
    },
  });

  return NextResponse.json(
    {
      id: worker.id,
      fullName: worker.fullName,
      cui: worker.cui,
      isActive: worker.isActive,
    },
    { status: 201 },
  );
}
