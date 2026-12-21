import { NextRequest } from "next/server";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import { fail, ok } from "@/lib/server/response";
import { normalizePhone } from "@/lib/wellness/portalAuth";
import { companyIdValue, normalizedEmail, issueDomainOtp, verifyDomainOtp } from "@/lib/wellness/domainRegistration";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const companyId = companyIdValue(body.company_id);
    const email = normalizedEmail(body.email);
    if (!companyId) return fail("Pilih perusahaan yang valid.", 400);
    const supabase = getSupabaseAdmin();
    if (body.action === "request") {
      const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
      const phone = normalizePhone(body.phone);
      if (name.length < 2 || name.length > 160 || /[\x00-\x1f\x7f]/.test(name) || !/^\d{8,16}$/.test(phone)) return fail("Isi nama lengkap dan nomor HP valid.", 400);
      return await issueDomainOtp(supabase, { companyId, purpose: "register", email, name, phone });
    }
    if (body.action === "verify") {
      const result = await verifyDomainOtp(supabase, { companyId, purpose: "register", email, otp: String(body.otp ?? "").trim() });
      if (!result?.ok) return fail(result?.message || "OTP tidak valid.", 400);
      // No participant can be created until the SQL transaction verifies OTP and rechecks the company policy.
      if (!result.participant_id || !result.code) return fail("Status aktivasi belum terkonfirmasi. Hubungi admin.", 502);
      return ok({ code: result.code, message: "Pendaftaran berhasil. Login dengan email perusahaan dan OTP." });
    }
    return fail("Aksi tidak valid.", 400);
  } catch (error: any) {
    console.error("WELLNESS_DOMAIN_SIGNUP_V1", error?.code || "CONFIG_OR_DELIVERY");
    return fail("Pendaftaran belum dapat diproses. Hubungi admin atau tunggu sebelum meminta OTP baru.", 503);
  }
}
