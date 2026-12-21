"use client";
import {useEffect,useRef,useState} from "react";
import type {FoodPhotoItem,FoodPhotoSelection} from "@/lib/wellness/foodPhotoAi";
export type AppliedFoodPhoto=FoodPhotoSelection&{saveAllowed:boolean};
const endpoint="/api/wellness/participant/food-photo-ai";
const field="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800";
const button="rounded-xl bg-teal-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-40";
const label="block text-xs font-bold text-slate-600";

// WELLNESS_AI_FOOD_MASTER_CORRECTION_V1
// Same authenticated, relevance-ranked master endpoint as manual nutrition.
// Correction is an on-device review operation, never a new Gemini request.
type MasterFood = {name:string;category:string;baseCalories:number};
type PortionFraction = "1/4" | "1/3" | "1/2" | "1";
const fractions:Record<PortionFraction,number>={"1/4":0.25,"1/3":1/3,"1/2":0.5,"1":1};
type MasterSelection=MasterFood&{fraction:PortionFraction;quantity:number};
type ReviewRow=FoodPhotoItem&{master?:MasterSelection};
function readMasterFood(raw:unknown):MasterFood|null{
 if(!raw||typeof raw!=="object")return null;
 const item=raw as Record<string,unknown>;
 const name=String(item.food_name??item.name??item.nama_makanan??"").trim();
 const value=item.calories??item.calorie??item.kalori;
 if(typeof value!=="number"&&(typeof value!=="string"||!value.trim()))return null;
 const baseCalories=Number(value);
 if(!name||name.length>90||/^[=+@-]/.test(name)||/[\u0000-\u001f\u007f]/.test(name)||!Number.isFinite(baseCalories)||baseCalories<0||baseCalories>5000)return null;
 return {name,category:String(item.category??item.kategori??"").trim().slice(0,100),baseCalories};
}
function masterRow(master:MasterSelection):ReviewRow{
 return {name:master.name,portion:master.fraction+" porsi"+(master.quantity>1?" x "+master.quantity:""),
  // The master API normalizes kcal per portion; it does not supply reliable gram weights.
  grams:null,calories:Math.round(master.baseCalories*fractions[master.fraction]*master.quantity),master};
}
function FoodMasterPicker({initialQuery,disabled,onChoose,onClose}:{initialQuery:string;disabled:boolean;onChoose:(item:MasterFood)=>void;onClose:()=>void}){
 const [query,setQuery]=useState(initialQuery);
 const [result,setResult]=useState<{query:string;rows:MasterFood[];error:boolean}|null>(null);
 const [retry,setRetry]=useState(0);
 const q=query.trim();
 useEffect(()=>{
  if(!q)return;
  const controller=new AbortController();
  const timer=window.setTimeout(async()=>{
   try{
    const response=await fetch("/api/wellness/reference/foods?q="+encodeURIComponent(q)+"&mode=suggest",{cache:"no-store",credentials:"same-origin",signal:controller.signal});
    const data=await response.json();
    if(!response.ok||data?.ok===false||!Array.isArray(data?.foods))throw Error("Search failed");
    const rows=(data.foods as unknown[]).map(readMasterFood).filter((row):row is MasterFood=>row!==null);
    if(!controller.signal.aborted)setResult({query:q,rows:rows.slice(0,8),error:false});
   }catch{
    if(!controller.signal.aborted)setResult({query:q,rows:[],error:true});
   }
  },220);
  return()=>{window.clearTimeout(timer);controller.abort();};
 },[q,retry]);
 const current=result?.query===q?result:null;
 return <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50 p-3">
  <div className="flex items-center justify-between gap-2"><h5 className="text-xs font-black text-teal-900">Cari di Master KaloriData</h5><button type="button" disabled={disabled} onClick={onClose} className="text-xs font-bold text-slate-600">Tutup</button></div>
  <input autoFocus type="search" aria-label="Cari makanan dari Master KaloriData" value={query} onChange={e=>setQuery(e.target.value)} maxLength={90} placeholder="Ketik nama makanan..." className={field} disabled={disabled}/>
  {!q?<p className="text-xs text-slate-600">Ketik nama makanan untuk mencari referensi.</p>:!current?<p role="status" className="text-xs text-slate-600">Mencari makanan...</p>:current.error?<div role="status" className="flex flex-wrap items-center gap-2 text-xs text-rose-700">Pencarian gagal. <button type="button" disabled={disabled} className="font-bold underline" onClick={()=>{setResult(null);setRetry(n=>n+1);}}>Coba lagi</button></div>:!current.rows.length?<p role="status" className="text-xs text-slate-600">Makanan tidak ditemukan. Coba kata lain atau tetap gunakan estimasi manual.</p>:<div className="max-h-64 space-y-1 overflow-y-auto">
   {current.rows.map((item,i)=><button type="button" disabled={disabled} key={item.name+"-"+i} onClick={()=>onChoose(item)} className="flex w-full items-center justify-between gap-2 rounded-xl bg-white p-3 text-left hover:bg-teal-100 disabled:opacity-50">
    <span className="min-w-0"><span className="block break-words text-sm font-bold text-slate-900">{item.name}</span>{item.category?<span className="block text-xs text-slate-500">{item.category}</span>:null}</span>
    <span className="shrink-0 text-xs font-bold text-teal-800">{item.baseCalories.toLocaleString("id-ID",{maximumFractionDigits:2})} kkal/porsi</span>
   </button>)}
  </div>}
 </div>;
}
async function foodOnlyJpeg(file:File){
 if(!file.type.startsWith("image/")||file.size>15_000_000)throw Error("Pilih gambar maksimal 15 MB.");
 const url=URL.createObjectURL(file);
 try{
  const image=await new Promise<HTMLImageElement>((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error("Foto tidak dapat dibaca."));i.src=url;});
  const canvas=document.createElement("canvas");
  const scale=Math.min(1,1200/Math.max(image.naturalWidth,image.naturalHeight));
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const ctx=canvas.getContext("2d");if(!ctx)throw Error("Browser tidak mendukung pemrosesan foto.");
  ctx.fillStyle="#ffffff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const blob=await new Promise<Blob>((res,rej)=>canvas.toBlob(b=>b?res(b):rej(Error("Foto gagal diproses.")),"image/jpeg",0.75));
  if(blob.size>1_000_000)throw Error("Foto terlalu besar. Pilih gambar lebih kecil.");
  // Strip APP/COM metadata from freshly encoded JPEG; keep JFIF and all image data.
  const b=new Uint8Array(await blob.arrayBuffer()),parts=[b.slice(0,2)];
  let i=2,done=false;
  while(i+3<b.length){
   const start=i;if(b[i++]!==255)throw Error("JPEG tidak valid.");
   while(b[i]===255)i++;
   const m=b[i++];
   if(m===218){parts.push(b.slice(start));done=true;break;}
   const n=(b[i]<<8)|b[i+1];if(n<2||i+n>b.length)throw Error("JPEG tidak valid.");
   if(!((m>=225&&m<=239)||m===254))parts.push(b.slice(start,i+n));
   i+=n;
  }
  if(!done)throw Error("JPEG tidak valid.");
  return new Blob(parts,{type:"image/jpeg"});
 }finally{URL.revokeObjectURL(url);}
}
export default function GeminiFoodPhoto({photo,setPhoto,onApply,onInvalidate,onReviewPendingChange,applied,disabled}:{photo:File|null;setPhoto:(f:File|null)=>void;onApply:(x:AppliedFoodPhoto)=>void;onInvalidate:()=>void;onReviewPendingChange:(pending:boolean)=>void;applied:boolean;disabled:boolean}){
 const [status,setStatus]=useState<{enabled:boolean;save_allowed:boolean}|null>(null);
 const [consent,setConsent]=useState(false);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const [rows,setRows]=useState<ReviewRow[]>([]);
 const [searchIndex,setSearchIndex]=useState<number|null>(null);
 const [receipt,setReceipt]=useState("");
 useEffect(()=>{onReviewPendingChange(Boolean(receipt&&!applied));},[receipt,applied,onReviewPendingChange]);
 const [saveAllowed,setSaveAllowed]=useState(false);
 const [preview,setPreview]=useState("");
 const sequence=useRef(0);const mounted=useRef(true);const request=useRef<AbortController|null>(null);
 useEffect(()=>{
  mounted.current=true;
  const c=new AbortController();
  fetch(endpoint,{cache:"no-store",signal:c.signal}).then(r=>r.json()).then(j=>{if(!c.signal.aborted)setStatus({enabled:j.ok===true&&j.enabled===true,save_allowed:j.save_allowed===true});}).catch(()=>{if(!c.signal.aborted)setStatus({enabled:false,save_allowed:false});});
  return()=>{mounted.current=false;c.abort();request.current?.abort();};
 },[]);
 useEffect(()=>{
  if(!photo){setSearchIndex(null);setPreview("");setRows([]);setReceipt("");setMessage("");setConsent(false);sequence.current++;request.current?.abort();setBusy(false);return;}
  const u=URL.createObjectURL(photo);setPreview(u);return()=>URL.revokeObjectURL(u);
 },[photo]);
 const invalidate=()=>{setSearchIndex(null);sequence.current++;request.current?.abort();setBusy(false);setRows([]);setReceipt("");setMessage("");onInvalidate();};
 const analyze=async(file:File)=>{
  if(!consent||status?.enabled!==true||disabled)return;
  invalidate();
  const id=sequence.current;const c=new AbortController();request.current=c;
  setBusy(true);setMessage("Gemini sedang membaca foto makanan...");
  try{
   const converted=await foodOnlyJpeg(file);
   if(c.signal.aborted||id!==sequence.current)return;
   const form=new FormData();form.append("photo",converted,"food.jpg");form.append("consent","food_only_v1");
   const r=await fetch(endpoint,{method:"POST",body:form,signal:c.signal,credentials:"same-origin"});const j=await r.json();
   if(!mounted.current||c.signal.aborted||id!==sequence.current)return;
   if(!r.ok||!j.ok){
    const retry=j.retry_at?new Date(j.retry_at):null;
    const when=retry&&!Number.isNaN(retry.getTime())?" Coba lagi setelah "+retry.toLocaleString("id-ID",{timeZone:"Asia/Jakarta"})+" WIB.":"";
    throw Error((j.message||"Analisis belum tersedia.")+when);
   }
   setRows(j.items);setReceipt(j.receipt);setSaveAllowed(j.save_allowed===true);setMessage("Periksa perkiraan makanan dan porsi. Ubah jika tidak sesuai.");
  }catch(e:any){if(mounted.current&&!c.signal.aborted&&id===sequence.current)setMessage(e?.message||"Analisis gagal. Gunakan input manual.");}
  finally{if(mounted.current&&id===sequence.current)setBusy(false);}
 };
 const edit=(index:number,key:keyof FoodPhotoItem,value:string)=>{
  onInvalidate();
  setRows(old=>old.map((r,i)=>{
   if(i!==index)return r;
   if(key==="grams"){
    const grams=value.trim()===""?null:Number(value);
    const calories=r.grams && grams && Number.isFinite(grams)&&grams>0&&Number.isFinite(r.calories)?Math.round(r.calories*grams/r.grams):r.calories;
    return {...r,grams,calories};
   }
   return {...r,[key]:key==="calories"?(value.trim()===""?NaN:Number(value)):value};
  }));
 };
 const selectMaster=(index:number,item:MasterFood)=>{
  if(disabled||index<0||index>rows.length||(index===rows.length&&rows.length>=12))return;
  onInvalidate();setSearchIndex(null);
  setRows(old=>{
   const corrected=masterRow({...item,fraction:"1",quantity:1});
   return index===old.length&&old.length<12?[...old,corrected]:old.map((row,i)=>i===index?corrected:row);
  });
 };
 const changeMasterPortion=(index:number,fraction:PortionFraction,quantity:number)=>{
  if(disabled||!Object.prototype.hasOwnProperty.call(fractions,fraction)||!Number.isInteger(quantity)||quantity<1||quantity>99)return;
  onInvalidate();
  setRows(old=>old.map((row,i)=>i===index&&row.master?masterRow({...row.master,fraction,quantity}):row));
 };
 const manualEdit=(index:number)=>{
  onInvalidate();setSearchIndex(null);
  setRows(old=>old.map((row,i)=>i===index?{name:row.name,portion:row.portion,grams:row.grams,calories:row.calories}:row));
 };
 const valid=Boolean(receipt&&rows.length&&rows.length<=12&&rows.every(r=>r.name.trim()&&r.portion.trim()&&Number.isFinite(r.calories)&&r.calories>=0&&r.calories<=5000&&(r.grams===null||Number.isFinite(r.grams)&&r.grams>0&&r.grams<=5000))&&rows.reduce((n,r)=>n+r.calories,0)<=12000);
 const total=rows.reduce((n,r)=>n+(Number.isFinite(r.calories)?r.calories:0),0);
 return <div className="space-y-3 rounded-2xl border border-teal-100 bg-teal-50/40 p-4">
  <div><h3 className="text-sm font-black text-slate-900">Foto makanan · Gemini AI</h3><p className="mt-1 text-xs text-slate-600">Foto makanan saja. Gemini memperkirakan nama, porsi, berat dan kalori untuk makanan yang terlihat. Hasil bukan pengukuran pasti.</p></div>
  {status?.enabled===true?<label className="flex items-start gap-2 rounded-xl bg-white p-3 text-xs text-slate-700"><input type="checkbox" checked={consent} disabled={disabled} onChange={e=>{setConsent(e.target.checked);if(!e.target.checked)invalidate();}}/><span>Saya setuju analisis foto makanan oleh Google Gemini (layanan gratis). Foto dapat digunakan Google untuk peningkatan layanan. Foto tidak memuat wajah, nama, dokumen, informasi pribadi atau kesehatan. Input manual tetap tersedia tanpa AI.</span></label>:<p className="text-xs text-slate-600">{status===null?"Memeriksa akses Gemini...":"AI belum aktif untuk perusahaan ini. Foto dapat dipilih untuk input manual seperti biasa."}</p>}
  <div className="flex flex-wrap items-center gap-2"><label className="cursor-pointer rounded-xl bg-white px-4 py-3 text-xs font-bold text-teal-900 shadow-sm">Pilih Foto / Kamera<input type="file" accept="image/*" disabled={disabled} className="sr-only" onChange={e=>{const f=e.target.files?.[0]||null;e.target.value="";invalidate();setPhoto(f);if(f&&consent&&status?.enabled)void analyze(f);}}/></label>{photo?<button type="button" disabled={disabled} onClick={()=>{invalidate();setPhoto(null);}} className="text-xs font-bold text-slate-600">Hapus foto</button>:null}<span className="max-w-full truncate text-xs text-slate-600">{photo?.name||"Belum ada foto"}</span></div>
  {preview?<img src={preview} alt="Foto makanan yang dipilih" className="max-h-52 max-w-full rounded-xl object-contain"/>:null}
  {status?.enabled && photo && !rows.length?<button type="button" disabled={!consent||busy||disabled} className={button} onClick={()=>void analyze(photo)}>{busy?"Menganalisis...":"Analisis Foto (gratis)"}</button>:null}
  {message?<p role="status" className="rounded-lg bg-white p-2 text-xs text-slate-700">{message}</p>:null}
  {photo&&!receipt?<button type="button" disabled={disabled} className="w-full rounded-xl border border-teal-300 bg-white px-3 py-3 text-sm font-bold text-teal-800" onClick={()=>{invalidate();setConsent(false);setMessage("Input manual aktif. Isi nama makanan dari Master KaloriData; foto tetap terpilih.");}}>Gunakan input manual (tanpa AI)</button>:null}
  {rows.length>0?<div className="space-y-3">
   <div className="flex items-center justify-between"><h4 className="text-sm font-black">Hasil estimasi Gemini{rows.some(row=>row.master)?" + koreksi Master KaloriData":""}</h4><span className="font-black text-teal-900">{Math.round(total).toLocaleString("id-ID")} kkal</span></div>
   {rows.map((r,i)=><div key={i} className="space-y-2 rounded-xl border bg-white p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
     <span className={"rounded-full px-2 py-1 text-[10px] font-bold "+(r.master?"bg-emerald-50 text-emerald-800":"bg-slate-100 text-slate-600")}>{r.master?"Referensi Master KaloriData":"Estimasi foto / manual"}</span>
     <button type="button" disabled={disabled} aria-expanded={searchIndex===i} className="rounded-lg bg-teal-50 px-3 py-2 text-xs font-bold text-teal-800 disabled:opacity-50" onClick={()=>setSearchIndex(searchIndex===i?null:i)}>Perbaiki · Cari makanan</button>
    </div>
    {searchIndex===i?<FoodMasterPicker key={"replace-"+i} initialQuery={r.name} disabled={disabled} onChoose={item=>selectMaster(i,item)} onClose={()=>setSearchIndex(null)}/>:null}
    {r.master?<div className="space-y-2 rounded-lg bg-slate-50 p-3">
     <div className="text-sm font-bold text-slate-900">{r.name}</div>
     <div className="text-xs text-slate-600">{r.master.category?r.master.category+" · ":""}{r.master.baseCalories.toLocaleString("id-ID",{maximumFractionDigits:2})} kkal / 1 porsi standar</div>
     <div className="flex flex-wrap items-end gap-2">
      <label className={label+" flex-1 min-w-[110px]"}>Porsi<select className={field} disabled={disabled} value={r.master.fraction} onChange={e=>changeMasterPortion(i,e.target.value as PortionFraction,r.master!.quantity)}><option value="1/4">1/4 porsi</option><option value="1/3">1/3 porsi</option><option value="1/2">1/2 porsi</option><option value="1">1 porsi</option></select></label>
      <div className="space-y-1"><span className={label}>Jumlah</span><div className="flex h-10 items-center overflow-hidden rounded-xl border border-slate-200 bg-white">
       <button type="button" aria-label={"Kurangi jumlah "+r.name} disabled={disabled||r.master.quantity<=1} className="h-full w-9 bg-slate-100 font-bold disabled:opacity-40" onClick={()=>changeMasterPortion(i,r.master!.fraction,r.master!.quantity-1)}>−</button>
       <span className="min-w-9 px-2 text-center text-sm font-bold">{r.master.quantity}</span>
       <button type="button" aria-label={"Tambah jumlah "+r.name} disabled={disabled||r.master.quantity>=99} className="h-full w-9 bg-slate-100 font-bold disabled:opacity-40" onClick={()=>changeMasterPortion(i,r.master!.fraction,r.master!.quantity+1)}>+</button>
      </div></div>
      <div className="shrink-0 rounded-xl bg-teal-100 px-3 py-3 text-xs font-bold text-teal-900">{r.calories.toLocaleString("id-ID")} kkal</div>
     </div>
     <p className="text-xs text-slate-600">Berat dari tebakan AI tidak digunakan. Pilih porsi yang sesuai.</p>
     <button type="button" disabled={disabled} className="text-xs font-bold text-teal-800 underline" onClick={()=>manualEdit(i)}>Edit manual</button>
    </div>:<div className="grid grid-cols-2 gap-2">
     <label className={label+" col-span-2"}>Nama makanan<input maxLength={90} className={field} value={r.name} disabled={disabled} onChange={e=>edit(i,"name",e.target.value)}/></label>
     <label className={label+" col-span-2"}>Porsi<input maxLength={100} className={field} value={r.portion} disabled={disabled} onChange={e=>edit(i,"portion",e.target.value)}/></label>
     <label className={label}>Berat (gram, opsional)<input type="number" className={field} value={r.grams??""} min={1} disabled={disabled} onChange={e=>edit(i,"grams",e.target.value)}/></label>
     <label className={label}>Kalori porsi (kkal)<input type="number" className={field} value={Number.isFinite(r.calories)?r.calories:""} min={0} disabled={disabled} onChange={e=>edit(i,"calories",e.target.value)}/></label>
    </div>}
    <div className="text-right"><button type="button" disabled={disabled} className="text-xs font-bold text-rose-700" onClick={()=>{onInvalidate();setSearchIndex(null);setRows(old=>old.filter((_,k)=>k!==i));}}>Hapus item</button></div>
   </div>)}
   <p className="text-xs text-slate-600">Periksa porsi dan kalori sebelum konfirmasi. Item yang dipilih dari Master KaloriData menggunakan kalori per porsi × porsi × jumlah; hasil lain tetap estimasi.</p>
   {!valid?<p role="status" className="text-xs text-amber-800">Periksa nama, porsi dan nilai kalori sebelum konfirmasi.</p>:null}
   <button type="button" disabled={!valid||disabled||applied} className={button+" w-full"} onClick={()=>{setSearchIndex(null);onApply({items:rows.map(({name,portion,grams,calories})=>({name,portion,grams,calories})),receipt,saveAllowed});}}>{applied?"Estimasi sudah dipakai":"Konfirmasi & gunakan estimasi"}</button>
   {!saveAllowed?<p className="rounded-lg bg-amber-50 p-3 text-xs font-bold text-amber-800">Hasil AI dapat dilihat, tetapi penyimpanan ke spreadsheet belum terverifikasi untuk perusahaan ini. Data tidak dikirim ke spreadsheet perusahaan lain.</p>:null}
  </div>:null}
  {receipt?<div className="space-y-2">
   {rows.length<12?<button type="button" disabled={disabled} aria-expanded={searchIndex===rows.length} className="w-full rounded-xl border border-teal-200 bg-white px-3 py-2 text-xs font-bold text-teal-800" onClick={()=>setSearchIndex(searchIndex===rows.length?null:rows.length)}>+ Tambah makanan dari Master</button>:null}
   {searchIndex===rows.length&&rows.length<12?<FoodMasterPicker key="add-food" initialQuery="" disabled={disabled} onChoose={item=>selectMaster(rows.length,item)} onClose={()=>setSearchIndex(null)}/>:null}
   <button type="button" disabled={disabled} className="text-xs font-bold text-teal-800 underline" onClick={()=>{invalidate();setMessage("Input manual aktif. Masukkan makanan pada kolom Nama Makanan.");}}>Gunakan input manual</button>
  </div>:null}
 </div>;
}
