export const NUTRITION_HEADERS = ["Submission ID", "Submission Date", "Pilih Nama Anda", "Nama Peserta", "Waktu Makan", "Add Options", "Upload Foto Makanan", "Preview Foto Makanan", "Melakukan Workout/Aktifitas Ringan?", "Jenis Workout/Aktifitas", "Jelaskan pencapaian Workout/Aktifitas yang anda lakukan (Berapa Set/Berapa banyak langkah kaki)", "Submission IP", "Berapa Menit anda melakukan nya ?", "Berat badan Awal", "BB anda per hari ini (diisi sekali saja perminggu)", "Helper column BB jangan diubah", "BB Monitoring terbaru", "Lingkar Perut (cm)", "BMI", "Catatan Nutrisi", "Kalori Makanan", "Detected Foods", "Kalori Aktivitas", "Bukti Aktivitas", "Preview Bukti Aktivitas", "Healthtalk/Seminar", "Jenis Healthtalk", "Tanggal Healthtalk", "Bukti Healthtalk", "Preview Bukti Healthtalk", "Total Point", "Company", "Kelompok", "Group Upload", "Risk Cluster", "KODE", "Participant ID", "Log Date", "Log Type", "Evidence Count", "Created By", "Marker", "Company ID"];

// WELLNESS_COMPANY_NUTRITION_ROUTING_V1. Server-only; no legacy fallback for a new tenant.
import crypto from "node:crypto";
import { sheetSetupConfig, isProtectedLegacyCompany, accessToken, googleGet, verifyCompanySheet, probeVerifiedCompanySheet, SheetSetupError } from "./companySheetSetup";
const MARKER = "HARMONIA_COMPANY_NUTRITION_V1";
const TAB = "Form Responses";
export const NUTRITION_BUCKET = "wellness-private-nutrition";
const fail = (message: string, status = 409): never => { throw new SheetSetupError(message, status); };
const clean = (v: unknown) => String(v ?? "").trim();
const positive = (v: unknown) => Number.isSafeInteger(Number(v)) && Number(v)>0;
const isOn = (v: unknown) => v===1 || v==="1" || v===true || v==="true";
export const isLegacyNutrition = (p: any) => Number(p?.wellness_company_id)===2;
const letter = (index: number) => { let s=""; for(let n=index+1;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s; return s; };
const last = letter(NUTRITION_HEADERS.length-1);
const columnRange = (n: number) => "'" + TAB + "'!A"+n+":"+last+n;
const sha = (s: string|Buffer) => crypto.createHash("sha256").update(s).digest("hex");
const goodSubmission = (id: string) => /^[A-Za-z0-9_-]{8,160}$/.test(id);

async function mapping(supabase: any, companyId: number) {
 const c=sheetSetupConfig();
 if(!positive(companyId)||companyId===2||!c.ready||c.legacyCompanyId!==2||!c.legacySpreadsheetId)fail("Konfigurasi routing atau pengaman Guntner belum lengkap.",503);
 const [legacy,target,conn,draft,route]=await Promise.all([
  supabase.from("wellness_companies").select("id,name").eq("id",2).maybeSingle(),
  supabase.from("wellness_companies").select("id,name,is_active").eq("id",companyId).maybeSingle(),
  supabase.from("wellness_company_sheet_connections").select("*").eq("company_id",companyId).maybeSingle(),
  supabase.from("wellness_company_sheet_drafts").select("*").eq("company_id",companyId).maybeSingle(),
  supabase.from("wellness_company_nutrition_routes").select("*").eq("company_id",companyId).maybeSingle(),
 ]);
 if([legacy,target,conn,draft,route].some(x=>x.error))fail("Database routing belum siap. Periksa migrasi SQL.",503);
 const id=clean(conn.data?.spreadsheet_id);
 if(!legacy.data||!isProtectedLegacyCompany(legacy.data.name)||!target.data||!isOn(target.data.is_active)||isProtectedLegacyCompany(target.data.name)||
   !/^[A-Za-z0-9_-]{20,150}$/.test(id)||id===c.legacySpreadsheetId||draft.data?.spreadsheet_id!==id||conn.data?.connection_state!=="verified_setup_only"||
   (route.data && route.data.spreadsheet_id!==id))fail("Link perusahaan belum terverifikasi atau berbeda dengan tujuan yang dilindungi.");
 const [other,otherDraft]=await Promise.all([
  supabase.from("wellness_company_sheet_connections").select("company_id").eq("spreadsheet_id",id).neq("company_id",companyId).limit(1),
  supabase.from("wellness_company_sheet_drafts").select("company_id").eq("spreadsheet_id",id).neq("company_id",companyId).limit(1)
 ]);
 if(other.error||otherDraft.error||other.data?.length||otherDraft.data?.length)fail("Eksklusivitas spreadsheet belum terkonfirmasi.");
 return {id,companyId,companyName:clean(target.data.name),route:route.data,config:c};
}
export async function companyNutritionReady(supabase:any, participant:any) {
 if(!positive(participant?.id)||!isOn(participant?.is_active))return false;
 if(isLegacyNutrition(participant))return true;
 try{const m=await mapping(supabase,Number(participant.wellness_company_id));return m.route?.enabled===true&&Number.isInteger(m.route.sheet_tab_id);}catch{return false;}
}
async function lease(supabase:any,m:Awaited<ReturnType<typeof mapping>>,admin:boolean) {
 const token=crypto.randomUUID();
 const q=await supabase.rpc("wellness_nutrition_lease_v1",{p_company:m.companyId,p_sheet:m.id,p_token:token,p_admin:admin});
 if(q.error||!q.data||q.data.spreadsheet_id!==m.id||q.data.lease_token!==token)fail("Routing belum aktif atau sedang memproses permintaan lain. Coba lagi sebentar.");
 return {token,route:q.data};
}
async function release(supabase:any,companyId:number,token:string){
 // No deletion; compare token so a stale request cannot release another lease.
 await supabase.from("wellness_company_nutrition_routes").update({lease_token:null,lease_until:null}).eq("company_id",companyId).eq("lease_token",token);
}
async function client(m:Awaited<ReturnType<typeof mapping>>){
 const token=await accessToken(m.config);
 const base="https://sheets.googleapis.com/v4/spreadsheets/"+encodeURIComponent(m.id);
 const meta=async()=>{
  const r=await googleGet(base+"?fields=spreadsheetId,properties(title),sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))",token);
  if(r.spreadsheetId!==m.id||!Array.isArray(r.sheets))fail("Identitas spreadsheet tidak cocok.",503);
  return r;
 };
 const values=async(range:string, formula=false)=>{
  const r=await googleGet(base+"/values/"+encodeURIComponent(range)+"?valueRenderOption="+(formula?"FORMULA":"UNFORMATTED_VALUE"),token);
  return Array.isArray(r.values)?r.values:[];
 };
 const send=async(url:string,method:string,body:any)=>{
  const r=await fetch(url,{method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
  if(!r.ok)fail("Operasi Google Sheets belum berhasil. Periksa akses Editor, kuota dan koneksi.",503);
  const j=await r.json();if(j.spreadsheetId!==m.id)fail("Identitas respons Google Sheets tidak cocok.",503);return j;
 };
 const batch=(requests:any[])=>send(base+":batchUpdate","POST",{requests});
 const put=(range:string,row:any[])=>send(base+"/values/"+encodeURIComponent(range)+"?valueInputOption=RAW","PUT",{range,majorDimension:"ROWS",values:[row]});
 return {meta,values,batch,put};
}
function assertHeaders(row:any[]){
 if(JSON.stringify(row)!==JSON.stringify(NUTRITION_HEADERS))fail("Header Form Responses berbeda. Jangan ubah atau menyortir tab yang dikelola HARMONIA.");
}
function getManagedTab(meta:any,route:any){
 const tab=meta.sheets.find((s:any)=>s.properties?.title===TAB)?.properties;
 if(!tab||!Number.isInteger(tab.sheetId)||(route?.enabled&&tab.sheetId!==route.sheet_tab_id))fail("Tab Form Responses tidak cocok dengan routing terdaftar.");
 return tab;
}
function rowsFrom(values:any[][]){
 return values.map((v,i)=>Object.fromEntries([...NUTRITION_HEADERS.map((h,j)=>[h,clean(v[j])]),["_rowNumber",String(i+2)],["__row_index",String(i+2)]]));
}
function owns(row:Record<string,string>, companyId:number, participantId:number,id:string){
 return row["Company ID"]===String(companyId)&&row["Participant ID"]===String(participantId)&&row["Submission ID"]===id&&row["Log Type"]==="nutrition"&&row["Marker"]===MARKER;
}
function decodeRow(v:any[],index:number):Record<string,string>{
 return Object.fromEntries([...NUTRITION_HEADERS.map((h,j)=>[h,clean(v[j])]),["_rowNumber",String(index)],["__row_index",String(index)]]);
}
function canonicalRecord(data:Record<string,any>,m:any,participant:any,id:string):Record<string,any>{
 return {...data,"Company ID":String(m.companyId),"Company":m.companyName,"Participant ID":String(participant.id),
  "Submission ID":id,"Log Type":"nutrition","Marker":MARKER,"Nama Peserta":clean(participant.name),"Pilih Nama Anda":clean(participant.name),"KODE":clean(participant.code)};
}
export async function adminNutritionSheet(supabase:any,companyId:number,action:string,confirmation:string,expectedSheetId:string){
 const m=await mapping(supabase,companyId);
 if(action==="status"){
  const api=await client(m);const meta=await api.meta();
  return {active:m.route?.enabled===true,spreadsheetId:m.id,companyId,tabs:meta.sheets.map((x:any)=>clean(x.properties?.title)),title:clean(meta.properties?.title)};
 }
 if(expectedSheetId!==m.id)fail("Link berubah sejak konfirmasi. Periksa ulang status.");
 if(action!=="reset"&&action!=="activate")fail("Action routing tidak tersedia.",400);
 if(confirmation!==(action==="reset"?"RESET SALINAN "+companyId:"AKTIFKAN NUTRISI "+companyId))fail("Konfirmasi tidak sesuai.",400);
 const lock=await lease(supabase,m,true);
 try{
  if(lock.route.enabled)fail("Routing sudah aktif. Reset/aktivasi ulang diblokir.");
  const count=await supabase.from("wellness_company_nutrition_slots").select("submission_id",{count:"exact",head:true}).eq("company_id",companyId);
  if(count.error||count.count!==0)fail("Salinan telah memiliki transaksi HARMONIA. Reset diblokir.");
  const api=await client(m);
  const checked=await verifyCompanySheet(companyId,"https://docs.google.com/spreadsheets/d/"+m.id+"/edit");
  if(checked.id!==m.id||(action==="activate"&&!checked.tabExists))fail("Akses Editor atau tab Form Responses belum terkonfirmasi.");
  if(action==="reset"){
   const meta=await api.meta();
   if(/guntner/i.test(clean(meta.properties?.title)))fail("Judul file masih mengandung Guntner. Reset diblokir; periksa salinan baru.");
   const ids=meta.sheets.map((x:any)=>x.properties?.sheetId);
   if(!ids.length||ids.some((x:any)=>!Number.isInteger(x)))fail("Inventaris tab belum terkonfirmasi.");
   if(ids.length>100)fail("Terlalu banyak tab. Reset manual pada salinan diperlukan.");
   let newId:number;do{newId=crypto.randomInt(100000,2147483647);}while(ids.includes(newId));
   // Single atomic batch: all copied sheets are removed, and the ONLY new tab is a clean template.
   // Google revision history may retain old data; never share a copied sensitive workbook externally.
   const temp="__HARMONIA_CLEAN_"+crypto.randomUUID().replace(/-/g,"");
   await api.batch([
    {addSheet:{properties:{sheetId:newId,title:temp,gridProperties:{rowCount:1000,columnCount:NUTRITION_HEADERS.length,frozenRowCount:1}}}},
    {updateCells:{start:{sheetId:newId,rowIndex:0,columnIndex:0},rows:[{values:NUTRITION_HEADERS.map(x=>({userEnteredValue:{stringValue:x},userEnteredFormat:{textFormat:{bold:true}}}))}],fields:"userEnteredValue,userEnteredFormat"}},
    ...ids.map((sheetId:number)=>({deleteSheet:{sheetId}})),
    {updateSheetProperties:{properties:{sheetId:newId,title:TAB},fields:"title"}},
   ]);
   const after=await api.meta();
   if(after.sheets.length!==1||getManagedTab(after,null).sheetId!==newId)fail("Reset belum terkonfirmasi.",503);
   assertHeaders((await api.values("'Form Responses'!1:1"))[0]||[]);
   const c=await supabase.from("wellness_company_sheet_connections").update({tab_exists:true}).eq("company_id",companyId).eq("spreadsheet_id",m.id).select("tab_exists").maybeSingle();
   if(c.error||c.data?.tab_exists!==true)fail("Tab telah dibersihkan, tetapi metadata belum terkonfirmasi. Jalankan Cek Akses & Simpan Koneksi.",503);
   return {active:false,spreadsheetId:m.id,companyId,tabs:[TAB],cleaned:true};
  }
  const meta=await api.meta();
  if(meta.sheets.length!==1)fail("Masih ada tab dari salinan. Bersihkan salinan atau gunakan file baru dengan template bersih.");
  const tab=getManagedTab(meta,null);
  assertHeaders((await api.values("'Form Responses'!1:1"))[0]||[]);
  const content=await api.values("'Form Responses'!2:"+tab.gridProperties.rowCount,true);
  if(content.some((row:any[])=>row.some(v=>clean(v)!=="")))fail("Form Responses masih berisi data. Jangan aktifkan salinan yang berisi data lama.");
  await probeVerifiedCompanySheet(companyId,m.id);
  const result=await supabase.from("wellness_company_nutrition_routes").update({enabled:true,sheet_tab_id:tab.sheetId}).eq("company_id",companyId).eq("spreadsheet_id",m.id).eq("lease_token",lock.token).eq("enabled",false).select("enabled").maybeSingle();
  if(result.error||result.data?.enabled!==true)fail("Aktivasi belum terkonfirmasi.",503);
  return {active:true,spreadsheetId:m.id,companyId,tabs:[TAB],checked:true};
 }finally{await release(supabase,companyId,lock.token);}
}

// HARMONIA_RUNTIME_READ_V3: atomic, fresh POST RPC snapshot. Do not trust cached
// GET metadata or a stale empty slot query. Database index remains authoritative.
export async function readCompanyNutritionRows(supabase:any,companyId:number,ids?:number[]){
 const c=sheetSetupConfig();
 const participantIds=Array.from(new Set((ids||[]).map(Number)));
 if(!positive(companyId)||companyId===2||!c.ready||c.legacyCompanyId!==2||!c.legacySpreadsheetId||
    !participantIds.length||participantIds.length>5000||participantIds.some(x=>!positive(x)))
  fail("Scope pembacaan nutrisi perusahaan tidak valid.",503);
 const snap=await supabase.rpc("wellness_nutrition_read_snapshot_v3",{p_company:companyId,p_participants:participantIds});
 if(snap.error||snap.data?.version!=="HARMONIA_RUNTIME_READ_V3")
  fail("Snapshot nutrisi belum tersedia. Periksa instalasi SQL V3.",503);
 const d=snap.data, route=d.route, id=clean(d.spreadsheet_id);
 if(!d.scope_ok||!d.exclusive||!isProtectedLegacyCompany(d.legacy_name)||!isOn(d.company_active)||
    isProtectedLegacyCompany(d.company_name)||!route||route.enabled!==true||
    !/^[A-Za-z0-9_-]{20,150}$/.test(id)||id===c.legacySpreadsheetId||
    d.draft_id!==id||route.spreadsheet_id!==id||d.connection_state!=="verified_setup_only"||d.tab_exists!==true||
    Number(route.company_id)!==companyId||!Number.isInteger(route.sheet_tab_id))
  fail("Routing nutrisi perusahaan belum aktif atau tujuan tidak cocok.",503);
 const slots=Array.isArray(d.slots)?d.slots:null;
 if(!slots||!Number.isInteger(d.active_count)||slots.length!==d.active_count||
    !Number.isInteger(route.next_row)||route.next_row<2||route.next_row>20002)
  fail("Snapshot indeks nutrisi tidak lengkap.",503);
 const slotList=slots as any[];
 const index=new Map<number,any>();
 for(const slot of slotList){
   const row=Number(slot.row_number);
   if(slot.state!=="active"||!participantIds.includes(Number(slot.participant_id))||
      !goodSubmission(clean(slot.submission_id))||!Number.isInteger(row)||row<2||
      row>=route.next_row||index.has(row))fail("Indeks submission tidak cocok.",503);
   index.set(row,slot);
 }
 const m={id,companyId,companyName:clean(d.company_name),route,config:c};
 const api=await client(m);const meta=await api.meta();const tab=getManagedTab(meta,route);
 assertHeaders((await api.values("'Form Responses'!1:1"))[0]||[]);
 // An empty ledger is authoritative only after checking the managed, reserved rows.
 // Never read unrelated legacy files, invent entries, resurrect deleted rows, or mutate on GET.
 const upper=Math.min(route.next_row-1,Number(tab.gridProperties.rowCount));
 if(!Number.isInteger(upper)||upper<1)fail("Ukuran tab nutrisi tidak valid.",503);
 const rows=upper>=2?rowsFrom(await api.values("'Form Responses'!A2:"+last+upper)):[];
 const verified=rows.filter(r=>{const slot=index.get(Number(r._rowNumber));return slot&&owns(r,companyId,Number(slot.participant_id),slot.submission_id);});
 if(verified.length!==slotList.length)
  fail("Ada baris nutrisi aktif yang belum dapat diverifikasi. Coba refresh; jangan input ulang.",503);
 // Pending writes are excluded; if a managed owned row is unexpectedly unindexed,
 // report an inconsistency rather than silently presenting an empty success.
 const excluded=new Map<number,any>((Array.isArray(d.inactive_slots)?d.inactive_slots:[]).map((x:any)=>[Number(x.row_number),x]));
 for(const r of rows){
  const pid=Number(r["Participant ID"]);
  if(!participantIds.includes(pid)||!owns(r,companyId,pid,r["Submission ID"]))continue;
  const n=Number(r._rowNumber);
  if(index.has(n))continue;
  const pending=excluded.get(n);
  if(!pending||pending.state!=="pending"||Number(pending.participant_id)!==pid||pending.submission_id!==r["Submission ID"])
   fail("Baris nutrisi milik peserta tidak memiliki indeks aktif yang sesuai.",503);
 }
 return verified;
}

async function picture(supabase:any,participant:any,submission:string,file:any){
 if(!file)return {path:null,url:""};
 if(typeof file.arrayBuffer!=="function"||file.size<20||file.size>2_000_000)fail("Foto makanan maksimal 2 MB.",400);
 const bytes=Buffer.from(await file.arrayBuffer());
 let type="",ext="";
 if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255){type="image/jpeg";ext="jpg";}
 else if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))){type="image/png";ext="png";}
 else if(bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP"){type="image/webp";ext="webp";}
 else fail("Foto harus JPG, PNG atau WebP.",400);
 const path=[participant.wellness_company_id,participant.id,sha(submission),sha(bytes)+"."+ext].join("/");
 const result=await supabase.storage.from(NUTRITION_BUCKET).upload(path,bytes,{contentType:type,upsert:true});
 if(result.error)fail("Foto belum tersimpan di penyimpanan privat. Coba foto lain atau simpan tanpa foto.",503);
 const url="/api/wellness/participant/nutrition-evidence?company="+encodeURIComponent(String(participant.wellness_company_id))+"&submission="+encodeURIComponent(submission);
 return {path,url};
}
export async function mutateCompanyNutrition(supabase:any,participant:any,operation:"create"|"edit"|"delete",id:string,data:Record<string,any>,file?:any){
 if(!goodSubmission(id)||!positive(participant?.id)||!isOn(participant?.is_active))fail("Submission ID atau peserta tidak valid.",400);
 const m=await mapping(supabase,Number(participant.wellness_company_id));
 if(!m.route?.enabled)fail("Penyimpanan nutrisi perusahaan belum aktif.");
 const lock=await lease(supabase,m,false);
 try{
  const api=await client(m);const meta=await api.meta();const tab=getManagedTab(meta,lock.route);
  assertHeaders((await api.values("'Form Responses'!1:1"))[0]||[]);
  let slot:any;
  if(operation==="create"){
   const s=await supabase.rpc("wellness_nutrition_slot_v1",{p_company:m.companyId,p_participant:Number(participant.id),p_submission:id,p_token:lock.token});
   if(s.error||!s.data)fail("Indeks submission belum dapat dibuat atau ID sudah digunakan.");
   slot=s.data;
  }else{
   const s=await supabase.from("wellness_company_nutrition_slots").select("*").eq("company_id",m.companyId).eq("participant_id",participant.id).eq("submission_id",id).maybeSingle();
   if(s.error||!s.data)fail("Submission nutrisi tidak ditemukan.",404);slot=s.data;
  }
  if(Number(slot.participant_id)!==Number(participant.id)||!Number.isInteger(slot.row_number)||slot.row_number<2||slot.row_number>20001)fail("Indeks atau pemilik submission tidak sesuai.");
  if(slot.state==="deleted"){if(operation==="delete")return {ok:true,deleted:true,rowNumber:slot.row_number,deletedAlready:true,oldDate:""};fail("Submission sudah dihapus.");}
  const rowNumber=Number(slot.row_number);
  if(rowNumber>tab.gridProperties.rowCount){
   await api.batch([{appendDimension:{sheetId:tab.sheetId,dimension:"ROWS",length:Math.max(200,rowNumber-tab.gridProperties.rowCount)}}]);
  }
  const range=columnRange(rowNumber);
  const current=(await api.values(range,true))[0]||[];
  const existing=decodeRow(current,rowNumber);
  const blank=!current.some((v:any)=>clean(v)!=="");
  const own=owns(existing,m.companyId,Number(participant.id),id);
  if(!blank&&!own)fail("Baris spreadsheet berubah atau bukan milik submission. Tidak ada data lain yang diubah.");
  if(operation!=="create"&&slot.state!=="active")fail("Submission belum aktif.");
  if(operation==="edit"&&!own)fail("Baris submission tidak dapat dikonfirmasi.");
  if(operation==="create"&&slot.state==="active"&&!own)fail("Baris submission sebelumnya tidak ditemukan.");
  if(operation==="create"&&slot.state==="active"&&own)return {ok:true,rowNumber,reused:true,photoUrl:existing["Preview Foto Makanan"]};
  if(operation==="delete"){
   if(own)await api.put(range,NUTRITION_HEADERS.map(()=>""));
   const after=(await api.values(range,true))[0]||[];
   if(after.some((v:any)=>clean(v)!==""))fail("Penghapusan baris belum terkonfirmasi.",503);
   // Remove private object before finalizing deletion. A retry can clean a blank row safely.
   if(slot.evidence_path){
    const removed=await supabase.storage.from(NUTRITION_BUCKET).remove([slot.evidence_path]);
    if(removed.error)fail("Data baris terhapus, tetapi pembersihan foto privat belum berhasil. Coba hapus lagi.",503);
   }
   const done=await supabase.from("wellness_company_nutrition_slots").update({state:"deleted",evidence_path:null}).eq("company_id",m.companyId).eq("participant_id",participant.id).eq("submission_id",id).eq("state","active").select("state").maybeSingle();
   if(done.error||done.data?.state!=="deleted")fail("Status penghapusan belum terkonfirmasi.",503);
   return {ok:true,deleted:true,rowNumber,oldDate:existing["Log Date"]};
  }
  let photoPath=slot.evidence_path||null;
  let photoUrl=own?existing["Preview Foto Makanan"]:"";
  if(file){const p=await picture(supabase,participant,id,file);photoPath=p.path;photoUrl=p.url;}
  const rowData=canonicalRecord(operation==="edit"?{...existing,...data}:data,m,participant,id);
  rowData["Upload Foto Makanan"]=photoUrl;rowData["Preview Foto Makanan"]=photoUrl;rowData["Evidence Count"]=photoUrl?1:0;
  // Keep health metrics out of nutrition-only rows for new tenants.
  for(const h of ["Berat badan Awal","BB Monitoring terbaru","Lingkar Perut (cm)","BMI","Risk Cluster"])rowData[h]="";
  const payload=NUTRITION_HEADERS.map(h=>typeof rowData[h]==="number"?rowData[h]:String(rowData[h]??"").slice(0,12000));
  // RAW writes prevent spreadsheet formula injection. Stable slots make retries overwrite the SAME owned row.
  await api.put(range,payload);
  const read=(await api.values(range,true))[0]||[];
  const observed=decodeRow(read,rowNumber);
  if(!owns(observed,m.companyId,Number(participant.id),id)||payload.some((v,i)=>String(v??"")!==String(read[i]??"")))fail("Readback submission belum cocok. Ulangi permintaan yang sama.",503);
  const done=await supabase.from("wellness_company_nutrition_slots").update({state:"active",evidence_path:photoPath}).eq("company_id",m.companyId).eq("participant_id",participant.id).eq("submission_id",id).in("state",["pending","active"]).select("state").maybeSingle();
  if(done.error||done.data?.state!=="active")fail("Status submission belum terkonfirmasi. Ulangi permintaan yang sama.",503);
  let photoWarning="";
  if(slot.evidence_path&&slot.evidence_path!==photoPath){
   const removed=await supabase.storage.from(NUTRITION_BUCKET).remove([slot.evidence_path]);if(removed.error)photoWarning="Foto lama perlu pembersihan administratif.";
  }
  return {ok:true,updated:operation==="edit",rowNumber,photoUrl,photoWarning,oldDate:existing["Log Date"],marker:"WELLNESS_STABLE_DELIVERY_V126M17"};
 }finally{await release(supabase,m.companyId,lock.token);}
}
