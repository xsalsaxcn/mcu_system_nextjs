// WELLNESS_COMPANY_VISIBILITY_V2
// Preserve legacy null status and explicit active values; never expose inactive/unknown companies.
export function isWellnessCompanyActive(value: unknown): boolean {
  return value == null || value === true || value === 1 ||
    (typeof value === "string" && ["1","true"].includes(value.trim().toLowerCase()));
}
