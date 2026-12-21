import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSessionUser } from "@/lib/server/session";
import { getParticipantFromPortalSession } from "@/lib/wellness/portalAuth";
import { postToWellnessWebhook } from "@/lib/wellness/googleSheetWebhook";
import { companyActorPayload, resolveCompanyPortalContext } from "@/lib/wellness/companyAuth";

// WELLNESS_SUPPORT_CHAT_GOOGLE_SHEET_V61
// WELLNESS_COMPANY_SUPPORT_ACTOR_V78
// WELLNESS_SUPPORT_CONTEXT_PRIORITY_V79F
// Server-only authentication + webhook bridge for technical support chat.
// Chat content lives in Google Sheet; attachments live in Google Drive.

export type SupportActorType = "participant" | "coach" | "company" | "admin";

export type SupportActor = {
  type: SupportActorType;
  id: string;
  name: string;
  code: string;
  company: string;
  group: string;
  email: string;
  isAdmin: boolean;
};

function clean(value: any) {
  return String(value ?? "").trim();
}

function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE;

  if (!url || !key) throw new Error("Supabase admin env is missing.");

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const SUPPORT_ADMIN_ROLES = new Set([
  "admin",
  "super_admin",
  "supervisor",
  "doctor",
  "wellness_admin",
]);

function sessionAdminActor(request: NextRequest): SupportActor | null {
  const user: any = getSessionUser(request);
  const role = clean(user?.role).toLowerCase();
  if (!user || !SUPPORT_ADMIN_ROLES.has(role)) return null;

  return {
    type: "admin",
    id: clean(user.id || user.user_id || user.email || user.username || role),
    name: clean(user.full_name || user.name || user.username || user.email) || "Admin Wellness",
    code: clean(user.username || user.employee_code),
    company: "inHARMONY",
    group: "Wellness Admin",
    email: clean(user.email),
    isAdmin: true,
  };
}

async function participantActor(request: NextRequest): Promise<SupportActor | null> {
  const supabase = adminClient();
  const participant: any = await getParticipantFromPortalSession(supabase, request);
  if (!participant) return null;

  return {
    type: "participant",
    id: clean(participant.id || participant.participant_id),
    name: clean(participant.name || participant.participant_name || participant.full_name) || "Peserta Wellness",
    code: clean(participant.code || participant.employee_code || participant.no_karyawan),
    company: clean(participant.company || participant.company_name),
    group: clean(participant.group_name || participant.kelompok || participant.group_unit_name),
    email: clean(participant.email),
    isAdmin: false,
  };
}

async function companyActor(request: NextRequest): Promise<SupportActor | null> {
  const requestedContext = clean(
    request.headers.get("x-wellness-actor-context") ||
      request.nextUrl.searchParams.get("actor_context"),
  ).toLowerCase();
  if (requestedContext !== "company") return null;

  const context = await resolveCompanyPortalContext(request);
  if (!context.company) return null;
  return companyActorPayload(context);
}

async function coachActor(request: NextRequest): Promise<SupportActor | null> {
  const token = request.cookies.get("wellness_coach_session")?.value || "";
  if (!token) return null;

  const supabase = adminClient();
  const { data, error } = await supabase
    .from("wellness_coach_auth_sessions")
    .select("*, coach:wellness_coach_users(*)")
    .eq("session_token", token)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  const coach: any = data?.coach;
  if (error || !coach || coach.is_active === false) return null;

  return {
    type: "coach",
    id: clean(coach.id),
    name: clean(coach.name || coach.full_name || coach.email) || "Coach Wellness",
    code: clean(coach.code || coach.employee_code),
    company: clean(coach.company || coach.company_name) || "inHARMONY",
    group: "Coach Wellness",
    email: clean(coach.email),
    isAdmin: false,
  };
}

export async function getSupportActor(request: NextRequest): Promise<SupportActor | null> {
  // WELLNESS_SUPPORT_EXPLICIT_ROLE_CONTEXT_V79F
  // WELLNESS_SUPPORT_EXPLICIT_ACTOR_V79P
  // Shared Android WebView can retain Participant, Coach, Company, and Admin
  // cookies at the same time. The caller therefore declares its active portal
  // role so another valid cookie cannot hijack profile/support requests.
  const requestedContext = clean(
    request.headers.get("x-wellness-actor-context") ||
      request.nextUrl.searchParams.get("actor_context"),
  ).toLowerCase();

  if (requestedContext === "company") {
    try {
      return await companyActor(request);
    } catch {
      return null;
    }
  }

  if (requestedContext === "participant") {
    try {
      return await participantActor(request);
    } catch {
      return null;
    }
  }

  if (requestedContext === "coach") {
    try {
      return await coachActor(request);
    } catch {
      return null;
    }
  }

  if (requestedContext === "admin") {
    return sessionAdminActor(request);
  }

  // Backward-compatible fallback for older pages that do not send context.
  try {
    const company = await companyActor(request);
    if (company) return company;
  } catch {
    // Continue with participant/coach/admin resolution.
  }

  try {
    const participant = await participantActor(request);
    if (participant) return participant;
  } catch {
    // Continue to coach session lookup.
  }

  try {
    const coach = await coachActor(request);
    if (coach) return coach;
  } catch {
    // Continue to Admin session lookup.
  }

  return sessionAdminActor(request);
}

export function getSupportAdminActor(request: NextRequest): SupportActor | null {
  return sessionAdminActor(request);
}

export function actorWebhookPayload(actor: SupportActor) {
  return {
    actorType: actor.type,
    actorId: actor.id,
    actorName: actor.name,
    actorCode: actor.code,
    actorCompany: actor.company,
    actorGroup: actor.group,
    actorEmail: actor.email,
  };
}

export async function postSupportWebhook(action: string, payload: Record<string, any> = {}) {
  // New company support/profile records cannot fall through to the Guntner workbook.
  // Legacy support is preserved; new-company support/profile integration is not activated in this nutrition release.
  if(action.startsWith("companyCoach") && payload.companyId && Number(payload.companyId)!==2)
    throw new Error("Routing chat perusahaan belum aktif.");
  if(payload.actorType==="company" && payload.actorId && Number(payload.actorId)!==2)
    throw new Error("Routing profil/support perusahaan belum aktif.");
  if(payload.actorType==="participant"){
    const ids=(Array.isArray(payload.actorIds)?payload.actorIds:payload.actorId?[payload.actorId]:[]).map(Number).filter((id:number)=>Number.isSafeInteger(id)&&id>0);
    if(ids.length){
      const allowed:number[]=[];
      const supabase=adminClient();
      for(let start=0;start<ids.length;start+=200){
        const r=await supabase.from("wellness_participants").select("id").eq("wellness_company_id",2).in("id",ids.slice(start,start+200));
        if(r.error)throw new Error("Scope support belum terkonfirmasi.");
        allowed.push(...(r.data||[]).map((p:any)=>Number(p.id)));
      }
      if(Array.isArray(payload.actorIds)){
        if(!allowed.length)return {ok:true,profiles:[]};
        payload={...payload,actorIds:allowed.map(String)};
      }else if(!allowed.includes(Number(payload.actorId)))throw new Error("Routing profil/support peserta belum aktif.");
    }else if(Array.isArray(payload.actorIds))return {ok:true,profiles:[]};
  }

  return postToWellnessWebhook({
    action,
    marker: "WELLNESS_SUPPORT_CHAT_GOOGLE_SHEET_V61",
    ...payload,
  });
}
