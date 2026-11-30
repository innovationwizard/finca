import { requireRole, HARVEST_ROLES, SETTINGS_ROLES } from "@/lib/auth/guards";
import { RegistrarClient } from "./registrar-client";

export const metadata = { title: "Registrar persona" };

export default async function RegistrarPage({
  searchParams,
}: {
  searchParams: Promise<{ desde?: string }>;
}) {
  const user = await requireRole(...HARVEST_ROLES);
  const params = await searchParams;
  return (
    <RegistrarClient
      role={user.role}
      canLinkPending={SETTINGS_ROLES.includes(user.role)}
      fromEntrega={params.desde === "entrega"}
    />
  );
}
