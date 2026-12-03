// =============================================================================
// src/app/(authenticated)/trabajadores/page.tsx — Worker directory
// =============================================================================

import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireRole, READ_ALL_ROLES, WORKER_DIRECTORY_CREATE_ROLES } from "@/lib/auth/guards";
import { WorkersList } from "./workers-list";

export const metadata = { title: "Trabajadores" };

export default async function TrabajadoresPage() {
  const user = await requireRole(...READ_ALL_ROLES);
  const canCreate = WORKER_DIRECTORY_CREATE_ROLES.includes(user.role);

  const workers = await prisma.worker.findMany({
    select: {
      id: true,
      fullName: true,
      cui: true,
      phone: true,
      bankAccount: true,
      isActive: true,
      isMinor: true,
      startDate: true,
    },
    orderBy: { fullName: "asc" },
  });

  const serialized = workers.map((w) => ({
    ...w,
    startDate: w.startDate?.toISOString().split("T")[0] ?? null,
  }));

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-finca-900">
            Trabajadores
          </h1>
          <p className="mt-1 text-sm text-finca-500">
            Directorio de personal · {workers.filter((w) => w.isActive).length} activos de{" "}
            {workers.length} total
          </p>
        </div>
        {canCreate && (
          <Link
            href={"/trabajadores/nuevo" as never}
            className="inline-flex items-center justify-center rounded-lg bg-finca-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-finca-800 touch-target"
          >
            + Nuevo Trabajador
          </Link>
        )}
      </div>

      {/* Worker list */}
      <div className="mt-6">
        <WorkersList workers={serialized} />
      </div>
    </div>
  );
}
