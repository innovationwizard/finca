"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { offlineDb, type OutboxEntry } from "@/lib/offline/db";
import { dismissOutboxEntry } from "@/lib/offline/sync-engine";

function personName(row: OutboxEntry): string | null {
  try {
    const data = JSON.parse(row.payload) as { nombres?: unknown; apellidos?: unknown };
    const parts = [data.nombres, data.apellidos].filter(
      (part): part is string => typeof part === "string" && part.trim().length > 0,
    );
    const name = parts.join(" ").trim();
    return name || null;
  } catch {
    return null;
  }
}

function confirmDismiss(row: OutboxEntry): boolean {
  const name = personName(row);
  const title = name ? `¿Quitar a ${name} de la cola?` : "¿Quitar este dato de la cola?";
  return confirm(
    `${title}\n\nSe borrará de este teléfono y no se enviará al servidor. Esta acción no se puede deshacer.`,
  );
}

export function OutboxNotice({ tables }: { tables: string[] }) {
  const rows = useLiveQuery(
    () => offlineDb.outbox.filter((row) => tables.includes(row.table)).toArray(),
    [tables.join(",")],
  );
  const problems = (rows ?? []).filter((row) => row.lastError);
  if (problems.length === 0) return null;
  return (
    <div className="space-y-2">
      {problems.map((row) => (
        <div key={row.id} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <p>{row.lastError}</p>
          <button
            type="button"
            className="mt-1 text-xs font-medium underline"
            onClick={() => {
              if (!row.id || !confirmDismiss(row)) return;
              void dismissOutboxEntry(row.id);
            }}
          >
            Quitar de la cola
          </button>
        </div>
      ))}
    </div>
  );
}
