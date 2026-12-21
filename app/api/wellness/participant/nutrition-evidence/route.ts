// WELLNESS_COMPANY_NUTRITION_ROUTING_V1 — private evidence; no anonymous or signed public links.
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import { getSessionUser } from "@/lib/server/session";
import { getParticipantFromPortalSession } from "@/lib/wellness/portalAuth";
import { canCreateWellnessCompany } from "@/lib/wellness/companyOnboarding";
import { buildCoachGroupUnitMap, canCoachAccessParticipant } from "@/lib/wellness/coachGroupAccess";
import { NUTRITION_BUCKET } from "@/lib/wellness/companyNutritionRoute";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const deny=()=>NextResponse.json({ok:false,message:"Foto tidak tersedia atau akses ditolak."},{status:404,headers:{"Cache-Control":"private,no-store"}});
export async function GET(req:NextRequest){
 try {
  const companyId=Number(req.nextUrl.searchParams.get("company")), submission=req.nextUrl.searchParams.get("submission")||"";
  if(!Number.isSafeInteger(companyId)||companyId<=0||companyId===2||!/^[A-Za-z0-9_-]{8,160}$/.test(submission))return deny();
  const supabase=getSupabaseAdmin();
  const slot=await supabase.from("wellness_company_nutrition_slots").select("participant_id,evidence_path,state").eq("company_id",companyId).eq("submission_id",submission).eq("state","active").maybeSingle();
  if(slot.error||!slot.data?.evidence_path)return deny();
  const owner=await supabase.from("wellness_participants").select("*").eq("id",slot.data.participant_id).eq("wellness_company_id",companyId).maybeSingle();
  if(owner.error||!owner.data)return deny();
  const path=String(slot.data.evidence_path);
  if(!path.startsWith(companyId+"/"+owner.data.id+"/")||!/^[0-9]+\/[0-9]+\/[0-9a-f]{64}\/[0-9a-f]{64}\.(jpg|png|webp)$/.test(path))return deny();
  let allowed=false;
  const participant=await getParticipantFromPortalSession(supabase,req);
  if(participant&&Number(participant.id)===Number(owner.data.id)&&Number(participant.wellness_company_id)===companyId)allowed=true;
  const user=getSessionUser(req);
  if(user&&canCreateWellnessCompany(user.role))allowed=true;
  if(!allowed){
   const token=req.cookies.get("wellness_coach_session")?.value;
   if(token){
    const session=await supabase.from("wellness_coach_auth_sessions").select("*, coach:wellness_coach_users(*)").eq("session_token",token).gt("expires_at",new Date().toISOString()).maybeSingle();
    const coach:any=session.data?.coach;
    if(!session.error&&coach&&coach.is_active!==false){
     const [assignments,units]=await Promise.all([
      supabase.from("wellness_coach_group_assignments").select("*").eq("coach_user_id",coach.id).eq("is_active",true),
      supabase.from("wellness_group_units").select("*").eq("company_id",companyId).limit(5000)
     ]);
     if(!assignments.error&&!units.error)allowed=canCoachAccessParticipant(owner.data,assignments.data||[],buildCoachGroupUnitMap(units.data||[]));
    }
   }
  }
  if(!allowed)return deny();
  const result=await supabase.storage.from(NUTRITION_BUCKET).download(path);
  if(result.error||!result.data)return deny();
  const contentType=path.endsWith(".jpg")?"image/jpeg":path.endsWith(".png")?"image/png":"image/webp";
  return new Response(await result.data.arrayBuffer(),{headers:{"Content-Type":contentType,"Cache-Control":"private,no-store","X-Content-Type-Options":"nosniff","Content-Disposition":"inline"}});
 }catch{return deny();}
}
