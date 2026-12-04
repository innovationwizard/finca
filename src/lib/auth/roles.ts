/** Plain role lists safe to import from client components. */

export const HARVEST_ROLE_NAMES = ["MASTER", "ADMIN", "FIELD", "MANAGER"] as const;
export const HARVEST_DESK_ROLE_NAMES = ["MASTER", "ADMIN", "MANAGER"] as const;
export const CUI_FALLBACK_ROLE_NAMES = ["FIELD", "MANAGER"] as const;
/** Optional document read while enrolling a temporal worker. */
export const DOCUMENT_READ_ROLE_NAMES = ["FIELD", "MANAGER", "MASTER"] as const;
