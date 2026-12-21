"use client";
import {useCallback,useEffect,useState} from "react";

const fields=[
 {key:"nutrition",label:"Target kalori makanan",unit:"kkal/hari",step:1},
 {key:"workout",label:"Target kalori workout",unit:"kkal aktif/hari",step:1},
 {key:"steps",label:"Target langkah",unit:"langkah/hari",step:1},
 {key:"duration_minutes",label:"Target durasi latihan",unit:"menit/hari aktif",step:1},
 {key:"weight_kg",label:"Goal berat badan",unit:"kg",step:0.1},
] as const;
type Field=typeof fields[number]["key"];
type Draft=Record<Field,string>;
const emptyDraft=():Draft=>({nutrition:"",workout:"",steps:"",duration_minutes:"",weight_kg:""});
const emptyProfile=()=>({age_years:"",gender:"",height_cm:"",weight_kg:"",goal_weight_kg:"",adult_health_confirmed:false});
const card="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm";
const input="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none disabled:bg-slate-50";
const btn="rounded-xl bg-teal-700 px-4 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50";
const num=(v:any)=>typeof v==="number"&&Number.isFinite(v)&&v>0?v.toLocaleString("id-ID",{maximumFractionDigits:1}):"—";
const endpoint="/api/wellness/participant/setup-target";

export default function ParticipantSetupTarget({onSaved}:{onSaved:()=>Promise<void>}){
 const [data,setData]=useState<any>(null);
 const [draft,setDraft]=useState<Draft>(emptyDraft);
 const [profile,setProfile]=useState(emptyProfile);
 const [preview,setPreview]=useState<any>(null);
 const [month,setMonth]=useState(-1);
 const [comment,setComment]=useState("");
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const [locked,setLocked]=useState(false);
 const [error,setError]=useState(false);
 const reload=useCallback(async()=>{
  setBusy(true);setError(false);setMessage("");setPreview(null);setMonth(-1);setDraft(emptyDraft());setProfile(emptyProfile());
  try{
   const response=await fetch(endpoint,{cache:"no-store",credentials:"same-origin"});
   const json=await response.json();
   if(!response.ok||!json.ok||!json.enabled)throw new Error(json.message||"Setup Target tidak tersedia.");
   setData(json);setLocked(false);
  }catch(e:any){setData(null);setLocked(true);setError(true);setMessage(e.message||"Gagal memuat target.");}
  finally{setBusy(false);}
 },[]);
 useEffect(()=>{void reload();},[reload]);
 const request=async(body:any)=>{
  const response=await fetch(endpoint,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const json=await response.json();
  if(!response.ok||!json.ok){if(response.status===409)setLocked(true);throw new Error(json.message||"Permintaan gagal.");}
  return json;
 };
 const updateProfile=(key:keyof ReturnType<typeof emptyProfile>,value:string|boolean)=>{
  setProfile(p=>({...p,[key]:value}));setPreview(null);setMonth(-1);
 };
 const calculate=async()=>{
  if(!data||busy)return;
  setBusy(true);setError(false);setMessage("");setPreview(null);setMonth(-1);
  try{setPreview(await request({action:"calculate",version:data.version,profile}));}
  catch(e:any){setError(true);setMessage(e.message||"Rekomendasi gagal dihitung.");}
  finally{setBusy(false);}
 };
 // WELLNESS_LIVE_BMI_V1: displayed BMI follows the same stored-profile priority as the calculator.
 const stored=data?.bmi_profile;
 const height=Number(stored?.height_cm)||Number(profile.height_cm);
 const weight=Number(stored?.weight_kg)||Number(profile.weight_kg);
 const age=Number(stored?.age_years)||Number(profile.age_years);
 const bmi=height>=120&&height<=230&&weight>=25&&weight<=350 ? weight/(height/100)**2 : 0;
 const bmiCategory=!(age>=18)?"Kategori dewasa belum dapat ditentukan":bmi<18.5?"Berat badan kurang":bmi<25?"Rentang normal":bmi<30?"Berat badan berlebih":"Obesitas";
 const r=preview?.calculation?.recommendation;
 const b=preview?.calculation?.baseline;
 const clinical=preview?.calculation?.clinical;
 const nutrition=preview?.calculation?.nutrition;
 const eligibleNutrition=Boolean(preview?.clinicalOk);
 const suggested:Record<Field,number>={
   nutrition:eligibleNutrition?Number(r?.nutrition_calorie_target||0):0,
   workout:Number(r?.active_calorie_target||0),steps:Number(r?.step_target||0),
   duration_minutes:Number(r?.exercise_minutes_target||0),weight_kg:eligibleNutrition?Number(r?.target_weight_kg||0):0
 };
 const apply=()=>{
  setDraft(prev=>{const next={...prev};for(const f of fields)if(suggested[f.key]>0)next[f.key]=String(suggested[f.key]);return next;});setMonth(-1);
 };
 const save=async()=>{
  if(!data||!preview||busy||locked)return;
  setBusy(true);setError(false);setMessage("");
  try{
   const json=await request({action:"save",version:data.version,profile,targets:draft,month,comment});
   setMessage(json.message||"Target tersimpan.");
   if(json.version)setData((previous:any)=>({...previous,...json}));
   if(!json.verified){setLocked(true);setError(true);return;}
   setDraft(emptyDraft());setComment("");setPreview(null);setMonth(-1);
   try{await onSaved();}catch{setMessage("Target tersimpan; muat ulang portal untuk melihat perubahannya.");}
  }catch(e:any){setError(true);setMessage(e.message||"Gagal menyimpan target.");}
  finally{setBusy(false);}
 };
 return <section className="space-y-4">
  <div className="flex items-start justify-between gap-3"><div><h2 className="text-xl font-black text-slate-900">Setup Target</h2><p className="mt-1 text-xs text-slate-600">Atur target pribadi. Perubahan berlaku mulai hari penyimpanan (WIB), bukan pada histori hari sebelumnya.</p></div>
   <button type="button" onClick={()=>void reload()} disabled={busy} className="rounded-xl border bg-white px-3 py-2 text-xs font-bold text-teal-800 disabled:opacity-50">Muat ulang</button></div>
  {message?<p role={error?"alert":"status"} className={`rounded-xl p-3 text-sm ${error?"bg-amber-50 text-amber-900":"bg-teal-50 text-teal-900"}`}>{message}</p>:null}
  {!data?<p className="text-sm text-slate-600">{busy?"Memuat target pribadi...":"Target belum dapat dimuat."}</p>:<>
   <div className={card}><h3 className="font-black text-slate-900">Target saat ini</h3><div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">{fields.map(f=><div key={f.key} className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-600">{f.label}</p><p className="mt-1 text-lg font-black text-teal-800">{num(data.targets?.[f.key])}</p><p className="text-xs text-slate-500">{f.unit}</p></div>)}</div></div>
   <div className={card}>
    <h3 className="font-black text-slate-900">Kalkulator rekomendasi target</h3>
    <p className="mt-1 text-xs text-slate-600">Menggunakan riwayat aktivitas 14 hari dan data kesehatan yang tersedia. Data tambahan di bawah hanya dipakai untuk kalkulasi jika data tersebut belum tersedia.</p>
    <div className="mt-3 grid grid-cols-2 gap-3">
     <label className="text-xs font-bold text-slate-700">Usia (tahun, jika belum tercatat)<input type="number" min={18} max={119} className={input} value={stored?.age_years>0?stored.age_years:profile.age_years} onChange={e=>updateProfile("age_years",e.target.value)} disabled={busy||locked||stored?.age_years>0}/></label>
     <label className="text-xs font-bold text-slate-700">Jenis kelamin (jika belum tercatat)<select className={input} value={profile.gender} onChange={e=>updateProfile("gender",e.target.value)} disabled={busy||locked}><option value="">Pakai data tercatat</option><option value="female">Perempuan</option><option value="male">Laki-laki</option></select></label>
     <label className="text-xs font-bold text-slate-700">Tinggi badan (cm, jika belum tercatat)<input type="number" step="0.1" className={input} value={stored?.height_cm>0?stored.height_cm:profile.height_cm} onChange={e=>updateProfile("height_cm",e.target.value)} disabled={busy||locked||stored?.height_cm>0}/></label>
     <label className="text-xs font-bold text-slate-700">Berat badan (kg, jika belum tercatat)<input type="number" step="0.1" className={input} value={stored?.weight_kg>0?stored.weight_kg:profile.weight_kg} onChange={e=>updateProfile("weight_kg",e.target.value)} disabled={busy||locked||stored?.weight_kg>0}/></label>
     <div className="col-span-2 rounded-2xl border border-teal-100 bg-teal-50 p-4">
      <h4 className="text-sm font-black text-teal-950">Kalkulator BMI</h4>
      <div className="mt-2 flex flex-wrap items-center gap-3"><p className="text-3xl font-black text-teal-900">{bmi>0?bmi.toLocaleString("id-ID",{minimumFractionDigits:1,maximumFractionDigits:1}):"—"} <span className="text-xs font-normal">kg/m²</span></p>{bmi>0?<p className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-700">{bmiCategory}</p>:<p className="text-xs text-slate-600">Isi BB dan TB untuk menghitung BMI.</p>}</div>
      {bmi>0?<p className="mt-1 text-xs text-slate-600">{weight} kg ÷ ({height/100} m × {height/100} m) · {stored?.height_cm>0&&stored?.weight_kg>0?stored.source:"Data kalkulasi mandiri"}</p>:null}
      <p className="mt-2 text-xs text-slate-600">BMI adalah indikator skrining, bukan diagnosis. Kategori dewasa menggunakan batas WHO umum; bukan untuk kehamilan atau anak.</p>
     </div>
     <label className="col-span-2 text-xs font-bold text-slate-700">Goal BB (kg, opsional)<input type="number" step="0.1" className={input} value={profile.goal_weight_kg} placeholder="Gunakan rekomendasi sistem" onChange={e=>updateProfile("goal_weight_kg",e.target.value)} disabled={busy||locked}/></label>
    </div>
    <label className="mt-4 flex gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-700"><input type="checkbox" checked={profile.adult_health_confirmed} onChange={e=>updateProfile("adult_health_confirmed",e.target.checked)} disabled={busy||locked}/>Saya berusia 18 tahun atau lebih, tidak sedang hamil/menyusui, dan tidak memiliki kondisi atau anjuran medis yang memerlukan pengaturan aktivitas atau nutrisi khusus. Jika ragu, konsultasikan dengan Nakes.</label>
    <button type="button" onClick={()=>void calculate()} disabled={busy||locked||!profile.adult_health_confirmed} className={btn+" mt-3 w-full"}>{busy?"Memproses...":"Hitung Rekomendasi"}</button>
   </div>
   {preview&&r?<div className={card}>
    <h3 className="font-black text-slate-900">Hasil rekomendasi</h3>
    <p className="mt-1 text-xs text-slate-600">{preview.calculation.start_date} s.d. {preview.calculation.end_date} · {b?.observed_days||0} hari tercatat</p>
    {clinical?<div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-700"><p className="font-bold">{clinical.source||"Profil kesehatan"} {clinical.measured_at? "· "+String(clinical.measured_at).slice(0,10):""}</p><p className="mt-1">BB {num(clinical.weight_kg)} kg · TB {num(clinical.height_cm)} cm · BMI {num(clinical.bmi)} · Usia {num(clinical.age_years)}</p>{eligibleNutrition&&nutrition?<p className="mt-1">BMR {num(nutrition.bmr_calories)} kkal · estimasi TDEE {num(nutrition.maintenance_calories)} kkal</p>:null}</div>:null}
    <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-slate-600"><div className="rounded-xl bg-slate-50 p-2">Baseline workout<p className="font-bold">{num(b?.active_calories_per_active_day)} kkal</p></div><div className="rounded-xl bg-slate-50 p-2">Baseline langkah<p className="font-bold">{num(b?.steps_per_recorded_day)}</p></div><div className="rounded-xl bg-slate-50 p-2">Baseline durasi<p className="font-bold">{num(b?.exercise_minutes_per_active_day)} menit</p></div></div>
    <div className="mt-3 grid grid-cols-2 gap-2">{fields.map(f=><div className="rounded-xl border border-teal-100 bg-teal-50 p-3" key={f.key}><p className="text-xs text-teal-900">{f.label}</p><p className="font-black text-teal-900">{num(suggested[f.key])} <span className="text-xs font-normal">{f.unit}</span></p></div>)}</div>
    {!eligibleNutrition?<p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Rekomendasi nutrisi dan BB belum dapat diterapkan secara mandiri. Lengkapi data atau minta review Nakes/Coach.</p>:null}
    {eligibleNutrition&&r.phase_monthly_milestones_kg?.length?<div className="mt-4"><h4 className="text-sm font-black">Milestone program {r.phase_duration_months} bulan</h4><div className="mt-2 grid grid-cols-2 gap-2">{r.phase_monthly_milestones_kg.map((v:number,i:number)=>{const calories=Number(r.phase_monthly_nutrition_targets?.[i]||0);const allowed=calories>=suggested.nutrition&&calories>0;return <div key={i} className="rounded-xl border p-3 text-xs"><p className="font-bold">Bulan {i+1}</p><p>BB {num(v)} kg</p>{allowed?<><p>{num(calories)} kkal/hari</p><button type="button" className="mt-2 rounded-lg border border-teal-600 px-2 py-1 font-bold text-teal-800 disabled:opacity-50" disabled={busy||locked} onClick={()=>{setMonth(i);setDraft(d=>({...d,nutrition:String(calories)}));}}>Pakai target</button></>:<p className="text-slate-500">Evaluasi saat mencapai fase ini</p>}</div>;})}</div></div>:null}
    {preview.calculation.quality?.warnings?.length>0?<div className="mt-3 space-y-1 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">{[...new Set<string>((preview.calculation.quality.warnings as string[]).filter(v=>eligibleNutrition||!/(\bkg\b|\bkkal\b|\bBMI\b|kalori)/i.test(v)))].map((v,i)=><p key={i}>{v}</p>)}</div>:null}
    <button type="button" className={btn+" mt-3 w-full"} disabled={busy||locked||!Object.values(suggested).some(v=>v>0)} onClick={apply}>Gunakan Rekomendasi</button>
   </div>:null}
   <div className={card}><h3 className="font-black">Atur target pribadi</h3><p className="mt-1 text-xs text-slate-600">Isi hanya target yang ingin diubah. Target mandiri diperiksa berdasarkan rekomendasi dan tidak dapat melewati batas yang disetujui.</p>
    <div className="mt-3 grid grid-cols-2 gap-3">{fields.map(f=><label key={f.key} className="text-xs font-bold text-slate-700">{f.label} ({f.unit})<input type="number" min={f.step} step={f.step} className={input} placeholder={num(data.targets?.[f.key])} value={draft[f.key]} onChange={e=>{setDraft(d=>({...d,[f.key]:e.target.value}));if(f.key==="nutrition")setMonth(-1);}} disabled={busy||locked||!preview||(f.key==="nutrition"||f.key==="weight_kg"? !eligibleNutrition:!preview.activityLimits?.[f.key])}/></label>)}</div>
    <label className="mt-3 block text-xs font-bold text-slate-700">Catatan perubahan (opsional)<textarea className={input} maxLength={500} rows={2} disabled={busy||locked} value={comment} onChange={e=>setComment(e.target.value)} /></label>
    <button type="button" className={btn+" mt-3 w-full"} disabled={busy||locked||!preview||!Object.values(draft).some(v=>v.trim()!=="")} onClick={()=>void save()}>{busy?"Memproses...":"Simpan Target"}</button>
    <p className="mt-2 text-xs text-slate-500">Untuk mengubah Goal BB, isi Goal BB di kalkulator kemudian hitung ulang terlebih dahulu.</p>
   </div>
   <div className={card}><h3 className="font-black">Riwayat perubahan target</h3>{data.last_self_update?.comment?<p className="mt-2 text-xs text-slate-600">Catatan terakhir: {data.last_self_update.comment}</p>:null}{data.revisions?.length? <div className="mt-2 divide-y">{data.revisions.map((row:any,i:number)=><div key={i} className="py-3 text-xs text-slate-600"><p className="font-bold text-slate-900">{row.date} · {row.scope}</p><p>{fields.map(f=>f.label+" "+num(row.values?.[f.key])).join(" · ")}</p></div>)}</div>:<p className="mt-2 text-xs text-slate-500">Belum ada revisi target tercatat.</p>}</div>
  </>}
 </section>;
}
