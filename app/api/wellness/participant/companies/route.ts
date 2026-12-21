import { NextResponse } from "next/server";
import { isWellnessCompanyActive } from "@/lib/wellness/companyVisibility";
import { readFreshCompanyCatalog } from "@/lib/wellness/companyCatalogServer";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const runtime = "nodejs";
const marker = "WELLNESS_COMPANY_VISIBILITY_V4";
const headers = { "Cache-Control": "private, no-store, max-age=0", "CDN-Cache-Control": "no-store", "Vercel-CDN-Cache-Control": "no-store" };

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const fresh = await readFreshCompanyCatalog(supabase);
    let rows: any[];
    let source: "rpc_v4" | "legacy_query_fallback";
    if (fresh !== null) {
      rows = fresh;
      source = "rpc_v4";
    } else {
      // Only a failed RPC invokes the existing direct master query; never merge
      // stale data into a successful catalog. Retain legacy login availability.
      source = "legacy_query_fallback";
      const { data, error } = await supabase.from("wellness_companies").select("*").order("name", { ascending: true });
      if (error) throw error;
      const policies = await supabase.from("wellness_company_registration_policies").select("company_id,mode,domains");
      const policyByCompany = new Map<number, any>((policies.data || []).map((row: any) => [Number(row.company_id), row]));
      rows = (data || []).map((row: any) => ({
        ...row,
        registration_mode: policies.error ? "unavailable" : policyByCompany.get(Number(row.id))?.mode || "import_only",
        registration_domains: policies.error ? [] : policyByCompany.get(Number(row.id))?.domains || [],
      }));
    }
    // Allowlist only the existing public fields. Do not return master metadata,
    // inactive companies, participant data or connection details.
    const companies = rows.filter((row: any) => isWellnessCompanyActive(row?.is_active)).map((row: any) => ({
      id: Number(row.id || 0),
      name: String(row.name || "").trim(),
      registration_mode: row.registration_mode,
      registration_domains: row.registration_domains,
    })).filter((row: any) => Number.isSafeInteger(row.id) && row.id > 0 && row.name);
    return NextResponse.json({ ok: true, marker, auth_flow: "WELLNESS_EMAIL_ONLY_LOGIN_V1", self_target_flow: "WELLNESS_PARTICIPANT_SELF_TARGET_V1", source, companies }, { headers });
  } catch {
    return NextResponse.json({ ok: false, marker, message: "Daftar perusahaan gagal dimuat. Coba lagi.", companies: [] }, { status: 500, headers });
  }
}
