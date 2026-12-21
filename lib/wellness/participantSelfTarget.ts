// WELLNESS_PARTICIPANT_SELF_TARGET_V1 — server-only. Same calculator and canonical DB profile selection as Coach.
import {filterActivityRowsByFitnessSource,loadParticipantControlMap} from "@/lib/wellness/participantControls";
import {filterOperationalRowsForProgram} from "@/lib/wellness/programWindow";
import {resolveCanonicalClinicalHistory} from "@/lib/wellness/canonicalClinicalHistory";
import {buildCoachActivityTargetRecommendation,buildCoachNutritionTargetRecommendation} from "@/lib/wellness/coachTargetCalculator";
import {buildEffectiveTargetTimeline,effectiveTargetsForDate} from "@/lib/wellness/effectiveDatedTargets";
import type {WellnessTargetValues} from "@/lib/wellness/effectiveDatedTargets";
function clean(value: any) {
  return String(value ?? "").trim();
}

function asNumber(value: any) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}



function positiveNumber(...values: any[]) {
  for (const value of values) {
    const parsed = asNumber(value);
    if (parsed > 0) return parsed;
  }
  return 0;
}

function rowDate(row: any) {
  return clean(row?.checkup_date || row?.exam_date || row?.log_date || row?.created_at);
}

function rowPayload(row: any) {
  if (!row?.raw_payload) return {};
  if (typeof row.raw_payload === "object") return row.raw_payload;
  try {
    const parsed = JSON.parse(String(row.raw_payload));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function sortableClinicalNumber(value: any) {
  const parsed = Number(value);
  if (Number.isFinite(parsed)) {
    return String(Math.max(0, Math.trunc(parsed))).padStart(20, "0");
  }
  return String(value || "");
}

function clinicalRecencyKey(row: any, dateColumn = "checkup_date") {
  const raw = rowPayload(row);
  return [
    clean(row?.[dateColumn] || rowDate(row)),
    clean(row?.updated_at || raw?.saved_at || row?.created_at),
    sortableClinicalNumber(raw?.nakes_revision || row?.revision || 0),
    sortableClinicalNumber(row?.id || 0),
  ].join("|");
}

function sortClinicalRows(rows: any[], dateColumn: string) {
  return [...(rows || [])].sort((a: any, b: any) =>
    clinicalRecencyKey(b, dateColumn).localeCompare(
      clinicalRecencyKey(a, dateColumn),
    ),
  );
}

function firstText(...values: any[]) {
  for (const value of values) {
    const text = clean(value);
    if (text) return text;
  }
  return "";
}

function profileAge(row: any, participant: any) {
  const raw = rowPayload(row);
  return positiveNumber(
    row?.age_years,
    row?.age,
    row?.usia,
    raw?.age_years,
    raw?.age,
    raw?.usia,
    raw?.["Usia"],
    participant?.age_years,
    participant?.age,
    participant?.usia,
  );
}

function profileBirthDate(row: any, participant: any) {
  const raw = rowPayload(row);
  return firstText(
    row?.birth_date,
    row?.date_of_birth,
    row?.birthdate,
    row?.dob,
    row?.tanggal_lahir,
    raw?.birth_date,
    raw?.date_of_birth,
    raw?.birthdate,
    raw?.dob,
    raw?.tanggal_lahir,
    raw?.["Tanggal Lahir"],
    raw?.participant_snapshot?.birth_date,
    participant?.birth_date,
    participant?.date_of_birth,
    participant?.birthdate,
    participant?.dob,
    participant?.tanggal_lahir,
  );
}

function profileGender(row: any, participant: any) {
  const raw = rowPayload(row);
  return firstText(
    row?.gender,
    row?.sex,
    row?.jenis_kelamin,
    raw?.gender,
    raw?.sex,
    raw?.jenis_kelamin,
    raw?.["Jenis Kelamin"],
    participant?.gender,
    participant?.sex,
    participant?.jenis_kelamin,
  );
}

async function safeClinicalRows(
  supabase: any,
  table: string,
  participantId: number,
  dateColumn: string,
) {
  try {
    const result = await supabase
      .from(table)
      .select("*")
      .eq("participant_id", participantId)
      .order(dateColumn, { ascending: false })
      .limit(20);
    return result.error ? [] : sortClinicalRows(result.data || [], dateColumn);
  } catch {
    return [];
  }
}

function validClinicalWeight(value: any) {
  const parsed = positiveNumber(value);
  return parsed >= 25 && parsed <= 350 ? parsed : 0;
}

function validClinicalHeight(value: any) {
  const parsed = positiveNumber(value);
  return parsed >= 120 && parsed <= 230 ? parsed : 0;
}

function validClinicalBmi(value: any) {
  const parsed = positiveNumber(value);
  return parsed >= 10 && parsed <= 80 ? parsed : 0;
}

function latestClinicalProfile(participant: any, sources: Array<{ label: string; rows: any[] }>) {
  for (const source of sources) {
    const dateColumn =
      source.label === "Pemeriksaan NAKES"
        ? "checkup_date"
        : source.label === "Mini MCU"
          ? "exam_date"
          : "log_date";
    const orderedRows = sortClinicalRows(source.rows || [], dateColumn);
    const demographicRow = orderedRows.find((candidate: any) =>
      Boolean(
        profileAge(candidate, participant) ||
          profileBirthDate(candidate, participant) ||
          profileGender(candidate, participant),
      ),
    );

    const weightRow = orderedRows.find((candidate: any) =>
      Boolean(
        validClinicalWeight(
          candidate?.weight_kg || candidate?.weight || candidate?.body_weight,
        ),
      ),
    );
    const heightRow = orderedRows.find((candidate: any) =>
      Boolean(validClinicalHeight(candidate?.height_cm || candidate?.height)),
    );
    const participantHeight = validClinicalHeight(participant?.height_cm);
    const weight = validClinicalWeight(
      weightRow?.weight_kg || weightRow?.weight || weightRow?.body_weight,
    );
    const height =
      validClinicalHeight(weightRow?.height_cm || weightRow?.height) ||
      validClinicalHeight(heightRow?.height_cm || heightRow?.height) ||
      participantHeight;

    if (weight > 0 && height > 0) {
      const sourceRow = weightRow || heightRow || demographicRow;
      const storedBmi = validClinicalBmi(
        weightRow?.bmi || weightRow?.body_mass_index,
      );
      const calculatedBmi = Number(
        (weight / Math.pow(height / 100, 2)).toFixed(1),
      );
      return {
        gender:
          profileGender(sourceRow, participant) ||
          profileGender(demographicRow, participant),
        birth_date:
          profileBirthDate(sourceRow, participant) ||
          profileBirthDate(demographicRow, participant),
        age_years:
          profileAge(sourceRow, participant) ||
          profileAge(demographicRow, participant),
        height_cm: height,
        weight_kg: weight,
        bmi: storedBmi || calculatedBmi,
        measurement_source:
          heightRow && heightRow !== weightRow
            ? `${source.label} (tinggi valid dari history)`
            : source.label,
        measurement_date: rowDate(sourceRow),
      };
    }
  }

  return {
    gender: profileGender(null, participant),
    birth_date: profileBirthDate(null, participant),
    age_years: profileAge(null, participant),
    height_cm: validClinicalHeight(participant?.height_cm),
    weight_kg: validClinicalWeight(
      participant?.current_weight_kg ||
        participant?.initial_weight_kg ||
        participant?.baseline_weight_kg,
    ),
    bmi: validClinicalBmi(participant?.bmi || participant?.baseline_bmi),
    measurement_source: "Baseline peserta",
    measurement_date: participant?.updated_at || participant?.created_at,
  };
}


export function todayWib() {
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const m=new Map(parts.map(p=>[p.type,p.value]));
 return `${m.get("year")}-${m.get("month")}-${m.get("day")}`;
}
export function ownTimeline(ctx:any) {
 return buildEffectiveTargetTimeline({participant:ctx.participant,notes:ctx.notes});
}
export function currentSelfTargets(ctx:any) {
 return effectiveTargetsForDate(ownTimeline(ctx),todayWib());
}
export async function selfTargetContext(supabase:any,sessionHash:string,includeData:boolean) {
 const {data,error}=await supabase.rpc("wellness_self_target_context_v1",{p_session_hash:sessionHash,p_include_data:includeData});
 if(error || typeof data?.enabled!=="boolean" || typeof data?.authenticated!=="boolean")throw new Error("SELF_TARGET_CONTEXT_UNAVAILABLE");
 return data;
}
function finite(v:unknown,min:number,max:number) {const n=Number(v);return Number.isFinite(n)&&n>=min&&n<=max?n:0;}
export async function loadSelfTargetBmiProfile(supabase:any,participant:any) {
 const id=Number(participant.id);
 const [checkup,mini,weights]=await Promise.all([
   safeClinicalRows(supabase,"wellness_checkup_history",id,"checkup_date"),
   safeClinicalRows(supabase,"wellness_mini_mcu_logs",id,"exam_date"),
   safeClinicalRows(supabase,"wellness_weight_logs",id,"log_date")
 ]);
 const canonical=resolveCanonicalClinicalHistory({participant,databaseRows:checkup,sheetRows:[]});
 const profile=latestClinicalProfile(participant,[{label:"Pemeriksaan NAKES",rows:canonical},{label:"Mini MCU",rows:mini},{label:"Log berat badan",rows:weights}]);
 let age=Number(profile.age_years)||0;
 const birth=profile.birth_date?new Date(profile.birth_date):null;
 if(birth&&!Number.isNaN(birth.getTime())){const today=new Date(todayWib()+"T00:00:00Z");age=today.getUTCFullYear()-birth.getUTCFullYear()-(today.toISOString().slice(5,10)<birth.toISOString().slice(5,10)?1:0);}
 return {height_cm:profile.height_cm||0,weight_kg:profile.weight_kg||0,age_years:age,source:profile.measurement_source||"Data tercatat"};
}
export async function calculateSelfTarget(supabase:any,participant:any,profileInput:any) {
 const participantId=Number(participant.id);
 const today=todayWib();
 const start=new Date(today+"T00:00:00Z");start.setUTCDate(start.getUTCDate()-13);
 const [activity,checkup,mini,weights]=await Promise.all([
   supabase.from("wellness_activity_logs").select("*").eq("participant_id",participantId).gte("log_date",start.toISOString().slice(0,10)).lte("log_date",today).order("log_date",{ascending:true}).limit(3000),
   safeClinicalRows(supabase,"wellness_checkup_history",participantId,"checkup_date"),
   safeClinicalRows(supabase,"wellness_mini_mcu_logs",participantId,"exam_date"),
   safeClinicalRows(supabase,"wellness_weight_logs",participantId,"log_date")
 ]);
 if(activity.error)throw activity.error;
 const control=await loadParticipantControlMap(supabase,[participantId]);
 const rows=filterOperationalRowsForProgram(participant,filterActivityRowsByFitnessSource(activity.data||[],control),"","",["log_date","started_at","created_at"]);
 const calculation=buildCoachActivityTargetRecommendation(rows,{periodDays:14,endDate:today});
 const canonical=resolveCanonicalClinicalHistory({participant,databaseRows:checkup,sheetRows:[]});
 const profile=latestClinicalProfile(participant,[{label:"Pemeriksaan NAKES",rows:canonical},{label:"Mini MCU",rows:mini},{label:"Log berat badan",rows:weights}]);
 // Missing data only: participant inputs are session calculation parameters, not medical records.
 const birth=profile.birth_date?new Date(profile.birth_date):null;
 let knownAge=Number(profile.age_years)||0;
 if(birth&&!Number.isNaN(birth.getTime())) {
   const d=new Date(today+"T00:00:00Z");knownAge=d.getUTCFullYear()-birth.getUTCFullYear()-
     (d.toISOString().slice(5,10)<birth.toISOString().slice(5,10)?1:0);
 }
 const knownGender=String(profile.gender||"").toLowerCase().trim();
 const hasGender=["male","female","laki-laki","perempuan","pria","wanita","l","p","m","f"].includes(knownGender);
 const missing={age:!knownAge,gender:!hasGender,height:!profile.height_cm,weight:!profile.weight_kg};
 if(missing.age)profile.age_years=finite(profileInput?.age_years,18,119);
 else profile.age_years=knownAge;
 if(missing.gender && ["male","female"].includes(profileInput?.gender))profile.gender=profileInput.gender;
 if(missing.height)profile.height_cm=finite(profileInput?.height_cm,120,230);
 if(missing.weight)profile.weight_kg=finite(profileInput?.weight_kg,25,350);
 if(missing.height || missing.weight) {
   profile.bmi=profile.height_cm>0&&profile.weight_kg>0?Number((profile.weight_kg/(profile.height_cm/100)**2).toFixed(1)):0;
   if((missing.height&&profile.height_cm)||(missing.weight&&profile.weight_kg))profile.measurement_source="Data mandiri untuk perhitungan";
 }
 if(profile.height_cm>0 && profile.weight_kg>0)profile.bmi=Number((profile.weight_kg/(profile.height_cm/100)**2).toFixed(1));
 const goal=finite(profileInput?.goal_weight_kg,25,350);
 const result=buildCoachNutritionTargetRecommendation({...profile,goal_weight_kg:goal,goal_weight_mode:goal?"coach":"bmi"},calculation);
 // Self-service is a narrower safety boundary than supervised coach use.
 // Medical review / incomplete / minor profiles must not offer personal calorie/weight targets.
 const adult=result.clinical.age_years>=18&&result.clinical.age_years<120;
 const clinicalOk=adult && profileInput?.adult_health_confirmed===true && result.nutrition.ready_to_apply &&
   result.nutrition.goal!=="medical_review" && result.nutrition.goal_source!=="bmi_safety_fallback" &&
   result.nutrition.nutrition_target_calories>=result.nutrition.bmr_calories && result.nutrition.bmr_calories>0;
 calculation.clinical=result.clinical;
 calculation.nutrition=result.nutrition;
 Object.assign(calculation.recommendation,{
   nutrition_calorie_target:clinicalOk?result.nutrition.nutrition_target_calories:0,
   target_weight_kg:clinicalOk?result.nutrition.target_weight_kg:0,
   phase_target_weight_kg:clinicalOk?result.nutrition.phase_target_weight_kg:0,
   phase_duration_days:result.nutrition.phase_duration_days,
   phase_duration_months:result.nutrition.phase_duration_months,
   phase_mode:result.nutrition.phase_mode,
   phase_weekly_change_percent:clinicalOk?result.nutrition.phase_weekly_change_percent:0,
   phase_total_change_kg:clinicalOk?result.nutrition.phase_total_change_kg:0,
   phase_monthly_milestones_kg:clinicalOk?result.nutrition.phase_monthly_milestones_kg:[],
   phase_monthly_nutrition_targets:clinicalOk?result.nutrition.phase_monthly_nutrition_targets:[],
 });
 // Do not display actionable calorie or weight-plan output when a supervised review is needed.
 if(!clinicalOk) {
   if(calculation.nutrition)Object.assign(calculation.nutrition,{nutrition_target_calories:0,target_weight_kg:0,phase_target_weight_kg:0,phase_monthly_nutrition_targets:[],phase_monthly_milestones_kg:[],ready_to_apply:false});
 }
 const r=calculation.recommendation;
 // Activity targets cannot exceed the shared calculator or conservative self-service maxima.
 const canSetActivity=adult && profileInput?.adult_health_confirmed===true && result.nutrition.goal!=="medical_review";
 const activityLimits={workout:canSetActivity?Math.min(1000,r.active_calorie_target||150):0,steps:canSetActivity?Math.min(12000,r.step_target||6000):0,duration_minutes:canSetActivity?Math.min(60,r.exercise_minutes_target||20):0};
 Object.assign(r,{active_calorie_target:r.active_calorie_target?activityLimits.workout:0,step_target:r.step_target?activityLimits.steps:0,exercise_minutes_target:r.exercise_minutes_target?activityLimits.duration_minutes:0});
 r.ready_to_apply=Object.values(activityLimits).some(v=>v>0)||clinicalOk;
 if(canSetActivity && !r.step_target && !r.exercise_minutes_target && !r.active_calorie_target)calculation.quality.warnings.push("Riwayat aktivitas belum cukup untuk rekomendasi otomatis. Target aktivitas awal bisa diisi manual dalam batas konservatif; mulai sesuai kemampuan.");
 calculation.quality.warnings.push(...result.nutrition.warnings);
 if(!clinicalOk) calculation.quality.warnings.push("Target nutrisi dan BB perlu profil dewasa lengkap dan konfirmasi kesiapan kesehatan, atau review Nakes/Coach.");
 if(!adult)calculation.quality.warnings.push("Target mandiri tersedia untuk peserta dewasa.");
 return {calculation,missing,clinicalOk,activityLimits};
}
const keys=["nutrition","workout","steps","duration_minutes","weight_kg"] as const;
// Validate changes server-side using freshly calculated recommendations. Blank fields mean unchanged.
// No client-supplied target may bypass the approved bounds.
export function validateSelfTargetChanges(raw:any,current:WellnessTargetValues,calc:Awaited<ReturnType<typeof calculateSelfTarget>>,month:number) {
 if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).some(k=>!keys.includes(k as any)))throw new Error("Target tidak valid.");
 const values:Partial<WellnessTargetValues>={};
 const r=calc.calculation.recommendation;
 const nut=calc.calculation.nutrition;
 for(const key of keys){
   if(raw[key]==null||String(raw[key]).trim()==="")continue;
   const n=Number(raw[key]);
   if(!Number.isFinite(n)||n<=0 || (key!=="weight_kg"&&!Number.isInteger(n)) || (key==="weight_kg"&&Math.abs(n*10-Math.round(n*10))>1e-6))throw new Error("Isi target positif dengan format yang valid.");
   if(Math.abs(n-current[key])<0.00001)continue;
   if(key==="nutrition"){
     if(!calc.clinicalOk || !nut)throw new Error("Target nutrisi perlu review NAKES/Coach.");
     const recommended=month>=0 && month<4 ? Number(r.phase_monthly_nutrition_targets?.[month]||0) : Number(r.nutrition_calorie_target||0);
     // Participants may enter a value manually, but cannot go below this calculator's
     // recommendation or select an extreme value. Do not apply a later-month plan prematurely.
     const min=Math.max(Number(r.nutrition_calorie_target||0),recommended);
     const max=Math.min(6000,Math.max(min,Math.round(nut.maintenance_calories*1.1)));
     if(!recommended || !Number.isFinite(min) || !Number.isFinite(max) || n<min || n>max)throw new Error("Target nutrisi di luar batas rekomendasi mandiri. Minta review NAKES/Coach.");
   } else if(key==="weight_kg"){
     if(!calc.clinicalOk||!r.target_weight_kg||Math.abs(n-r.target_weight_kg)>0.051)throw new Error("Hitung ulang Goal BB yang aman terlebih dahulu, atau minta review NAKES.");
   } else {
     const limit=calc.activityLimits[key];
     if(!limit||n>limit)throw new Error("Target aktivitas di luar rekomendasi berdasarkan data Anda. Hitung ulang atau konsultasikan.");
   }
   values[key]=n;
 }
 return values;
}
