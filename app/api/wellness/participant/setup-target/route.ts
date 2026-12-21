// WELLNESS_PARTICIPANT_SELF_TARGET_V1
import {NextRequest,NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/server/supabaseAdmin";
import {getPortalToken,hashSecret} from "@/lib/wellness/portalAuth";
import {selfTargetContext,currentSelfTargets,ownTimeline,calculateSelfTarget,validateSelfTargetChanges,todayWib,loadSelfTargetBmiProfile} from "@/lib/wellness/participantSelfTarget";
export const dynamic="force-dynamic";
export const fetchCache="force-no-store";
export const runtime="nodejs";
function json(value:any,status=200){return NextResponse.json(value,{status,headers:{"Cache-Control":"private,no-store,max-age=0","Vercel-CDN-Cache-Control":"no-store"}});}
function sessionHash(req:NextRequest){const token=getPortalToken(req);return token?hashSecret(`portal:${token}`):"";}
function version(ctx:any){return [ctx.head,ctx.master_fingerprint,ctx.policy_revision].join(":");}
function validData(ctx:any){return ctx.participant?.id && Array.isArray(ctx.notes) && typeof ctx.head==="string" && typeof ctx.master_fingerprint==="string" && typeof ctx.policy_revision==="string";}
function publicData(ctx:any){
 const timeline=ownTimeline(ctx);
 const last=ctx.notes.filter((n:any)=>String(n.self_target_owner_id)===String(ctx.participant.id)&&n.topic==="Target Wellness - Mandiri").sort((a:any,b:any)=>Number(b.id)-Number(a.id))[0];
 return {targets:currentSelfTargets(ctx),effective_date:todayWib(),version:version(ctx),last_self_update:last?{date:last.session_date,comment:last.self_target_comment||""}:null,
 revisions:timeline.revisions.slice(-12).reverse().map(r=>({date:r.effective_from,scope:r.source_topic==="Target Wellness - Mandiri"?"Mandiri":"Coach / Program",values:r.values}))};
}
export async function GET(req:NextRequest){
 try{
  const supabase=getSupabaseAdmin();
  const accessOnly=req.nextUrl.searchParams.get("access")==="1";
  const token=sessionHash(req);
  if(!token)return json({ok:false,enabled:false,message:"Session peserta belum aktif."},401);
  const ctx=await selfTargetContext(supabase,token,!accessOnly);
  if(!ctx.authenticated)return json({ok:false,enabled:false,message:"Session peserta belum aktif."},401);
  if(accessOnly)return json({ok:true,enabled:ctx.enabled,marker:"WELLNESS_PARTICIPANT_SELF_TARGET_V1"});
  if(!ctx.enabled)return json({ok:false,enabled:false,message:"Setup Target tidak tersedia untuk metode pendaftaran perusahaan ini."},403);
  if(!validData(ctx))return json({ok:false,message:"Riwayat target belum dapat dimuat. Hubungi admin."},503);
  const bmi_profile=await loadSelfTargetBmiProfile(supabase,ctx.participant);
  return json({ok:true,enabled:true,...publicData(ctx),bmi_profile});
 }catch(e){return json({ok:false,enabled:false,message:"Setup Target belum tersedia. Hubungi admin."},503);}
}
export async function POST(req:NextRequest){
 try{
  // No cross-origin mutation; portal cookies are the only identity.
  const origin=req.headers.get("origin");
  if(origin && origin!==req.nextUrl.origin)return json({ok:false,message:"Origin tidak sesuai."},403);
  const token=sessionHash(req);
  if(!token)return json({ok:false,message:"Session peserta belum aktif."},401);
  const body=await req.json().catch(()=>null);
  if(!body||typeof body!=="object" || ("participant_id" in body) || ("company_id" in body) || ("coach_user_id" in body) || ("session_date" in body))return json({ok:false,message:"Permintaan tidak valid."},400);
  if(!["calculate","save"].includes(body.action))return json({ok:false,message:"Aksi tidak valid."},400);
  const supabase=getSupabaseAdmin();
  const ctx=await selfTargetContext(supabase,token,true);
  if(!ctx.authenticated)return json({ok:false,message:"Session peserta belum aktif."},401);
  if(!ctx.enabled)return json({ok:false,message:"Setup Target tidak diizinkan."},403);
  if(!validData(ctx))return json({ok:false,message:"Riwayat target belum siap."},503);
  if(body.version!==version(ctx))return json({ok:false,message:"Target atau pengaturan sudah berubah. Muat ulang Setup Target."},409);
  const calc=await calculateSelfTarget(supabase,ctx.participant,body.profile||{});
  if(body.action==="calculate")return json({ok:true,...calc});
  let changes;
  try{changes=validateSelfTargetChanges(body.targets,currentSelfTargets(ctx),calc,Number(body.month??-1));}
  catch(e:any){return json({ok:false,message:e.message||"Target tidak valid."},400);}
  if(!Object.keys(changes).length)return json({ok:true,verified:true,unchanged:true,message:"Tidak ada perubahan target.",...publicData(ctx)});
  const comment=typeof body.comment==="string"?body.comment.trim():"";
  if(comment.length>500)return json({ok:false,message:"Catatan maksimal 500 karakter."},400);
  const {data,error}=await supabase.rpc("wellness_save_self_target_v1",{
   p_session_hash:token,p_expected_head:ctx.head,p_expected_master:ctx.master_fingerprint,p_expected_policy:ctx.policy_revision,
   p_targets:changes,p_baseline:ownTimeline(ctx).fallback,p_comment:comment
  });
  if(error)throw error;
  if(!data?.ok)return json({ok:false,message:"Target tidak dapat disimpan. Setting atau data berubah; muat ulang sebelum mencoba lagi."},409);
  // Read back through the same effective-date helper. Never claim verification if read-back fails.
  try{
   const after=await selfTargetContext(supabase,token,true);
   if(after.enabled && validData(after)){
    const actual=currentSelfTargets(after);
    const committed=after.notes.some((n:any)=>String(n.id)===String(data.note_id)&&String(n.self_target_owner_id)===String(after.participant.id));
    const verified=committed&&Object.entries(changes).every(([k,v])=>Math.abs(Number(actual[k as keyof typeof actual])-Number(v))<0.00001);
    return json({ok:true,verified,message:verified?"Target tersimpan dan terverifikasi. Berlaku mulai hari ini (WIB).":"Target tercatat, tetapi pembacaan ulang belum sesuai. Muat ulang sebelum mencoba lagi.",...publicData(after)});
   }
  }catch{}
  return json({ok:true,verified:false,message:"Penyimpanan tercatat. Verifikasi belum selesai; muat ulang sebelum mengirim ulang."});
 }catch(e:any){console.error("WELLNESS_PARTICIPANT_SELF_TARGET_V1",e?.code||"UNAVAILABLE");return json({ok:false,message:"Setup Target belum dapat diproses. Hubungi admin."},503);}
}
