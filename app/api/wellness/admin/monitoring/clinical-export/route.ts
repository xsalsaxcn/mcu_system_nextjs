// WELLNESS_ADMIN_MONITORING_CLINICAL_EXPORT_V3
// Lightweight clinical-only export helper.
// IMPORTANT: It does NOT call loadWellnessMemberMonitoring and does not
// recalculate monitoring/streak/point/target/activity data.

import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/server/session";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import {
  buildCoachGroupUnitMap,
  canonicalParticipantGroupName,
  dedupeCoachParticipants,
} from "@/lib/wellness/coachGroupAccess";
import { fetchWellnessGoogleSheetRows } from "@/lib/wellness/googleSheetResponses";
import { resolveCanonicalClinicalHistory } from "@/lib/wellness/canonicalClinicalHistory";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const ROLES = new Set(["admin","super_admin","supervisor","doctor","wellness_admin"]);

function clean(value:any){return String(value??"").trim()}
function num(value:any){const n=Number(value);return Number.isFinite(n)?n:0}
function active(value:any){
 return ![false,0,"0","false","inactive","nonaktif"].includes(
  typeof value==="string"?value.toLowerCase():value
 )
}
function codeOf(row:any){
 return clean(row?.code||row?.employee_code||row?.participant_code||row?.kode_karyawan||row?.no_karyawan||row?.nik)
}
function nameOf(row:any){
 return clean(row?.name||row?.employee_name||row?.full_name||row?.nama||"-")
}
function validDate(value:any){
 const text=clean(value);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(text))return false;
 const d=new Date(`${text}T00:00:00Z`);
 return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===text
}
function parseIds(value:any){
 return [...new Set(clean(value).split(",").map(v=>Number(v)).filter(v=>Number.isInteger(v)&&v>0))]
}
function chunks<T>(rows:T[],size:number){
 const out:T[][]=[];for(let i=0;i<rows.length;i+=size)out.push(rows.slice(i,i+size));return out
}
async function pagedRows(supabase:any,table:string,ids:number[],dateColumn:string){
 const all:any[]=[];
 for(const idChunk of chunks(ids,80)){
  let offset=0;
  for(;;){
   const result=await supabase.from(table).select("*").in("participant_id",idChunk)
    .order(dateColumn,{ascending:true,nullsFirst:false}).range(offset,offset+999);
   if(result.error)throw result.error;
   const rows=result.data||[];all.push(...rows);
   if(rows.length<1000)break;
   offset+=1000;
   if(offset>=100000)throw new Error(`${table} melewati safety cap export.`)
  }
 }
 return all
}
function latestWith(rows:any[],field:string){
 return [...(rows||[])].reverse().find(
  row=>row?.[field]!==null&&row?.[field]!==undefined&&clean(row?.[field])!==""
 )
}
function sourceOf(row:any){
 return clean(row?._canonical_source||row?.source||row?.raw_payload?.source||row?.history_type||row?.visit_label)
}

export async function GET(request:NextRequest){
 try{
  const user:any=getSessionUser(request);
  if(!user)return NextResponse.json({ok:false,message:"Session Admin belum aktif."},{status:401});
  if(!ROLES.has(clean(user.role).toLowerCase()))
   return NextResponse.json({ok:false,message:"Akun ini tidak memiliki akses Portal Admin."},{status:403});

  const from=clean(request.nextUrl.searchParams.get("from"));
  const to=clean(request.nextUrl.searchParams.get("to"));
  const ids=parseIds(request.nextUrl.searchParams.get("ids"));
  if(!validDate(from)||!validDate(to)||from>to)
   return NextResponse.json({ok:false,message:"Range tanggal export tidak valid."},{status:400});
  if(!ids.length||ids.length>1000)
   return NextResponse.json({ok:false,message:"Daftar peserta export tidak valid."},{status:400});

  const supabase=getSupabaseAdmin();
  const [participantResult,companyResult,groupResult]=await Promise.all([
   supabase.from("wellness_participants").select("*").in("id",ids).limit(Math.max(ids.length,1)),
   supabase.from("wellness_companies").select("id,name,is_active").limit(2000),
   supabase.from("wellness_group_units").select("*").limit(5000),
  ]);
  if(participantResult.error)throw participantResult.error;
  if(companyResult.error)throw companyResult.error;
  if(groupResult.error)throw groupResult.error;

  const requested=new Set(ids);
  const participants=dedupeCoachParticipants(participantResult.data||[])
   .filter((row:any)=>active(row?.is_active))
   .filter((row:any)=>requested.has(num(row?.id)));

  const participantIds=participants.map((row:any)=>num(row?.id));
  const groupMap=buildCoachGroupUnitMap(groupResult.data||[]);
  const companyMap=new Map<number,string>(
   (companyResult.data||[]).map((row:any)=>[num(row?.id),clean(row?.name)])
  );

  const [checkups,miniMcu,weights]=await Promise.all([
   pagedRows(supabase,"wellness_checkup_history",participantIds,"checkup_date"),
   pagedRows(supabase,"wellness_mini_mcu_logs",participantIds,"exam_date"),
   pagedRows(supabase,"wellness_weight_logs",participantIds,"log_date"),
  ]);

  let bulkSheet:any={ok:false,rows:[],message:""};
  try{
   bulkSheet=await Promise.race([
    fetchWellnessGoogleSheetRows({limit:12000,participantIds}),
    new Promise((resolve)=>setTimeout(
     ()=>resolve({ok:false,rows:[],message:"Google Sheet NAKES timeout; export menggunakan clinical database."}),
     12000
    )),
   ]);
  }catch(error:any){
   bulkSheet={ok:false,rows:[],message:error?.message||"Google Sheet NAKES tidak dapat dibaca."}
  }
  const sheetRows=Array.isArray(bulkSheet?.rows)?bulkSheet.rows:[];

  const byId=(rows:any[])=>{
   const map=new Map<number,any[]>();
   for(const row of rows){
    const id=num(row?.participant_id);const list=map.get(id)||[];list.push(row);map.set(id,list)
   }
   return map
  };
  const checkupsMap=byId(checkups),miniMap=byId(miniMcu),weightMap=byId(weights);

  const summaries:Record<string,any>={};
  const history:any[]=[];

  for(const participant of participants){
   const id=num(participant?.id);
   const companyName=companyMap.get(num(participant?.wellness_company_id||participant?.company_id))||clean(participant?.company_name);
   const groupName=canonicalParticipantGroupName(participant,groupMap);
   const canonical=resolveCanonicalClinicalHistory({
    participant,
    databaseRows:[
     ...(checkupsMap.get(id)||[]),
     ...(miniMap.get(id)||[]),
     ...(weightMap.get(id)||[]),
    ],
    sheetRows,
   })||[];

   const latest=[...canonical].at(-1)||null;
   const weight=latestWith(canonical,"weight_kg");
   const height=latestWith(canonical,"height_cm");
   const bmi=latestWith(canonical,"bmi");

   summaries[String(id)]={
    weight_kg:weight?.weight_kg??"",
    height_cm:height?.height_cm??"",
    bmi:bmi?.bmi??"",
    checkup_date:latest?.checkup_date||"",
    visit_label:latest?.visit_label||latest?.history_type||"",
   };

   for(const row of canonical){
    const date=clean(row?.checkup_date);
    history.push({
     participant_id:id,
     name:nameOf(participant),
     code:codeOf(participant),
     company_name:companyName,
     group_name:groupName,
     checkup_date:date,
     in_range:Boolean(date&&date>=from&&date<=to),
     visit_label:clean(row?.visit_label),
     history_type:clean(row?.history_type),
     weight_kg:row?.weight_kg??"",
     height_cm:row?.height_cm??"",
     bmi:row?.bmi??"",
     waist_cm:row?.waist_cm??"",
     systolic:row?.systolic??"",
     diastolic:row?.diastolic??"",
     pulse:row?.pulse??"",
     hba1c_percent:row?.hba1c_percent??"",
     glucose_value:row?.glucose_value??"",
     source:sourceOf(row),
    })
   }
  }

  return NextResponse.json({
   ok:true,
   summaries,
   history,
   sheet_status:bulkSheet?.ok?"Google Sheet NAKES berhasil":"Database fallback",
   sheet_message:clean(bulkSheet?.message),
  },{headers:{"Cache-Control":"no-store, max-age=0"}});
 }catch(error:any){
  return NextResponse.json(
   {ok:false,message:error?.message||"Clinical export gagal."},
   {status:500}
  )
 }
}
