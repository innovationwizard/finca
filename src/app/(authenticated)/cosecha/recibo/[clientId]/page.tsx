import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth/guards";
import { formatCoffeeWeight } from "@/lib/harvest/weight";

export default async function ReciboPage({
  params,
}: {
  params: Promise<{ clientId: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { clientId } = await params;
  const intake = await prisma.coffeeIntake.findUnique({
    where: { clientId },
    include: {
      lote: { select: { name: true } },
      worker: { select: { fullName: true } },
    },
  });

  return (
    <div className="mx-auto max-w-lg px-4 py-8">
      <h1 className="text-2xl font-semibold text-finca-900">Recibo</h1>
      {!intake ? (
        <p className="mt-4 text-lg text-finca-700">Este recibo todavía está en el teléfono.</p>
      ) : (
        <dl className="mt-4 space-y-2 text-lg text-finca-800">
          <div>{intake.code}</div>
          <div>{intake.worker?.fullName ?? "Sin persona"}</div>
          <div>{intake.lote?.name ?? "Sin pante"}</div>
          <div>{intake.madurez ?? ""}</div>
          <div>{intake.sacos != null ? `${intake.sacos} sacos` : ""}</div>
          <div>{formatCoffeeWeight(intake.pesoLibras, Number(intake.pesoNetoQq))}</div>
          <div>{intake.status}</div>
        </dl>
      )}
    </div>
  );
}

export const dynamic = "force-dynamic";
