"use client";

// =============================================================================
// src/app/(authenticated)/trabajadores/nuevo/nuevo-form.tsx — New worker form
// =============================================================================

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatDateISO } from "@/lib/utils/format";
import { cuadrillaLabel } from "@/lib/harvest/cuadrilla-label";
import type { WorkerCategoryValue } from "@/lib/workers/category-label";

type CrewOption = {
  id: string;
  name: string;
  startDate: string;
  endDate: string | null;
};

export function NuevoTrabajadorForm({ cuadrillas }: { cuadrillas: CrewOption[] }) {
  const router = useRouter();

  const [form, setForm] = useState({
    nombres: "",
    apellidos: "",
    cui: "",
    nit: "",
    bankAccount: "",
    phone: "",
    cuadrillaId: "",
    category: "VOLUNTARIO" as WorkerCategoryValue,
    isMinor: false,
    isActive: true,
    startDate: formatDateISO(new Date()),
    endDate: "",
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleChange = (field: string, value: string | boolean) => {
    setForm((f) => ({ ...f, [field]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);

    if (!form.nombres.trim() || !form.apellidos.trim()) {
      setError("Nombres y apellidos son requeridos");
      setSaving(false);
      return;
    }
    if (!form.cui.trim()) {
      setError("El CUI es requerido");
      setSaving(false);
      return;
    }
    if (form.category === "TEMPORAL" && !form.cuadrillaId) {
      setError("La cuadrilla es obligatoria para un temporal");
      setSaving(false);
      return;
    }

    try {
      const res = await fetch("/api/workers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombres: form.nombres.trim(),
          apellidos: form.apellidos.trim(),
          cui: form.cui.trim(),
          nit: form.nit.trim() || null,
          bankAccount: form.bankAccount.trim() || null,
          phone: form.phone.trim() || null,
          cuadrillaId: form.cuadrillaId || null,
          category: form.category,
          isMinor: form.isMinor,
          isActive: form.isActive,
          startDate: form.startDate || null,
          endDate: form.endDate || null,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        router.push(`/trabajadores/${data.id}` as never);
      } else {
        const err = await res.json();
        setError(err.error ?? "Error al guardar");
      }
    } catch {
      setError("Error de conexión");
    }

    setSaving(false);
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-8 sm:px-6">
      <div className="mb-6">
        <button
          onClick={() => router.back()}
          className="mb-4 text-sm text-finca-500 hover:text-finca-700"
        >
          ← Volver a Trabajadores
        </button>
        <h1 className="text-2xl font-semibold tracking-tight text-finca-900">
          Nuevo Trabajador
        </h1>
        <p className="mt-1 text-sm text-finca-500">
          Registrar un nuevo trabajador en el directorio
        </p>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-finca-700">
              Nombres <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={form.nombres}
              onChange={(e) => handleChange("nombres", e.target.value)}
              required
              className="w-full rounded-lg border border-finca-200 bg-white px-4 py-2.5 text-sm text-finca-900 focus:border-earth-400 focus:outline-none focus:ring-1 focus:ring-earth-400 touch-target"
              placeholder="Nombres"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-finca-700">
              Apellidos <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={form.apellidos}
              onChange={(e) => handleChange("apellidos", e.target.value)}
              required
              className="w-full rounded-lg border border-finca-200 bg-white px-4 py-2.5 text-sm text-finca-900 focus:border-earth-400 focus:outline-none focus:ring-1 focus:ring-earth-400 touch-target"
              placeholder="Ambos apellidos"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium text-finca-700">
            CUI / DPI <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            value={form.cui}
            onChange={(e) => handleChange("cui", e.target.value.slice(0, 20))}
            required
            maxLength={20}
            className="w-full rounded-lg border border-finca-200 bg-white px-4 py-2.5 text-sm tabular-nums text-finca-900 focus:border-earth-400 focus:outline-none focus:ring-1 focus:ring-earth-400 touch-target"
            placeholder="Número de identificación"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-sm font-medium text-finca-700">
            NIT <span className="font-normal text-finca-400">(opcional)</span>
          </label>
          <input
            type="text"
            value={form.nit}
            onChange={(e) => handleChange("nit", e.target.value)}
            className="w-full rounded-lg border border-finca-200 bg-white px-4 py-2.5 text-sm text-finca-900 focus:border-earth-400 focus:outline-none focus:ring-1 focus:ring-earth-400 touch-target"
            placeholder="000000-0"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-finca-700">
              Cuenta bancaria <span className="font-normal text-finca-400">(opcional)</span>
            </label>
            <input
              type="text"
              value={form.bankAccount}
              onChange={(e) => handleChange("bankAccount", e.target.value)}
              className="w-full rounded-lg border border-finca-200 bg-white px-4 py-2.5 text-sm text-finca-900 focus:border-earth-400 focus:outline-none focus:ring-1 focus:ring-earth-400 touch-target"
              placeholder="Número de cuenta"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-finca-700">
              Teléfono <span className="font-normal text-finca-400">(opcional)</span>
            </label>
            <input
              type="tel"
              value={form.phone}
              onChange={(e) => handleChange("phone", e.target.value)}
              className="w-full rounded-lg border border-finca-200 bg-white px-4 py-2.5 text-sm text-finca-900 focus:border-earth-400 focus:outline-none focus:ring-1 focus:ring-earth-400 touch-target"
              placeholder="0000-0000"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-finca-700">
              Categoría
            </label>
            <select
              value={form.category}
              onChange={(e) => handleChange("category", e.target.value)}
              className="w-full rounded-lg border border-finca-200 bg-white px-4 py-2.5 text-sm text-finca-900 focus:border-earth-400 focus:outline-none focus:ring-1 focus:ring-earth-400 touch-target"
            >
              <option value="VOLUNTARIO">Voluntario</option>
              <option value="FIJO">Fijo</option>
              <option value="TEMPORAL">Temporal</option>
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-finca-700">
              Cuadrilla
              {form.category === "TEMPORAL" && <span className="text-red-500"> *</span>}
            </label>
            <select
              value={form.cuadrillaId}
              onChange={(e) => handleChange("cuadrillaId", e.target.value)}
              className="w-full rounded-lg border border-finca-200 bg-white px-4 py-2.5 text-sm text-finca-900 focus:border-earth-400 focus:outline-none focus:ring-1 focus:ring-earth-400 touch-target"
            >
              {form.category !== "TEMPORAL" && <option value="">Sin cuadrilla</option>}
              {cuadrillas.map((crew) => (
                <option key={crew.id} value={crew.id}>
                  {cuadrillaLabel(crew)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-finca-700">
              Fecha de inicio
            </label>
            <input
              type="date"
              value={form.startDate}
              onChange={(e) => handleChange("startDate", e.target.value)}
              className="w-full rounded-lg border border-finca-200 bg-white px-4 py-2.5 text-sm text-finca-900 focus:border-earth-400 focus:outline-none focus:ring-1 focus:ring-earth-400 touch-target"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-finca-700">
              Fecha fin <span className="font-normal text-finca-400">(opcional)</span>
            </label>
            <input
              type="date"
              value={form.endDate}
              onChange={(e) => handleChange("endDate", e.target.value)}
              className="w-full rounded-lg border border-finca-200 bg-white px-4 py-2.5 text-sm text-finca-900 focus:border-earth-400 focus:outline-none focus:ring-1 focus:ring-earth-400 touch-target"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
          <input
            type="checkbox"
            id="isMinor"
            checked={form.isMinor}
            onChange={(e) => handleChange("isMinor", e.target.checked)}
            className="h-4 w-4 rounded border-finca-300 text-earth-600 focus:ring-earth-400"
          />
          <label htmlFor="isMinor" className="text-sm text-amber-800">
            Es menor de edad
          </label>
        </div>

        <div className="flex items-center gap-3 rounded-lg border border-finca-200 bg-white px-4 py-3">
          <input
            type="checkbox"
            id="isActive"
            checked={form.isActive}
            onChange={(e) => handleChange("isActive", e.target.checked)}
            className="h-4 w-4 rounded border-finca-300 text-earth-600 focus:ring-earth-400"
          />
          <label htmlFor="isActive" className="text-sm text-finca-700">
            Activo
          </label>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-lg bg-finca-900 px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-finca-800 disabled:opacity-50 touch-target"
        >
          {saving ? "Guardando..." : "Crear Trabajador"}
        </button>
      </form>
    </div>
  );
}
