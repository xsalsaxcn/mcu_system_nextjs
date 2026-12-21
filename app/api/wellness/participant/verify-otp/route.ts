// WELLNESS_COMPANY_ISOLATION_V126C_FINAL
// WELLNESS_PARTICIPANT_OTP_STRAVA_GFIT_V376
// WELLNESS_PARTICIPANT_VERIFY_SESSION_GUARD_V79F

import { NextRequest, NextResponse } from "next/server";
import { emailLoginContext, verifyEmailLogin } from "@/lib/wellness/emailOnlyLogin";
import { verifyDomainOtp } from "@/lib/wellness/domainRegistration";
import { fail } from "@/lib/server/response";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import { isWellnessCompanyActive } from "@/lib/wellness/companyVisibility";
import { readCompanyForPortalLogin } from "@/lib/wellness/companyCatalogServer";
import { clean, hashOtp, hashSecret, makePortalToken, normalizePhone, setPortalCookie } from "@/lib/wellness/portalAuth";
import { loadParticipantControl } from "@/lib/wellness/participantControls";

export const runtime = "nodejs";

async function createParticipantSession(supabase: any, participant: any) {
    const token = makePortalToken();
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString();
    const { error: sessionError } = await supabase.from("wellness_participant_sessions").insert({
      participant_id: participant.id,
      session_token_hash: hashSecret(`portal:${token}`),
      expires_at: expiresAt,
      created_at: new Date().toISOString(),
    });
    if (sessionError) throw sessionError;

    const res = NextResponse.json({ ok: true, participant, redirect: "/wellness/portal" });
    setPortalCookie(res, token);
    return res;
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));

  const companyId = Number(
    body?.company_id ||
      body?.wellness_company_id ||
      0,
  );

  if (!Number.isSafeInteger(companyId) || companyId <= 0) {
    return fail(
      "Perusahaan wajib dipilih.",
      400,
    );
  }

  const code = clean(body.code || body.employee_no || body.no_karyawan);
  const email = clean(body.email).toLowerCase();
  const phone = normalizePhone(body.phone || body.no_hp);
  const otp = clean(body.otp);

  if (!otp) return fail("OTP wajib diisi.", 400);

  try {
    const supabase = getSupabaseAdmin();
    // Apply the same company status used by the login dropdown. No OTP on inactive/missing companies.
    const { data: loginCompany, error: loginCompanyError } = await readCompanyForPortalLogin(supabase, companyId);
    if (loginCompanyError) return fail("Status perusahaan gagal diperiksa. Coba lagi.", 503);
    if (!loginCompany || !isWellnessCompanyActive(loginCompany.is_active)) return fail("Perusahaan belum aktif atau tidak ditemukan.", 403);
    try {
      const ctx = await emailLoginContext(supabase, companyId, email);
      if (ctx.mode === "open_domain") {
        const participant = await verifyEmailLogin(supabase, companyId, email, otp, ctx);
        if (!participant) return fail("OTP tidak valid, kedaluwarsa, atau akses tidak tersedia. Minta OTP baru.", 400);
        return await createParticipantSession(supabase, participant);
      }
      if (ctx.mode !== "import_only") return fail("Metode login belum tersedia.", 503);
    } catch (error: any) {
      console.error("WELLNESS_EMAIL_ONLY_LOGIN_VERIFY_V1", error?.code || "OTP_UNAVAILABLE");
      return fail("Verifikasi belum dapat diproses. Coba lagi atau hubungi admin.", 503);
    }
    if (!code) return fail("KODE wajib diisi.", 400);
    const { data: participant, error: participantError } = await supabase
      .from("wellness_participants")
      .select("id,code,name,email,phone,is_active,wellness_self_registered")
      .eq("code", code)
      .eq("wellness_company_id", companyId)
      .maybeSingle();

    if (participantError) throw participantError;
    if (!participant) return fail("Peserta Wellness tidak ditemukan.", 404);

    const control = await loadParticipantControl(supabase, participant.id);
    if (!control.session_enabled) {
      return fail("Session Wellness dinonaktifkan oleh Admin.", 403);
    }

    const storedEmail = clean(participant.email).toLowerCase();
    const storedPhone = normalizePhone(participant.phone);
    if (storedEmail && email && storedEmail !== email) return fail("Email tidak sesuai.", 400);
    if (storedPhone && phone && storedPhone !== phone) return fail("No HP tidak sesuai.", 400);

    if (participant.wellness_self_registered === true) {
      if (participant.is_active === 0 || participant.is_active === false || !email || email !== storedEmail) return fail("Data login tidak sesuai.", 403);
      const result = await verifyDomainOtp(supabase, { companyId, purpose: "login", email, code, otp });
      if (!result?.ok || String(result.participant_id) !== String(participant.id)) return fail(result?.message || "OTP tidak valid.", 400);
    } else {
    const { data: otpRow, error: otpError } = await supabase
      .from("wellness_signup_otps")
      .select("id,otp_hash,expires_at,used_at,attempts")
      .eq("participant_id", participant.id)
      .eq("employee_no", code)
      .is("used_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (otpError) throw otpError;
    if (!otpRow) return fail("OTP tidak ditemukan atau sudah digunakan.", 400);
    if (otpRow.expires_at && new Date(otpRow.expires_at).getTime() < Date.now()) return fail("OTP sudah kedaluwarsa.", 400);
    if (Number(otpRow.attempts || 0) >= 5) return fail("OTP terkunci karena terlalu banyak percobaan.", 429);

    const isMatch = hashOtp(otp) === otpRow.otp_hash;
    if (!isMatch) {
      await supabase.from("wellness_signup_otps").update({ attempts: Number(otpRow.attempts || 0) + 1 }).eq("id", otpRow.id);
      return fail("OTP salah.", 400);
    }

    await supabase.from("wellness_signup_otps").update({ used_at: new Date().toISOString() }).eq("id", otpRow.id);

    }

    return await createParticipantSession(supabase, participant);
  } catch (error: any) {
    return fail(error?.message || "Gagal verifikasi OTP Wellness.", 500);
  }
}
