// WELLNESS_MULTI_COMPANY_ONBOARDING_V1
// Only the company structure is provisioned. No participant or historical rows are copied.
export function canCreateWellnessCompany(role: unknown) {
  return ["admin", "super_admin", "wellness_admin"].includes(String(role ?? "").trim().toLowerCase());
}

export function normalizeCompanyName(value: unknown) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

export function validCompanyName(name: string) {
  return name.length >= 2 && name.length <= 160 && !/[\x00-\x1f\x7f]/.test(name);
}

function positiveId(value: unknown) {
  const raw = String(value ?? "").trim();
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

function active(value: unknown) {
  return value == null || value === true || value === 1 || value === "1";
}

// Validate before ANY import/group writes. Never resolve a group by global name.
export async function validateCompanyScope(
  supabase: any,
  companyValue: unknown,
  kelompokValue?: unknown,
  groupValue?: unknown,
): Promise<string | null> {
  const companyId = positiveId(companyValue);
  const kelompokId = positiveId(kelompokValue);
  const groupId = positiveId(groupValue);
  if (!companyId) return "Perusahaan tujuan wajib valid.";
  if (String(kelompokValue ?? "").trim() && !kelompokId) return "ID kelompok tidak valid.";
  if (String(groupValue ?? "").trim() && !groupId) return "ID group tidak valid.";

  const { data: company, error: companyError } = await supabase
    .from("wellness_companies").select("id,is_active").eq("id", companyId).maybeSingle();
  if (companyError) throw companyError;
  if (!company || !active(company.is_active)) return "Perusahaan tujuan tidak ditemukan atau nonaktif.";

  if (kelompokId) {
    const { data, error } = await supabase.from("wellness_group_units")
      .select("id,company_id,parent_id,unit_type,is_active").eq("id", kelompokId).maybeSingle();
    if (error) throw error;
    if (!data || Number(data.company_id) !== companyId || String(data.unit_type).toLowerCase() !== "kelompok" || !active(data.is_active))
      return "Kelompok tidak berada di perusahaan tujuan atau nonaktif.";
  }
  if (groupId) {
    const { data, error } = await supabase.from("wellness_group_units")
      .select("id,company_id,parent_id,unit_type,is_active").eq("id", groupId).maybeSingle();
    if (error) throw error;
    if (!data || Number(data.company_id) !== companyId || String(data.unit_type).toLowerCase() !== "group" || !active(data.is_active))
      return "Group tidak berada di perusahaan tujuan atau nonaktif.";
    if (kelompokId && Number(data.parent_id) !== kelompokId)
      return "Group tidak berada di bawah kelompok yang dipilih.";
    // Existing Group-only imports remain supported; validate the stored parent too.
    if (!kelompokId) {
      const parentId = positiveId(data.parent_id);
      if (!parentId) return "Group tidak memiliki kelompok induk yang valid.";
      const { data: parent, error: parentError } = await supabase.from("wellness_group_units")
        .select("id,company_id,unit_type,is_active").eq("id", parentId).maybeSingle();
      if (parentError) throw parentError;
      if (!parent || Number(parent.company_id) !== companyId ||
          String(parent.unit_type).toLowerCase() !== "kelompok" || !active(parent.is_active))
        return "Kelompok induk group tidak berada di perusahaan tujuan atau nonaktif.";
    }
  }
  return null;
}
