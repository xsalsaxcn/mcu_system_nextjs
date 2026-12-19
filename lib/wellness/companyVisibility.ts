// WELLNESS_COMPANY_VISIBILITY_V2
// Preserve legacy null status and explicit active values; never expose inactive/unknown companies.
export function isWellnessCompanyActive(value: unknown): boolean {
  return value == null || value === true || value === 1 ||
    (typeof value === "string" && ["1","true"].includes(value.trim().toLowerCase()));
}

// The reviewed schema uses integer 0/1. No unknown status is silently activated.
export function isWellnessCompanyExplicitlyInactive(value: unknown): boolean {
  return value === 0 || value === "0";
}

export const WELLNESS_COMPANY_LIST_URL = "/api/wellness/participant/companies?v=portal-v3";

export function isListedWellnessCompany(companies: any[], companyId: unknown): boolean {
  const id = String(companyId ?? "").trim();
  return /^[1-9]\d*$/.test(id) && companies.some(row => String(row?.id) === id);
}
