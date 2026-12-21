"use client";
import {useEffect,useRef,useState} from "react";
import type {FoodPhotoItem,FoodPhotoSelection} from "@/lib/wellness/foodPhotoAi";
export type AppliedFoodPhoto=FoodPhotoSelection&{saveAllowed:boolean};
const endpoint="/api/wellness/participant/food-photo-ai";
const field="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800";
const button="rounded-xl bg-teal-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-40";
const label="block text-xs font-bold text-slate-600";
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
export default function GeminiFoodPhoto({photo,setPhoto,onApply,onInvalidate,applied,disabled}:{photo:File|null;setPhoto:(f:File|null)=>void;onApply:(x:AppliedFoodPhoto)=>void;onInvalidate:()=>void;applied:boolean;disabled:boolean}){
 const [status,setStatus]=useState<{enabled:boolean;save_allowed:boolean}|null>(null);
 const [consent,setConsent]=useState(false);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const [rows,setRows]=useState<FoodPhotoItem[]>([]);
 const [receipt,setReceipt]=useState("");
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
  if(!photo){setPreview("");setRows([]);setReceipt("");setMessage("");setConsent(false);sequence.current++;request.current?.abort();setBusy(false);return;}
  const u=URL.createObjectURL(photo);setPreview(u);return()=>URL.revokeObjectURL(u);
 },[photo]);
 const invalidate=()=>{sequence.current++;request.current?.abort();setBusy(false);setRows([]);setReceipt("");setMessage("");onInvalidate();};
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
   if(!r.ok||!j.ok)throw Error(j.message||"Analisis belum tersedia.");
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
 const valid=Boolean(receipt&&rows.length&&rows.every(r=>r.name.trim()&&r.portion.trim()&&Number.isFinite(r.calories)&&r.calories>=0&&r.calories<=5000&&(r.grams===null||Number.isFinite(r.grams)&&r.grams>0&&r.grams<=5000))&&rows.reduce((n,r)=>n+r.calories,0)<=12000);
 const total=rows.reduce((n,r)=>n+(Number.isFinite(r.calories)?r.calories:0),0);
 return <div className="space-y-3 rounded-2xl border border-teal-100 bg-teal-50/40 p-4">
  <div><h3 className="text-sm font-black text-slate-900">Foto makanan · Gemini AI</h3><p className="mt-1 text-xs text-slate-600">Foto makanan saja. Gemini memperkirakan nama, porsi, berat dan kalori untuk makanan yang terlihat. Hasil bukan pengukuran pasti.</p></div>
  {status?.enabled===true?<label className="flex items-start gap-2 rounded-xl bg-white p-3 text-xs text-slate-700"><input type="checkbox" checked={consent} disabled={disabled} onChange={e=>{setConsent(e.target.checked);if(!e.target.checked)invalidate();}}/><span>Saya setuju analisis foto makanan oleh Google Gemini (layanan gratis). Foto dapat digunakan Google untuk peningkatan layanan. Foto tidak memuat wajah, nama, dokumen, informasi pribadi atau kesehatan. Input manual tetap tersedia tanpa AI.</span></label>:<p className="text-xs text-slate-600">{status===null?"Memeriksa akses Gemini...":"AI belum aktif untuk perusahaan ini. Foto dapat dipilih untuk input manual seperti biasa."}</p>}
  <div className="flex flex-wrap items-center gap-2"><label className="cursor-pointer rounded-xl bg-white px-4 py-3 text-xs font-bold text-teal-900 shadow-sm">Pilih Foto / Kamera<input type="file" accept="image/*" disabled={disabled} className="sr-only" onChange={e=>{const f=e.target.files?.[0]||null;e.target.value="";invalidate();setPhoto(f);if(f&&consent&&status?.enabled)void analyze(f);}}/></label>{photo?<button type="button" disabled={disabled} onClick={()=>{invalidate();setPhoto(null);}} className="text-xs font-bold text-slate-600">Hapus foto</button>:null}<span className="max-w-full truncate text-xs text-slate-600">{photo?.name||"Belum ada foto"}</span></div>
  {preview?<img src={preview} alt="Foto makanan yang dipilih" className="max-h-52 max-w-full rounded-xl object-contain"/>:null}
  {status?.enabled && photo && !rows.length?<button type="button" disabled={!consent||busy||disabled} className={button} onClick={()=>void analyze(photo)}>{busy?"Menganalisis...":"Analisis Foto (gratis)"}</button>:null}
  {message?<p role="status" className="rounded-lg bg-white p-2 text-xs text-slate-700">{message}</p>:null}
  {rows.length>0?<div className="space-y-3">
   <div className="flex items-center justify-between"><h4 className="text-sm font-black">Hasil estimasi Gemini</h4><span className="font-black text-teal-900">{Math.round(total).toLocaleString("id-ID")} kkal</span></div>
   {rows.map((r,i)=><div key={i} className="grid grid-cols-2 gap-2 rounded-xl border bg-white p-3">
    <label className={label+" col-span-2"}>Nama makanan<input maxLength={90} className={field} value={r.name} disabled={disabled} onChange={e=>edit(i,"name",e.target.value)}/></label>
    <label className={label+" col-span-2"}>Porsi<input maxLength={100} className={field} value={r.portion} disabled={disabled} onChange={e=>edit(i,"portion",e.target.value)}/></label>
    <label className={label}>Berat (gram, opsional)<input type="number" className={field} value={r.grams??""} min={1} disabled={disabled} onChange={e=>edit(i,"grams",e.target.value)}/></label>
    <label className={label}>Kalori porsi (kkal)<input type="number" className={field} value={Number.isFinite(r.calories)?r.calories:""} min={0} disabled={disabled} onChange={e=>edit(i,"calories",e.target.value)}/></label>
    <button type="button" disabled={disabled} className="col-span-2 text-right text-xs font-bold text-rose-700" onClick={()=>{onInvalidate();setRows(old=>old.filter((_,k)=>k!==i));}}>Hapus item</button>
   </div>)}
   <p className="text-xs text-slate-600">Perubahan gram menyesuaikan kalori secara proporsional jika berat awal diketahui. Periksa kembali estimasi jika jenis atau porsi makanan diubah.</p>
   <button type="button" disabled={!valid||disabled||applied} className={button+" w-full"} onClick={()=>onApply({items:rows.map(r=>({...r})),receipt,saveAllowed})}>{applied?"Estimasi sudah dipakai":"Konfirmasi & gunakan estimasi"}</button>
   {applied?<button type="button" disabled={disabled} className="text-xs font-bold text-teal-800" onClick={onInvalidate}>Kembali ke Master KaloriData</button>:null}
   {!saveAllowed?<p className="rounded-lg bg-amber-50 p-3 text-xs font-bold text-amber-800">Hasil AI dapat dilihat, tetapi penyimpanan ke spreadsheet belum terverifikasi untuk perusahaan ini. Data tidak dikirim ke spreadsheet perusahaan lain.</p>:null}
  </div>:null}
 </div>;
}
