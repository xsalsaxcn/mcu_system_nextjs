import { NextResponse } from "next/server";
import { isWellnessCompanyActive } from "@/lib/wellness/companyVisibility";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// WELLNESS_COMPANY_VISIBILITY_V3
// Daftar perusahaan aktif untuk login Portal Peserta.

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();

    const { data, error } = await supabase
      .from("wellness_companies")
      .select("id,name,is_active")
      .order("name", {
        ascending: true,
      });

    if (error) {
      throw error;
    }

    const policies = await supabase.from("wellness_company_registration_policies").select("company_id,mode,domains");
    // Legacy login dropdown remains usable when policy loading fails; signup itself fails closed.
    const policyByCompany = new Map<number, any>((policies.data || []).map((row: any) => [Number(row.company_id), row]));
    const companies = (data || [])
      .filter((row: any) =>
        isWellnessCompanyActive(row?.is_active),
      )
      .map((row: any) => ({
        id: Number(row?.id || 0),
        registration_mode: policies.error ? "unavailable" : policyByCompany.get(Number(row.id))?.mode || "import_only",
        registration_domains: policies.error ? [] : policyByCompany.get(Number(row.id))?.domains || [],
        name: String(
          row?.name || "",
        ).trim(),
      }))
      .filter(
        (row: any) =>
          Number.isSafeInteger(row.id) && row.id > 0 &&
          row.name,
      );

    return NextResponse.json({
      ok: true,
      marker:
        "WELLNESS_COMPANY_VISIBILITY_V3",
      companies,
    }, { headers: { "Cache-Control": "private, no-store, max-age=0", "CDN-Cache-Control": "no-store", "Vercel-CDN-Cache-Control": "no-store" } });
  } catch (error: any) {
    return NextResponse.json(
      {
        ok: false,
        marker:
          "WELLNESS_COMPANY_VISIBILITY_V3",
        message:
          "Daftar perusahaan gagal dimuat. Coba lagi.",
        companies: [],
      },
      {
        status: 500,
        headers: { "Cache-Control": "private, no-store, max-age=0", "CDN-Cache-Control": "no-store", "Vercel-CDN-Cache-Control": "no-store" },
      },
    );
  }
}
