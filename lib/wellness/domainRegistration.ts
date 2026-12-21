// WELLNESS_COMPANY_REGISTRATION_V1 — only new domain-based registration/login.
import crypto from "crypto";
import nodemailer from "nodemailer";
import { fail, ok } from "@/lib/server/response";

export function companyIdValue(value: unknown) {
  const raw = String(value ?? "").trim();
  return /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
}
export function normalizedEmail(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}
const domainPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const publicDomains = new Set(["gmail.com","yahoo.com","yahoo.co.id","outlook.com","hotmail.com","live.com","icloud.com","aol.com","proton.me","protonmail.com","mail.com","gmx.com"]);
export function validCorporateDomain(d: string) {
  return d.length <= 253 && domainPattern.test(d) && !publicDomains.has(d);
}
export function validEmail(email: string) {
  const parts = email.split("@");
  return email.length <= 254 && parts.length === 2 && parts[0].length <= 64 &&
    /^[a-z0-9][a-z0-9._+-]*$/.test(parts[0]) && !parts[0].endsWith(".") &&
    !parts[0].includes("..") && domainPattern.test(parts[1]);
}
export function registrationDomains(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) return [];
  return [...new Set(value.map((item: string) => item.trim().toLowerCase().replace(/^@/, "")).filter(Boolean))];
}
export async function getRegistrationPolicy(supabase: any, companyId: number) {
  const { data, error } = await supabase.rpc("wellness_read_registration_policies_v2", { p_company: companyId });
  if (error || !Array.isArray(data) || data.length > 1) throw new Error("Metode pendaftaran belum tersedia.");
  return data[0] || { company_id: companyId, mode: "import_only", domains: [] };
}
type Purpose = "register" | "login";
function otpHash(companyId: number, purpose: Purpose, email: string, otp: string) {
  const secret = process.env.APP_SECRET;
  if (!secret || secret.length < 16 || ["harmony", "harmony-health-app"].includes(secret)) {
    throw new Error("Secure OTP configuration unavailable");
  }
  return crypto.createHmac("sha256", secret).update(JSON.stringify(["wellness-domain-otp-v1", companyId, purpose, email, otp])).digest("hex");
}
export async function issueDomainOtp(supabase: any, input: {
  companyId: number; purpose: Purpose; email: string; code?: string; name?: string; phone?: string;
}) {
  const { companyId, purpose, email } = input;
  if (!validEmail(email)) return fail("Email tidak valid.", 400);
  const code = purpose === "register" ? `WL-${companyId}-${crypto.randomBytes(8).toString("hex").toUpperCase()}` : input.code || "";
  const otp = String(crypto.randomInt(100000, 1000000));
  const hash = otpHash(companyId, purpose, email, otp);
  const host = process.env.SMTP_HOST || "smtp.office365.com";
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = String(process.env.SMTP_SECURE || "").toLowerCase() === "true";
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!user || !pass || !Number.isInteger(port) || port <= 0) return fail("Email OTP belum dikonfigurasi. Hubungi admin.", 503);
  const { data, error } = await supabase.rpc("wellness_issue_domain_otp_v1", {
    p_company: companyId, p_purpose: purpose, p_email: email, p_code: code,
    p_name: input.name || null, p_phone: input.phone || null, p_hash: hash,
  });
  if (error) throw error;
  if (!data?.ok) return fail(data?.message || "Permintaan OTP ditolak.", data?.rate_limited ? 429 : 400);
  const message = purpose === "register"
    ? "Jika email memenuhi syarat dan belum terdaftar, OTP dikirim. Jika sudah terdaftar, gunakan Login dengan email perusahaan."
    : "OTP sudah dikirim ke email perusahaan Anda. Cek inbox atau folder spam.";
  if (data.skip_email === true) return ok({ message });
  const transporter = nodemailer.createTransport({ host, port, secure, requireTLS: !secure, auth: { user, pass } });
  // Plain text; do not expose the OTP in the API even when legacy debug mode is enabled.
  await transporter.sendMail({
    from: process.env.SMTP_FROM || `inHARMONY Wellness <${user}>`,
    to: email,
    subject: purpose === "register" ? "Aktivasi Peserta Wellness" : "Kode OTP Portal Peserta Wellness",
    text: [
      "inHARMONY Wellness",
      purpose === "register" ? "Setelah aktivasi, login menggunakan email perusahaan dan OTP." : "",
      `Kode OTP: ${otp}`,
      "Berlaku 10 menit. Jangan bagikan kode OTP kepada siapa pun.",
      "Jika tidak meminta kode ini, abaikan email.",
    ].filter(Boolean).join("\n\n"),
  });
  return ok({ message });
}
export async function verifyDomainOtp(supabase: any, input: {
  companyId: number; purpose: Purpose; email: string; code?: string; otp: string;
}) {
  if (!validEmail(input.email) || !/^\d{6}$/.test(input.otp)) return { ok: false, message: "Email atau format OTP tidak valid." };
  const { data, error } = await supabase.rpc("wellness_verify_domain_otp_v1", {
    p_company: input.companyId, p_purpose: input.purpose, p_email: input.email,
    p_code: input.code || null, p_hash: otpHash(input.companyId, input.purpose, input.email, input.otp),
  });
  if (error) throw error;
  return data;
}
