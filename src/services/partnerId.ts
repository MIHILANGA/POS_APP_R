/**
 * Helper to check if a partner/customer ID is a temporary offline-created ID.
 * Supports string temporary IDs (e.g. "temp_1715951234567"), temporary client IDs ("c-12345"),
 * NaNs, and large numeric timestamps exceeding 1 billion.
 */
export function isTemporaryId(id: any): boolean {
  if (id == null) {
    return false;
  }
  
  const idStr = String(id).trim();
  if (idStr.startsWith('temp_') || idStr.startsWith('c-')) {
    return true;
  }
  
  const num = Number(id);
  if (Number.isNaN(num)) {
    return true;
  }
  
  return num > 1000000000;
}

/**
 * Resolves the partner ID for Odoo syncing.
 * If the ID is null/falsy, returns false (representing a walk-in / anonymous customer).
 * If the ID is temporary, throws an error to block the sync.
 * If the ID is a valid database ID but overflows PostgreSQL 32-bit signed integer limits, throws an error.
 */
export function resolvePartnerIdForSync(partnerId: any): number | false {
  if (!partnerId) {
    return false;
  }

  if (isTemporaryId(partnerId)) {
    throw new Error(`Partner ID ${partnerId} is not confirmed in Odoo yet`);
  }

  const num = Number(partnerId);
  if (num > 2147483647) {
    throw new Error(`Partner ID ${partnerId} is invalid (exceeds signed 32-bit integer limit)`);
  }

  return num;
}
