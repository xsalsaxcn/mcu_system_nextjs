// WELLNESS_COMPANY_CATALOG_RPC_V4 — server-side only.
// Call the SELECT-only DB RPC via POST (the Supabase JS default). Do not
// cache or synthesize companies; a successful empty response is authoritative.
type CatalogRow = {
  id: number;
  name: string;
  is_active: unknown;
  code?: string | null;
  slug?: string | null;
  registration_mode?: string;
  registration_domains?: string[];
};

export async function readFreshCompanyCatalog(supabase: any, companyId: number | null = null): Promise<CatalogRow[] | null> {
  try {
    const { data, error } = await supabase.rpc("wellness_read_company_catalog_v4", { p_company_id: companyId });
    if (error || data?.marker !== "WELLNESS_COMPANY_CATALOG_RPC_V4" || !Array.isArray(data?.rows)) return null;
    const rows = data.rows;
    if (rows.some((row: any) => !row || !Number.isSafeInteger(Number(row.id)) || Number(row.id) <= 0 ||
      typeof row.name !== "string" || !row.name.trim() || !Object.prototype.hasOwnProperty.call(row, "is_active") ||
      (companyId !== null && Number(row.id) !== companyId))) return null;
    if (new Set(rows.map((row: any) => Number(row.id))).size !== rows.length) return null;
    return rows.map((row: any) => ({
      id: Number(row.id), name: row.name.trim(), is_active: row.is_active,
      code: typeof row.code === "string" ? row.code : null,
      slug: typeof row.slug === "string" ? row.slug : null,
      registration_mode: row.registration_mode === "open_domain" ? "open_domain" : row.registration_mode === "import_only" ? "import_only" : "unavailable",
      registration_domains: Array.isArray(row.registration_domains) ? row.registration_domains.filter((d: unknown) => typeof d === "string") : [],
    }));
  } catch {
    // No internal credentials, DB details or exceptions are returned to users.
    return null;
  }
}

// For OTP: negative results from the fresh catalog must not fall back to a
// possibly stale row. On RPC failure only, preserve prior scoped lookup.
export async function readCompanyForPortalLogin(supabase: any, companyId: number): Promise<{ data: any; error: any }> {
  const rows = await readFreshCompanyCatalog(supabase, companyId);
  if (rows !== null) return { data: rows[0] ?? null, error: null };
  return await supabase.from("wellness_companies").select("id,is_active").eq("id", companyId).maybeSingle();
}
