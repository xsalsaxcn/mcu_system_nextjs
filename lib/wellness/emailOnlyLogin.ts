// WELLNESS_EMAIL_ONLY_LOGIN_V1 — server only; current DB policy and company-scoped identity.
import crypto from "crypto";
import nodemailer from "nodemailer";
import { fail, ok } from "@/lib/server/response";
import { validEmail } from "@/lib/wellness/domainRegistration";
import { loadParticipantControl } from "@/lib/wellness/participantControls";

const genericMessage = "Jika email sudah terdaftar dan aktif, OTP dikirim ke email perusahaan. Jika belum terdaftar, gunakan Sign Up.";
export async function emailLoginContext(supabase: any, companyId: number, email: string) {
  const {data,error} = await supabase.rpc("wellness_email_login_context_v1", {p_company: companyId,p_email: validEmail(email) ? email : null});
  if (error || !["import_only","open_domain","unavailable"].includes(data?.mode)) throw new Error("Status metode login belum tersedia. Coba lagi.");
  return data as {mode: string; domain_allowed?: boolean; participant_id?: string};
}
function hash(companyId: number, email: string, otp: string) {
  const secret = process.env.APP_SECRET;
  if (!secret || secret.length < 16 || ["harmony","harmony-health-app"].includes(secret)) throw new Error("Secure OTP configuration unavailable");
  return crypto.createHmac("sha256",secret).update(JSON.stringify(["wellness-email-login-v1",companyId,email,otp])).digest("hex");
}
export async function requestEmailLogin(supabase: any,companyId: number,email: string,ctx: Awaited<ReturnType<typeof emailLoginContext>>) {
  if (!validEmail(email) || ctx.domain_allowed !== true) return fail("Email harus menggunakan domain perusahaan yang diizinkan.",400);
  if (!ctx.participant_id) return ok({message:genericMessage});
  const control = await loadParticipantControl(supabase,ctx.participant_id);
  if (!control.session_enabled) return ok({message:genericMessage});
  const host=process.env.SMTP_HOST || "smtp.office365.com", port=Number(process.env.SMTP_PORT || 587);
  const user=process.env.SMTP_USER, pass=process.env.SMTP_PASS, secure=String(process.env.SMTP_SECURE || "").toLowerCase()==="true";
  if (!user || !pass || !Number.isInteger(port) || port<=0) return fail("Email OTP belum dikonfigurasi. Hubungi admin.",503);
  const otp=String(crypto.randomInt(100000,1000000));
  const {data,error}=await supabase.rpc("wellness_issue_email_login_otp_v1", {p_company:companyId,p_email:email,p_participant:ctx.participant_id,p_hash:hash(companyId,email,otp)});
  if (error) throw error;
  if (!data?.ok) return fail(data?.rate_limited ? "Tunggu sebelum meminta OTP baru." : "Data atau metode login berubah. Muat ulang halaman.",data?.rate_limited?429:400);
  const transporter=nodemailer.createTransport({host,port,secure,requireTLS:!secure,auth:{user,pass}});
  await transporter.sendMail({from:process.env.SMTP_FROM || `inHARMONY Wellness <${user}>`,to:email,subject:"Kode OTP Portal Peserta Wellness",text:`Kode OTP: ${otp}\n\nBerlaku 10 menit. Jangan bagikan OTP kepada siapa pun. Abaikan email jika tidak meminta kode ini.`});
  return ok({message:genericMessage});
}
export async function verifyEmailLogin(supabase: any,companyId: number,email: string,otp: string,ctx: Awaited<ReturnType<typeof emailLoginContext>>) {
  if (!validEmail(email) || ctx.domain_allowed!==true || !ctx.participant_id || !/^\d{6}$/.test(otp)) return null;
  if (!(await loadParticipantControl(supabase,ctx.participant_id)).session_enabled) return null;
  const {data,error}=await supabase.rpc("wellness_verify_email_login_otp_v1",{p_company:companyId,p_email:email,p_participant:ctx.participant_id,p_hash:hash(companyId,email,otp)});
  if (error) throw error;
  if (!data?.ok || String(data.participant_id)!==ctx.participant_id) return null;
  const fresh=await emailLoginContext(supabase,companyId,email);
  if (fresh.mode!=="open_domain" || fresh.domain_allowed!==true || fresh.participant_id!==ctx.participant_id || !(await loadParticipantControl(supabase,ctx.participant_id)).session_enabled) return null;
  const {data:participant,error:lookupError}=await supabase.from("wellness_participants").select("id,code,name,email,phone,is_active,wellness_self_registered").eq("id",ctx.participant_id).eq("wellness_company_id",companyId).maybeSingle();
  if (lookupError) throw lookupError;
  return participant && Number(participant.is_active)===1 && String(participant.email || "").trim().toLowerCase()===email ? participant : null;
}
