// WELLNESS_FOOD_PHOTO_GEMINI_FREE_V1: server-only. No paid fallback, no external participant fields.
import {createHmac,timingSafeEqual} from "node:crypto";

export type FoodPhotoItem = {name:string;portion:string;grams:number|null;calories:number};
export type FoodPhotoSelection = {items:FoodPhotoItem[];receipt:string};
export function foodAiConfig(){
 const key=(process.env.WELLNESS_GEMINI_API_KEY||"").trim();
 const model=(process.env.WELLNESS_GEMINI_MODEL||"").trim();
 const allowed=(process.env.WELLNESS_GEMINI_ALLOWED_COMPANY_IDS||"").split(",").map(s=>s.trim()).filter(s=>/^[1-9]\d*$/.test(s));
 // Deliberate administrator confirmation only; provider billing cannot be inspected with an API key.
 const enabled=process.env.WELLNESS_GEMINI_FREE_ONLY==="1" && process.env.WELLNESS_GEMINI_FOOD_DATA_APPROVED==="1" &&
   key.length>20 && /^gemini-[0-9][a-z0-9.-]*-flash(?:-lite)?(?:-[a-z0-9.-]+)?$/.test(model) && allowed.length>0;
 return {key,model,allowed,enabled};
}
export function foodAiCompanyAllowed(participant:any) {
 const cfg=foodAiConfig();
 return cfg.enabled && cfg.allowed.includes(String(participant?.wellness_company_id||""));
}
// This installation's only verified legacy route was company ID 2 (PT Guntner Indonesia).
// Never infer a new company's destination from a client request or a sheet draft.
export function foodAiLegacySaveAllowed(participant:any){
 return Number(participant?.wellness_company_id)===2 &&
   String(process.env.WELLNESS_LEGACY_COMPANY_ID||"").trim()==="2" &&
   process.env.WELLNESS_GEMINI_LEGACY_SAVE_VERIFIED==="1" &&
   Boolean((process.env.WELLNESS_GOOGLE_SHEET_WEBHOOK_URL||"").trim());
}
function trimmed(v:any,n:number){
 if(typeof v!=="string")return "";
 return v.replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,n);
}
// Reject non-food schema, spreadsheet formula prefixes, ambiguous/invalid quantities.
export function validateFoodPhotoItems(raw:unknown):FoodPhotoItem[]{
 if(!Array.isArray(raw)||raw.length<1||raw.length>12)throw Error("Tidak ada daftar makanan valid. Gunakan input manual.");
 const items=raw.map((row:any)=>{
   const name=trimmed(row?.name,90),portion=trimmed(row?.portion,100);
   const calories=row?.calories;const g=row?.grams;
   if(!name || !portion || /^[=+@-]/.test(name) || /^[=+@-]/.test(portion) || typeof calories!=="number" ||
     !Number.isFinite(calories)||calories<0||calories>5000|| (g!==null && (typeof g!=="number" || !Number.isFinite(g)||g<=0||g>5000)))throw Error("Perkiraan makanan belum valid. Periksa nama, porsi dan kalori.");
   return {name,portion,grams:g===null?null:Math.round(g),calories:Math.round(calories)};
 });
 if(items.reduce((n,r)=>n+r.calories,0)>12000)throw Error("Perkiraan total tidak wajar untuk satu catatan. Periksa kembali.");
 return items;
}
function mac(body:string){return createHmac("sha256",foodAiConfig().key).update("wellness-food-receipt-v1:"+body).digest("base64url");}
export function issueFoodReceipt(participant:any){
 const body=Buffer.from(JSON.stringify({kind:"food_photo_v1",id:String(participant.id),company:String(participant.wellness_company_id),model:foodAiConfig().model,expires:Date.now()+30*60*1000})).toString("base64url");
 return body+"."+mac(body);
}
export function verifyFoodReceipt(participant:any,receipt:string){
 if(!foodAiCompanyAllowed(participant)||typeof receipt!=="string"||receipt.length>1200)return false;
 try{
  const [body,signature,extra]=receipt.split(".");
  if(extra||!body||!signature)return false;
  const a=Buffer.from(signature),b=Buffer.from(mac(body));
  if(a.length!==b.length||!timingSafeEqual(a,b))return false;
  const p=JSON.parse(Buffer.from(body,"base64url").toString("utf8"));
  return p.kind==="food_photo_v1" && p.id===String(participant.id) && p.company===String(participant.wellness_company_id) &&
    p.model===foodAiConfig().model && Number.isFinite(p.expires)&&p.expires>Date.now();
 }catch{return false;}
}
export function aiQuotaSubject(participant:any) {return createHmac("sha256",foodAiConfig().key).update("wellness-food-quota-v1:"+String(participant.id)).digest("hex");}
export function buildAiNutritionResult(items:FoodPhotoItem[]){
 const text=items.map(x=>x.name+": "+x.calories+" kkal ("+x.portion+(x.grams?" · "+x.grams+" g":"")+", estimasi AI ditinjau peserta)").join(" | ");
 return {total_calories:items.reduce((n,r)=>n+r.calories,0),original_food_name:items.map(x=>x.name).join(", "),
   breakdown:items.map(x=>({input_name:x.name,matched:false,matched_name:null,category:null,calories:x.calories,portion_fraction:x.portion,
      grams:x.grams,base_calories:null,reference_id:null,status:"gemini_photo_reviewed_v1"})),
   detected_foods_text:text,calorie_match_status:"gemini_photo_reviewed_v1",portion_estimate_source:"gemini_photo_reviewed_v1",submitted_calories_v45:null};
}
