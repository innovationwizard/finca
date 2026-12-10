import { requireRole, HARVEST_ROLES } from "@/lib/auth/guards";
import { EntregaClient } from "./entrega-client";

export const metadata = { title: "Entrega" };

export default async function EntregaPage({
  searchParams,
}: {
  searchParams: Promise<{ persona?: string; enroll?: string }>;
}) {
  const user = await requireRole(...HARVEST_ROLES);
  const params = await searchParams;
  return (
    <EntregaClient
      role={user.role}
      personaId={params.persona ?? null}
      enrollClientId={params.enroll ?? null}
    />
  );
}
