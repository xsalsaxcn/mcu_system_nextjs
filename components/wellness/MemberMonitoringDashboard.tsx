// WELLNESS_MEMBER_MONITORING_UI_SCOPE_PARITY_V126M55_4
"use client";
import { useEffect, useMemo, useState } from "react";
function c(v:any){return String(v??"").trim()}
function f(v:any){const n=Number(v);return new Intl.NumberFormat("id-ID").format(Number.isFinite(n)?Math.round(n):0)}
function dateLabel(v:any){const t=c(v);if(!t)return"-";const d=new Date(`${t.slice(0,10)}T12:00:00+07:00`);return Number.isNaN(d.getTime())?t:new Intl.DateTimeFormat("id-ID",{weekday:"short",day:"2-digit",month:"short",timeZone:"Asia/Jakarta"}).format(d).replace(/\./g,"")}
function fitness(v:any){const s=c(v).toLowerCase().replace(/-/g,"_");return s==="google_fit"?"Google Fit":s==="health_connect"?"Health Connect":s==="strava"?"Strava":s&&s!=="none"?s:"Nonaktif"}
function badge(k:any){return c(k)==="on_track"?"bg-emerald-50 text-emerald-700 border-emerald-100":c(k)==="not_updated"?"bg-slate-100 text-slate-600 border-slate-200":"bg-orange-50 text-orange-700 border-orange-100"}
function participantMatchesMonitoringGroup(item:any,selected:any,scope:"coach"|"admin"){
 const id=c(selected);if(!id||id==="all")return true;
 const scopeIds=(scope==="coach"?item?.access_group_ids:item?.group_scope_ids)||[];
 const ids=Array.isArray(scopeIds)?scopeIds.map((v:any)=>c(v)).filter(Boolean):[];
 return ids.includes(id)||(scope==="coach"&&c(item?.assigned_group_unit_id)===id);
}
function csvCell(v:any){const text=c(v).replace(/\r?\n/g," ");return `"${text.replace(/"/g,'""')}"`}
function downloadCsv(filename:string,headers:string[],body:any[][]){
 const lines=["sep=;",headers.map(csvCell).join(";"),...body.map(row=>row.map(csvCell).join(";"))];
 const blob=new Blob(["\uFEFF",lines.join("\r\n")],{type:"text/csv;charset=utf-8"});
 const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
}
function Stat({label,value,note,tone="slate"}:any){const t:any={slate:"bg-white border-slate-200",emerald:"bg-emerald-50 border-emerald-100",orange:"bg-orange-50 border-orange-100",teal:"bg-teal-50 border-teal-100",blue:"bg-blue-50 border-blue-100"};return <div className={`rounded-2xl border p-4 shadow-sm ${t[tone]||t.slate}`}><div className="text-[9px] font-black uppercase tracking-wider text-slate-400">{label}</div><div className="mt-1 text-2xl font-black text-slate-950">{value}</div><div className="mt-1 text-[10px] font-bold text-slate-500">{note}</div></div>}
export default function MemberMonitoringDashboard({scope}:{scope:"coach"|"admin"}){
 // WELLNESS_MASTER_WORKOUT_ADMIN_EXPORT_RANGE_V126M97_3
 const [mode,setMode]=useState<"daily"|"weekly">("daily"),[data,setData]=useState<any>(null),[loading,setLoading]=useState(true),[exporting,setExporting]=useState(false),[msg,setMsg]=useState(""),[search,setSearch]=useState(""),[company,setCompany]=useState("all"),[group,setGroup]=useState("all"),[date,setDate]=useState(""),[fromDate,setFromDate]=useState(""),[toDate,setToDate]=useState("");
 const endpoint=scope==="coach"?"/api/wellness/coach/monitoring":"/api/wellness/admin/monitoring",back=scope==="coach"?"/wellness/coach":"/wellness/admin";
 useEffect(()=>{if(new URLSearchParams(window.location.search).get("view")==="weekly")setMode("weekly")},[]);
 async function load(){
  setLoading(true);setMsg("");
  try{
   const params=new URLSearchParams({t:String(Date.now())});
   if(scope==="admin"&&fromDate&&toDate){params.set("from",fromDate);params.set("to",toDate)}
   const r=await fetch(`${endpoint}?${params.toString()}`,{cache:"no-store",credentials:"include"}),j=await r.json().catch(()=>({}));
   if(!r.ok||j?.ok===false)throw new Error(j?.message||`HTTP ${r.status}`);
   setData(j);
   const loadedDates:Array<string>=j.dates||[];
   setFromDate(x=>x||loadedDates[0]||"");
   setToDate(x=>x||loadedDates.at(-1)||j.today||"");
   setDate(x=>loadedDates.includes(x)?x:(j.today||loadedDates.at(-1)||""));
  }catch(e:any){setMsg(e?.message||"Gagal memuat monitoring.")}finally{setLoading(false)}
 }
 useEffect(()=>{void load()},[endpoint]);
 const groups=useMemo(()=>{const x=data?.groups||[];return scope==="admin"&&company!=="all"?x.filter((g:any)=>String(g?.company_id||"")===company):x},[data,company,scope]);
 const rows=useMemo(()=>{const q=search.toLowerCase().trim();return(data?.participants||[]).filter((x:any)=>{if(company!=="all"&&String(x?.company_id||"")!==company)return false;if(!participantMatchesMonitoringGroup(x,group,scope))return false;if(!q)return true;return[x.name,x.code,x.company_name,x.group_name,x.assigned_group_name].map(c).join(" ").toLowerCase().includes(q)})},[data,search,company,group,scope]);
 const daily=useMemo(()=>rows.map((x:any)=>({...x,day:(x.days||[]).find((d:any)=>c(d.date)===date)||x.today})),[rows,date]);
 const periodDays=Math.max(1,Number(data?.period?.days||data?.dates?.length||7));
 const sum=useMemo(()=>daily.reduce((a:any,x:any)=>{const k=c(x?.day?.status?.key);if(k==="on_track")a.on++;else if(k==="not_updated")a.none++;else a.follow++;if(x?.day?.success)a.streak++;return a},{total:daily.length,on:0,follow:0,none:0,streak:0}),[daily]);
 async function exportAdminWorkbook(){
  if(scope!=="admin"||exporting)return;
  const participantIds=rows.map((x:any)=>Number(x?.id||0)).filter((id:number)=>Number.isFinite(id)&&id>0);
  if(!participantIds.length){setMsg("Tidak ada peserta pada filter aktif untuk diexport.");return}
  const rangeStart=c(data?.dates?.[0]||fromDate),rangeEnd=c(data?.dates?.at?.(-1)||toDate||data?.today);
  if(!rangeStart||!rangeEnd){setMsg("Range monitoring belum tersedia.");return}

  setExporting(true);setMsg("");
  try{
   // WELLNESS_ADMIN_MONITORING_EXPORT_CLIENT_ASSEMBLY_V3
   // Monitoring data is already loaded and filtered in the browser. Do NOT
   // recompute the full 88 x N-day monitoring matrix in a second server request.
   const params=new URLSearchParams({
    from:rangeStart,
    to:rangeEnd,
    ids:participantIds.join(","),
   });
   const response=await fetch(`/api/wellness/admin/monitoring/clinical-export?${params.toString()}`,{
    cache:"no-store",
    credentials:"include",
   });
   const clinicalPayload=await response.json().catch(()=>({}));
   if(!response.ok){
    throw new Error(clinicalPayload?.message||`Export clinical gagal (HTTP ${response.status}).`);
   }

   const XLSX=await import("xlsx");
   const workbook=XLSX.utils.book_new();
   const summaries:any=clinicalPayload?.summaries||{};
   const historyRows:any[]=Array.isArray(clinicalPayload?.history)?clinicalPayload.history:[];

   const monitorHeaders=[
    "Member","Kode","Perusahaan","Group","Tanggal","Hari",
    "Target Kalori Makanan","Nutrisi Input","Nutrisi kkal",
    "Workout kkal","Target Workout kkal","Steps","Target Steps",
    "BB Terakhir (kg)","TB (cm)","BMI Terakhir",
    "Tanggal Cek Terakhir","Visit Label Terakhir",
    "Point Harian","PASS","Status","Alasan",
    "Streak Saat Ini","Streak Terpanjang","PASS Periode","Hari Periode",
    "Avg Nutrisi kkal","Avg Workout kkal","Avg Steps",
    "Point Periode","Avg Point","Fitness Source"
   ];

   const monitorRows=rows.flatMap((x:any)=>{
    const summary=summaries?.[String(x?.id)]||{};
    return (x.days||[]).map((d:any)=>[
     x.name,x.code,x.company_name,x.group_name,d.date,c(d.label).slice(0,3),
     Number(x?.target?.nutrition||0),
     d.nutrition_count,d.nutrition_calories,
     d.workout_calories,d.workout_target_calories,d.steps,x?.target?.steps,
     summary?.weight_kg??"",summary?.height_cm??"",summary?.bmi??"",
     summary?.checkup_date||"",summary?.visit_label||"",
     d.points,d.success?"PASS":"FAIL",d?.status?.label,d?.status?.reason,
     x?.streak?.current_streak,x?.streak?.longest_streak,
     x?.weekly?.success_days,periodDays,
     x?.weekly?.average_nutrition_calories,
     x?.weekly?.average_workout_calories,
     x?.weekly?.average_steps,
     x?.weekly?.total_points,x?.weekly?.average_points,fitness(x.fitness_source)
    ])
   });

   const monitorSheet=XLSX.utils.aoa_to_sheet([monitorHeaders,...monitorRows]);
   monitorSheet["!autofilter"]={ref:`A1:AF${Math.max(2,monitorRows.length+1)}`};
   monitorSheet["!cols"]=monitorHeaders.map((header:string)=>({wch:Math.max(12,Math.min(34,header.length+4))}));
   XLSX.utils.book_append_sheet(workbook,monitorSheet,"Monitoring");

   const historyHeaders=[
    "Member","Kode","Perusahaan","Group","Tanggal Pemeriksaan",
    "Dalam Range Monitoring","Visit Label","Jenis History",
    "BB (kg)","TB (cm)","BMI","Lingkar Perut (cm)",
    "Sistolik","Diastolik","Nadi","HbA1c (%)","Gula Darah","Source"
   ];
   const historyValues=historyRows.map((item:any)=>[
    item?.name||"",item?.code||"",item?.company_name||"",item?.group_name||"",
    item?.checkup_date||"",item?.in_range?"Ya":"Tidak",
    item?.visit_label||"",item?.history_type||"",
    item?.weight_kg??"",item?.height_cm??"",item?.bmi??"",item?.waist_cm??"",
    item?.systolic??"",item?.diastolic??"",item?.pulse??"",
    item?.hba1c_percent??"",item?.glucose_value??"",item?.source||""
   ]);
   const historySheet=XLSX.utils.aoa_to_sheet([historyHeaders,...historyValues]);
   historySheet["!autofilter"]={ref:`A1:R${Math.max(2,historyValues.length+1)}`};
   historySheet["!cols"]=historyHeaders.map((header:string)=>({wch:Math.max(12,Math.min(32,header.length+4))}));
   XLSX.utils.book_append_sheet(workbook,historySheet,"Health History");

   const infoRows=[
    ["Informasi","Nilai"],
    ["Tanggal Mulai",rangeStart],
    ["Tanggal Akhir",rangeEnd],
    ["Hari Periode",periodDays],
    ["Peserta sesuai filter",rows.length],
    ["Monitoring rows",monitorRows.length],
    ["Health history rows",historyValues.length],
    ["Clinical source status",clinicalPayload?.sheet_status||""],
    ["Clinical source note",clinicalPayload?.sheet_message||""],
    ["Catatan","Monitoring memakai data yang sudah tampil di halaman; clinical history diambil terpisah saat export agar tidak menghitung ulang monitoring."]
   ];
   const infoSheet=XLSX.utils.aoa_to_sheet(infoRows);
   infoSheet["!cols"]=[{wch:34},{wch:110}];
   XLSX.utils.book_append_sheet(workbook,infoSheet,"Export Info");

   XLSX.writeFile(workbook,`Wellness_Monitoring_${rangeStart}_${rangeEnd}.xlsx`,{compression:true});
  }catch(error:any){
   setMsg(error?.message||"Export Monitoring gagal.");
  }finally{
   setExporting(false);
  }
 }

 function exportCurrent(){
  const prefix=`wellness_${scope}_monitoring_${mode==="daily"?"harian":"mingguan"}`;
  const rangeStart=c(data?.dates?.[0]||fromDate||"awal"),rangeEnd=c(data?.dates?.at?.(-1)||toDate||data?.today||"akhir");

  if(scope==="admin"){void exportAdminWorkbook();return}

  if(mode==="daily"){
   const headers=["Tanggal","Member","Kode","Perusahaan","Group","Nutrisi Input","Nutrisi kkal","Workout kkal","Target Workout kkal","Steps","Target Steps","Point Harian","Streak Saat Ini","PASS","Fitness Source","Status","Alasan"];
   const body=daily.map((x:any)=>{const d=x?.day||{};return[date,x.name,x.code,x.company_name,x.group_name,d.nutrition_count,d.nutrition_calories,d.workout_calories,d.workout_target_calories,d.steps,x?.target?.steps,d.points,x?.streak?.current_streak,d.success?"PASS":"FAIL",fitness(x.fitness_source),d?.status?.label,d?.status?.reason]});
   downloadCsv(`${prefix}_${date||data?.today||"tanggal"}.csv`,headers,body);return;
  }

  const headers=["Member","Kode","Perusahaan","Group","Tanggal","Hari","Nutrisi Input","Nutrisi kkal","Workout kkal","Target Workout kkal","Steps","Target Steps","Point Harian","PASS","Status","Alasan","Streak Saat Ini","Streak Terpanjang","PASS 7 Hari","Avg Nutrisi kkal","Avg Workout kkal","Avg Steps","Point Periode","Avg Point","Fitness Source"];
  const body=rows.flatMap((x:any)=>(x.days||[]).map((d:any)=>[x.name,x.code,x.company_name,x.group_name,d.date,c(d.label).slice(0,3),d.nutrition_count,d.nutrition_calories,d.workout_calories,d.workout_target_calories,d.steps,x?.target?.steps,d.points,d.success?"PASS":"FAIL",d?.status?.label,d?.status?.reason,x?.streak?.current_streak,x?.streak?.longest_streak,x?.weekly?.success_days,x?.weekly?.average_nutrition_calories,x?.weekly?.average_workout_calories,x?.weekly?.average_steps,x?.weekly?.total_points,x?.weekly?.average_points,fitness(x.fitness_source)]));
  downloadCsv(`${prefix}_${rangeStart}_${rangeEnd}.csv`,headers,body);
 }
 return <main className="min-h-screen bg-[#f4f8fb] pb-10 text-slate-950"><div className="mx-auto max-w-[1700px] px-3 py-4 sm:px-5 lg:px-7">
  <section className="rounded-[1.7rem] bg-gradient-to-br from-slate-950 via-blue-900 to-teal-600 p-5 text-white shadow-xl"><div className="flex flex-wrap justify-between gap-4"><div><div className="text-[10px] font-black uppercase tracking-widest text-white/60">inHARMONY Wellness · {scope==="coach"?"Coach":"Admin"}</div><h1 className="mt-1 text-2xl font-black sm:text-3xl">Pantau Member Harian & Mingguan</h1><p className="mt-2 text-xs font-bold text-white/70">Mirror source canonical Portal Peserta & Coach — nutrisi, workout, steps, target efektif, dan streak.</p></div><div className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto sm:flex-wrap"><a href={back} className="rounded-xl bg-white/10 px-2.5 py-2.5 text-center text-[10px] font-black ring-1 ring-white/20 sm:px-4 sm:text-xs">← Kembali</a><button onClick={()=>void load()} className="rounded-xl bg-white px-2.5 py-2.5 text-[10px] font-black text-slate-950 sm:px-4 sm:text-xs">Refresh</button><button onClick={exportCurrent} disabled={loading||exporting||!rows.length} className="rounded-xl bg-amber-300 px-2.5 py-2.5 text-[10px] font-black text-amber-950 disabled:cursor-not-allowed disabled:opacity-40 sm:px-4 sm:text-xs">{exporting?"Menyiapkan...":"⬇ Export"}</button></div></div><div className="mt-5 grid grid-cols-2 gap-2 sm:flex"><button onClick={()=>setMode("daily")} className={`rounded-xl px-3 py-3 text-[10px] font-black sm:px-4 sm:text-xs ${mode==="daily"?"bg-emerald-400 text-emerald-950":"bg-white/10"}`}>📅 Pantau Harian</button><button onClick={()=>setMode("weekly")} className={`rounded-xl px-3 py-3 text-[10px] font-black sm:px-4 sm:text-xs ${mode==="weekly"?"bg-sky-400 text-sky-950":"bg-white/10"}`}>📊 Pantau Mingguan</button></div></section>
  {msg?<div className="mt-4 rounded-2xl border border-rose-100 bg-rose-50 p-4 text-sm font-bold text-rose-800">{msg}</div>:null}
  {scope==="admin"?<section className="mt-4 rounded-2xl border border-sky-200 bg-sky-50 p-4 shadow-sm"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_1.4fr] lg:items-end"><label><span className="text-[9px] font-black uppercase text-sky-700">Tanggal Mulai</span><input type="date" value={fromDate} onChange={e=>setFromDate(e.target.value)} className="mt-1.5 w-full rounded-xl border border-sky-200 bg-white px-3 py-2.5 text-xs font-bold"/></label><label><span className="text-[9px] font-black uppercase text-sky-700">Tanggal Akhir</span><input type="date" value={toDate} onChange={e=>setToDate(e.target.value)} className="mt-1.5 w-full rounded-xl border border-sky-200 bg-white px-3 py-2.5 text-xs font-bold"/></label><button type="button" onClick={()=>{if(!fromDate||!toDate){setMsg("Tanggal mulai dan tanggal akhir wajib diisi.");return}if(fromDate>toDate){setMsg("Tanggal mulai tidak boleh setelah tanggal akhir.");return}void load()}} disabled={loading} className="rounded-xl bg-sky-700 px-4 py-2.5 text-xs font-black text-white disabled:opacity-40">Terapkan Range</button><div className="rounded-xl bg-white px-3 py-2.5 text-[10px] font-bold leading-4 text-sky-900 ring-1 ring-sky-100">Data dan Export Admin mengikuti range yang dipilih. Export juga mengikuti filter Perusahaan, Group, dan pencarian aktif.</div></div></section>:null}
  <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4"><label><span className="text-[9px] font-black uppercase text-slate-400">Cari</span><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Nama / kode / group" className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold"/></label>{scope==="admin"?<label><span className="text-[9px] font-black uppercase text-slate-400">Perusahaan</span><select value={company} onChange={e=>{setCompany(e.target.value);setGroup("all")}} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold"><option value="all">Semua perusahaan</option>{(data?.companies||[]).map((x:any)=><option key={x.id} value={String(x.id)}>{x.name}</option>)}</select></label>:null}<label><span className="text-[9px] font-black uppercase text-slate-400">{scope==="coach"?"Assigned Group":"Group"}</span><select value={group} onChange={e=>setGroup(e.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold"><option value="all">{scope==="coach"?"Semua assigned group":"Semua group"}</option>{groups.map((x:any)=><option key={String(x.id)} value={String(x.id)}>{x.name}</option>)}</select></label>{mode==="daily"?<label><span className="text-[9px] font-black uppercase text-slate-400">Tanggal</span><select value={date} onChange={e=>setDate(e.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold">{(data?.dates||[]).map((x:string)=><option key={x} value={x}>{dateLabel(x)}</option>)}</select></label>:null}</div></section>
  {loading?<div className="mt-4 rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm font-black text-slate-500">Memuat source canonical Participant/Coach...</div>:mode==="daily"?<><section className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5"><Stat label="Peserta" value={f(sum.total)} note={dateLabel(date)} tone="blue"/><Stat label="On Track" value={f(sum.on)} note="nutrisi + workout tercapai" tone="emerald"/><Stat label="Perlu Follow Up" value={f(sum.follow)} note="target belum tercapai" tone="orange"/><Stat label="Belum Update" value={f(sum.none)} note="belum ada input"/><Stat label="Streak PASS" value={f(sum.streak)} note="canonical" tone="teal"/></section><section className="mt-4 grid gap-3 lg:hidden">{daily.map((x:any)=>{const d=x.day||{};return <article key={x.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="break-words text-sm font-black leading-5 text-slate-950">{x.name}</div><div className="mt-1 break-words text-[10px] font-bold leading-4 text-slate-400">{x.code} · {x.company_name} · {x.group_name}</div></div><span className={`shrink-0 rounded-full border px-2.5 py-1.5 text-[8px] font-black uppercase ${badge(d?.status?.key)}`}>{d?.status?.label||"-"}</span></div></div><div className="grid grid-cols-2 gap-px bg-slate-100"><div className="bg-white p-3"><div className="text-[8px] font-black uppercase tracking-wider text-slate-400">Nutrisi</div><div className="mt-1 text-sm font-black">{f(d.nutrition_count)} / 3</div><div className="mt-0.5 text-[10px] font-bold text-slate-500">{f(d.nutrition_calories)} kkal</div></div><div className="bg-white p-3"><div className="text-[8px] font-black uppercase tracking-wider text-slate-400">Workout</div><div className="mt-1 text-sm font-black text-emerald-700">{f(d.workout_calories)} / {f(d.workout_target_calories)} kkal</div><div className="mt-0.5 text-[9px] font-bold leading-4 text-slate-400">efektif {d.target_effective_from||"baseline/default"}</div></div><div className="bg-white p-3"><div className="text-[8px] font-black uppercase tracking-wider text-slate-400">Steps</div><div className="mt-1 text-sm font-black text-blue-700">{f(d.steps)}</div><div className="mt-0.5 text-[10px] font-bold text-slate-400">target {f(x?.target?.steps)}</div></div><div className="bg-white p-3"><div className="text-[8px] font-black uppercase tracking-wider text-slate-400">Point</div><div className="mt-1 text-sm font-black text-violet-700">⭐ {f(d.points)} pt</div><div className="mt-0.5 text-[10px] font-bold text-slate-400">ledger canonical</div></div><div className="bg-white p-3"><div className="text-[8px] font-black uppercase tracking-wider text-slate-400">Streak</div><div className="mt-1 text-sm font-black">🔥 {f(x?.streak?.current_streak)} hari</div><div className="mt-0.5 text-[10px] font-bold text-slate-400">{d.success?"PASS tanggal ini":"Belum PASS"}</div></div></div><div className="space-y-2 p-3"><div className="flex items-center justify-between gap-3 text-[10px]"><span className="font-black uppercase tracking-wider text-slate-400">Fitness</span><span className="text-right font-black text-slate-600">{fitness(x.fitness_source)}</span></div><div className="rounded-xl bg-slate-50 p-3 text-[10px] font-bold leading-4 text-slate-600">{d?.status?.reason||"-"}</div></div></article>})}</section><section className="mt-4 hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:block"><div className="overflow-x-auto"><table className="w-full min-w-[1120px] text-left"><thead className="bg-slate-50 text-[9px] font-black uppercase tracking-wider text-slate-500"><tr>{["Member","Nutrisi","Workout","Steps","Point","Streak","Fitness","Status"].map(x=><th key={x} className="px-4 py-3">{x}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{daily.map((x:any)=>{const d=x.day||{};return <tr key={x.id} className="align-top hover:bg-slate-50"><td className="px-4 py-4"><b className="text-sm">{x.name}</b><div className="mt-1 text-[10px] font-bold text-slate-400">{x.code} · {x.company_name} · {x.group_name}</div></td><td className="px-4 py-4 text-xs font-black">{f(d.nutrition_count)} / 3<div className="mt-1 text-[10px] text-slate-400">{f(d.nutrition_calories)} kkal</div></td><td className="px-4 py-4 text-xs font-black">{f(d.workout_calories)} / {f(d.workout_target_calories)} kkal<div className="mt-1 text-[10px] text-slate-400">efektif {d.target_effective_from||"baseline/default"}</div></td><td className="px-4 py-4 text-xs font-black text-blue-700">{f(d.steps)}<div className="mt-1 text-[10px] text-slate-400">target display {f(x?.target?.steps)}</div></td><td className="px-4 py-4 text-xs font-black text-violet-700">⭐ {f(d.points)} pt<div className="mt-1 text-[10px] text-slate-400">ledger</div></td><td className="px-4 py-4 text-xs font-black">🔥 {f(x?.streak?.current_streak)} hari<div className="mt-1 text-[10px] text-slate-400">{d.success?"PASS tanggal ini":"Belum PASS"}</div></td><td className="px-4 py-4 text-xs font-black text-slate-600">{fitness(x.fitness_source)}</td><td className="px-4 py-4"><span className={`inline-flex rounded-full border px-3 py-1.5 text-[9px] font-black uppercase ${badge(d?.status?.key)}`}>{d?.status?.label||"-"}</span><div className="mt-2 max-w-[17rem] text-[10px] font-bold leading-4 text-slate-500">{d?.status?.reason||"-"}</div></td></tr>})}</tbody></table></div></section></>:<><section className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Peserta" value={f(rows.length)} note="sesuai filter" tone="blue"/><Stat label="Streak Aktif" value={f(rows.filter((x:any)=>Number(x?.streak?.current_streak)>0).length)} note="current streak > 0" tone="teal"/><Stat label="On Track Hari Ini" value={f(rows.filter((x:any)=>c(x?.today?.status?.key)==="on_track").length)} note="status hari ini" tone="emerald"/><Stat label="Follow Up" value={f(rows.filter((x:any)=>c(x?.today?.status?.key)==="follow_up").length)} note="hari ini" tone="orange"/></section><section className="mt-4 grid gap-4 xl:grid-cols-2">{rows.map((x:any)=><article key={x.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex justify-between gap-3"><div><div className="text-base font-black">{x.name}</div><div className="mt-1 text-[10px] font-bold text-slate-400">{x.code} · {x.company_name} · {x.group_name}</div></div><div className="rounded-xl bg-teal-50 px-3 py-2 text-sm font-black text-teal-800">🔥 {f(x?.streak?.current_streak)} hari</div></div><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5"><div><small className="font-black text-slate-400">{scope==="admin"?"PASS Periode":"PASS 7 Hari"}</small><div className="font-black text-emerald-700">{f(x?.weekly?.success_days)} / {scope==="admin"?f(periodDays):"7"}</div></div><div><small className="font-black text-slate-400">Avg Nutrisi</small><div className="font-black">{f(x?.weekly?.average_nutrition_calories)} kkal</div></div><div><small className="font-black text-slate-400">Avg Workout</small><div className="font-black text-blue-700">{f(x?.weekly?.average_workout_calories)} kkal</div></div><div><small className="font-black text-slate-400">Avg Steps</small><div className="font-black text-blue-700">{f(x?.weekly?.average_steps)}</div></div><div><small className="font-black text-slate-400">Point Periode</small><div className="font-black text-violet-700">⭐ {f(x?.weekly?.total_points)} pt</div></div></div><div className="mt-4 grid grid-cols-7 gap-1">{(x.days||[]).map((d:any)=><div key={d.date} title={d?.status?.reason} className={`rounded-xl border px-1 py-2 text-center ${d.success?"border-emerald-100 bg-emerald-50":c(d?.status?.key)==="not_updated"?"border-slate-100 bg-slate-50":"border-orange-100 bg-orange-50"}`}><div className="text-[8px] font-black text-slate-400">{c(d.label).slice(0,3)}</div><div className="mt-1 text-base">{d.success?"✓":c(d?.status?.key)==="not_updated"?"·":"!"}</div><div className="text-[8px] font-black text-slate-500">{f(d.workout_calories)} kkal</div><div className="mt-0.5 text-[8px] font-black text-violet-700">⭐ {f(d.points)} pt</div></div>)}</div></article>)}</section></>}
  <div className="mt-4 rounded-2xl border border-teal-100 bg-teal-50 p-4 text-[10px] font-bold text-teal-900">Source contract: <b>Participant/Coach canonical</b>. {scope==="coach"?"Daftar member dibatasi assignment Coach yang aktif dan memakai contract akses yang sama dengan Portal Coach. ":""}Steps ditampilkan untuk monitoring tetapi bukan syarat streak. Point dibaca read-only dari ledger canonical <b>wellness_point_logs</b>; halaman ini tidak memberi atau menghitung ulang point. Halaman ini read-only.</div>
 </div></main>
}
