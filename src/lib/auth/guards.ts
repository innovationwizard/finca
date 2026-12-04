// =============================================================================
// src/lib/auth/guards.ts — Role-based access control
// =============================================================================

import { UserRole } from "@prisma/client";
import {
  CUI_FALLBACK_ROLE_NAMES,
  HARVEST_DESK_ROLE_NAMES,
  HARVEST_ROLE_NAMES,
} from "./roles";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { currentPlanRoute, type PlanRoutePath } from "@/lib/plan/plan-routes";
import { NextResponse } from "next/server";

export type AuthenticatedUser = {
  id: string;
  supabaseId: string;
  email: string;
  name: string;
  role: UserRole;
};

/**
 * Authenticates the current request and returns the user.
 * Returns null if not authenticated OR if the account is deactivated — so
 * setting a user's isActive=false immediately blocks all access app-wide
 * (the primitive for offboarding; see /admin/usuarios).
 */
export async function getCurrentUser(): Promise<AuthenticatedUser | null> {
  const supabase = await createClient();
  const {
    data: { user: supabaseUser },
  } = await supabase.auth.getUser();

  if (!supabaseUser) return null;

  const user = await prisma.user.findUnique({
    where: { supabaseId: supabaseUser.id },
    select: { id: true, supabaseId: true, email: true, name: true, role: true, isActive: true },
  });

  if (!user || !user.isActive) return null;

  return {
    id: user.id,
    supabaseId: user.supabaseId,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}

/**
 * Checks if the current user has one of the allowed roles.
 * Use in Server Components and API routes.
 */
export async function requireRole(
  ...allowedRoles: UserRole[]
): Promise<AuthenticatedUser> {
  const user = await getCurrentUser();

  if (!user) {
    throw new Error("UNAUTHENTICATED");
  }

  if (!allowedRoles.includes(user.role)) {
    throw new Error("UNAUTHORIZED");
  }

  return user;
}

/** Roles that can access settings management pages */
export const SETTINGS_ROLES: UserRole[] = ["MASTER", "ADMIN"];

/** Roles that can view all data */
export const READ_ALL_ROLES: UserRole[] = ["MASTER", "ADMIN", "MANAGER", "CEO", "CFO", "CONSULTANT"];

/** Roles that can create/edit operational data */
export const WRITE_ROLES: UserRole[] = ["MASTER", "ADMIN", "FIELD"];

/**
 * Trabajadores profile edits: name, DPI, NIT, bank account, phone, category,
 * cuadrilla, dates, minor, and active. Separate from SETTINGS_ROLES so this
 * does not also grant payroll authorization, prices, holidays, or the séptimo
 * amount.
 */
export const WORKER_EDIT_ROLES: UserRole[] = ["MASTER", "ADMIN", "MANAGER"];

/**
 * Creating a worker from the Trabajadores form. FIELD already had this through
 * WRITE_ROLES. MANAGER is named here so directory create does not widen
 * WRITE_ROLES across the rest of the app.
 */
export const WORKER_CREATE_ROLES: UserRole[] = ["MASTER", "ADMIN", "FIELD", "MANAGER"];

/**
 * “+ Nuevo Trabajador” on the directory. Master, Admin, and Manager (Manuel).
 * Caporales stay on Registrar persona and do not get this link.
 */
export const WORKER_DIRECTORY_CREATE_ROLES: UserRole[] = ["MASTER", "ADMIN", "MANAGER"];

/**
 * Harvest enrollment and weighing. MANAGER prepares payroll and is not in
 * WRITE_ROLES, so this list names the four roles from the pilot instead of
 * widening WRITE_ROLES.
 */
export const HARVEST_ROLES: UserRole[] = [...HARVEST_ROLE_NAMES];

/**
 * Management KPIs and the harvest accounting page.
 * CFO is outside the four roles named for this pilot.
 */
export const HARVEST_DESK_ROLES: UserRole[] = [...HARVEST_DESK_ROLE_NAMES];

/** Exact-CUI fallback on the weighing screen. The spec names these two roles. */
export const CUI_FALLBACK_ROLES: UserRole[] = [...CUI_FALLBACK_ROLE_NAMES];

/** Caporal, Manager, and Master may ask Textract to read a DPI or a partida. */
export const DOCUMENT_READ_ROLES: UserRole[] = ["FIELD", "MANAGER", "MASTER"];

/**
 * Reference lists the phone cache reads. FIELD is not in READ_ALL_ROLES, and
 * without these lists the caporal cannot resolve a lote, a price, or a CUI offline.
 */
export const REFERENCE_READ_ROLES: UserRole[] = [
  "MASTER",
  "ADMIN",
  "MANAGER",
  "CEO",
  "CFO",
  "CONSULTANT",
  "FIELD",
];

/**
 * Captura Semanal write access. MANAGER (Manuel, the payroll preparer) enters the
 * weekly grid but is NOT a general editor (not in WRITE_ROLES), so captura grants
 * it explicitly here rather than broadening WRITE_ROLES across the app.
 */
export const CAPTURA_WRITE_ROLES: UserRole[] = ["MASTER", "ADMIN", "FIELD", "MANAGER"];

/**
 * Payroll adjustments (descuentos / adicionales) for the open period.
 * MASTER + MANAGER input; ADMIN + CFO may open the page read-only (review).
 * These feed PayrollEntry.totalToPay → the bank file, so the write set is kept
 * deliberately narrow.
 */
export const PAY_ADJUST_WRITE_ROLES: UserRole[] = ["MASTER", "MANAGER"];
export const PAY_ADJUST_VIEW_ROLES: UserRole[] = ["MASTER", "MANAGER", "ADMIN", "CFO"];

/**
 * Payroll review & authorization screen (Revisión y Autorización). CFO and
 * MANAGER (Manuel, the preparer) audit read-only; MASTER/ADMIN (SETTINGS_ROLES)
 * additionally authorize payment, which closes the open period via the existing
 * close endpoint.
 */
export const PAYROLL_REVIEW_ROLES: UserRole[] = ["MASTER", "ADMIN", "CFO", "MANAGER"];

/**
 * Editing the OPEN period's dates ("Editar fechas" on Captura Semanal, and the
 * uncovered-days banner's extend). MANAGER (Manuel, the preparer) is included
 * because he is the one who HITS the need: only one period may be open at a
 * time, so when work continues past its end date the period is extended — and he
 * is the one capturing when that happens. Previously MASTER/ADMIN only, which
 * stopped him at every period boundary waiting for an admin.
 *
 * Deliberately NOT SETTINGS_ROLES: that also gates "Autorizar pago" (closing the
 * period → the bank file), prices, holidays and séptimo amount. Worker directory
 * writes are WORKER_EDIT_ROLES and WORKER_CREATE_ROLES. Manuel prepares payroll;
 * he does not authorize it.
 * Creating a period stays on SETTINGS_ROLES too; this is date editing only.
 *
 * Note this DOES let MANAGER change a payout: extending across a Saturday moves
 * that week's séptimo into the period. That is the point — the period really did
 * run longer — and every edit is audited with the actor.
 */
export const PERIOD_DATES_ROLES: UserRole[] = ["MASTER", "ADMIN", "MANAGER"];

/**
 * Who may file a bug report ("Reportar"): EVERY authenticated role, including the
 * read-only ones. The mechanism exists precisely for the non-admin user who
 * notices a wrong number and today reports it by WhatsApp, with no URL and no
 * statement of what the number should have been. Leaving a role out of this list
 * 403s exactly the person the mechanism is for.
 *
 * Reading the reports is a different matter — /admin/reportes uses SETTINGS_ROLES,
 * because a report carries a screenshot of whatever the reporter was looking at.
 */
export const BUG_REPORT_ROLES: UserRole[] = [
  "MASTER",
  "ADMIN",
  "MANAGER",
  "FIELD",
  "CEO",
  "CFO",
  "CONSULTANT",
];

/**
 * Where a user lands after login. The current cosecha's Plan Anual for everyone
 * who can view it — resolved from lib/plan/plan-routes.ts so it follows the
 * season instead of pointing at a hardcoded year; FIELD (caporal, data entry
 * only — not in READ_ALL_ROLES) lands on the Planilla so they don't hit an
 * authorization error.
 */
export function landingPathForRole(role: UserRole): PlanRoutePath | "/planilla" {
  return READ_ALL_ROLES.includes(role) ? currentPlanRoute() : "/planilla";
}

/**
 * API route helper: returns 401/403 NextResponse if unauthorized.
 * Use in route handlers.
 */
export async function apiRequireRole(
  ...allowedRoles: UserRole[]
): Promise<AuthenticatedUser | NextResponse> {
  const user = await getCurrentUser();

  if (!user) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  if (!allowedRoles.includes(user.role)) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 });
  }

  return user;
}
