// =============================================================================
// src/app/(authenticated)/trabajadores/nuevo/page.tsx — New worker form
// =============================================================================

import { prisma } from "@/lib/prisma";
import { requireRole, WORKER_CREATE_ROLES } from "@/lib/auth/guards";
import { NuevoTrabajadorForm } from "./nuevo-form";

export const metadata = { title: "Nuevo Trabajador" };

export default async function NuevoTrabajadorPage() {
  await requireRole(...WORKER_CREATE_ROLES);

  const cuadrillas = (
    await prisma.cuadrilla.findMany({
      orderBy: [{ name: "asc" }, { startDate: "asc" }],
    })
  ).map((row) => ({
    id: row.id,
    name: row.name,
    startDate: row.startDate.toISOString().slice(0, 10),
    endDate: row.endDate ? row.endDate.toISOString().slice(0, 10) : null,
  }));

  return <NuevoTrabajadorForm cuadrillas={cuadrillas} />;
}
