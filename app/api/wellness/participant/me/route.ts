// WELLNESS_CANONICAL_CLINICAL_PARITY_V126M42_7
// WELLNESS_COMPANY_ISOLATION_V126C_FINAL
// WELLNESS_DASHBOARD_NAKES_ACTIVITY_LOG_V377_PORTAL_ME
// WELLNESS_PARTICIPANT_SINGLE_FITNESS_SOURCE_V79F
// WELLNESS_PROFILE_AND_SYNC_CUTOFF_V126F

import { NextRequest, NextResponse } from "next/server";
import { fail, ok } from "@/lib/server/response";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import { clearPortalCookie, getParticipantFromPortalSession } from "@/lib/wellness/portalAuth";
import { filterActivityRowsByFitnessSource, loadParticipantControlMap } from "@/lib/wellness/participantControls";
import { postSupportWebhook } from "@/lib/wellness/supportServer";
import { fetchWellnessGoogleSheetRows } from "@/lib/wellness/googleSheetResponses";
import { resolveCanonicalClinicalHistory } from "@/lib/wellness/canonicalClinicalHistory";
import {
  filterClinicalRowsForProgram,
  filterOperationalRowsForProgram,
  isOperationalRowInProgramWindow,
  programWindowDayCount,
} from "@/lib/wellness/programWindow";
import { loadParticipantCanonicalStreak } from "@/lib/wellness/participantStreakServer";
import {
  wellnessStreakSteps,
  wellnessStreakWorkoutCalories,
} from "@/lib/wellness/streak";
import {
  effectiveTargetsForDate,
  loadEffectiveTargetTimeline,
} from "@/lib/wellness/effectiveDatedTargets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function clean(value: any) {
  return String(value ?? "").trim();
}

function pickNumber(...values: any[]): number | null {
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    const numeric = Number(String(value).replace(",", "."));
    if (Number.isFinite(numeric)) return numeric;
  }
  return null;
}

function getActivityDate(row: any) {
  return String(row?.log_date || row?.started_at || row?.raw_payload?.start_date_local || row?.raw_payload?.start_date || row?.created_at || "").slice(0, 10);
}

function getActivityName(row: any) {
  return clean(row?.activity_name || row?.activity_type || row?.raw_payload?.sport_type || row?.raw_payload?.type || row?.raw_payload?.name || "Aktivitas");
}

function getActivityDuration(row: any) {
  const raw = row?.raw_payload || {};
  return pickNumber(row?.duration_minutes, row?.elapsed_minutes, raw?.duration_minutes, raw?.moving_time ? Number(raw.moving_time) / 60 : null, raw?.elapsed_time ? Number(raw.elapsed_time) / 60 : null);
}

function defaultMet(activityName: any) {
  const name = String(activityName || "").toLowerCase();
  if (/run|lari|jog/.test(name)) return 7;
  if (/walk|jalan|brisk/.test(name)) return 3.8;
  if (/bike|cycling|sepeda/.test(name)) return 6;
  if (/swim|renang/.test(name)) return 7;
  if (/badminton/.test(name)) return 5.5;
  if (/strength|gym|workout|angkat|weight/.test(name)) return 4.5;
  if (/yoga|stretch/.test(name)) return 2.5;
  return 4;
}

function estimateCalories(row: any, participant: any) {
  const raw = row?.raw_payload || {};
  const direct = pickNumber(row?.calories, row?.activity_calories, row?.calories_burned, raw?.calories, raw?.activity_calories, raw?.calories_burned, raw?.kilocalories, raw?.active_kilocalories);
  if (direct !== null) return direct;
  const duration = getActivityDuration(row);
  const weight = pickNumber(participant?.current_weight_kg, participant?.initial_weight_kg, participant?.weight_kg, participant?.baseline_weight_kg, 70);
  if (duration === null || weight === null) return null;
  const met = pickNumber(row?.met, raw?.met) || defaultMet(getActivityName(row));
  return Math.round((met * 3.5 * weight / 200 * duration) * 10) / 10;
}

function getActivityDistance(row: any) {
  const raw = row?.raw_payload || {};
  return pickNumber(row?.distance_km, raw?.distance_km, raw?.distance ? Number(raw.distance) / 1000 : null);
}

function buildActivitySummary(rows: any[] = [], participant: any = {}) {
  const map = new Map<string, any>();
  for (const row of rows || []) {
    const date = getActivityDate(row);
    if (!date) continue;
    const name = getActivityName(row);
    const key = `${date}|${name.toLowerCase()}`;
    const current = map.get(key) || {
      date,
      tanggal: date,
      activity_name: name,
      nama_activities: name,
      count: 0,
      jumlah: 0,
      duration_minutes: 0,
      calories: 0,
      distance_km: 0,
      steps: 0,
      sources: new Set<string>(),
    };
    current.count += 1;
    current.jumlah = current.count;
    current.duration_minutes += getActivityDuration(row) || 0;
    current.calories += wellnessStreakWorkoutCalories(row) || 0;
    current.distance_km += getActivityDistance(row) || 0;
    current.steps += wellnessStreakSteps(row) || 0;
    current.sources.add(String(row?.source || row?.raw_payload?.source || "manual"));
    map.set(key, current);
  }
  return [...map.values()]
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.activity_name).localeCompare(String(b.activity_name)))
    .map((item) => ({
      tanggal: item.date,
      date: item.date,
      nama_activities: item.activity_name,
      activity_name: item.activity_name,
      jumlah: item.count,
      count: item.count,
      duration_minutes: Math.round(item.duration_minutes * 10) / 10,
      calories: Math.round(item.calories * 10) / 10,
      distance_km: Math.round(item.distance_km * 100) / 100,
      steps: Math.round(item.steps),
      source: [...item.sources].join(", "),
    }));
}

function mergeUniqueRows(...lists: any[][]) {
  const map = new Map<string, any>();
  for (const list of lists || []) {
    for (const row of list || []) {
      const key = row?.id ? `id:${row.id}` : JSON.stringify([row?.employee_code, row?.checkup_date, row?.history_type, row?.visit_label]);
      map.set(key, row);
    }
  }
  return [...map.values()];
}

export async function GET(req: NextRequest) {
  try {
    const supabase = getSupabaseAdmin();
    const participant = await getParticipantFromPortalSession(supabase, req);

    // WELLNESS_PARTICIPANT_ME_FAST_BOOTSTRAP_V126M119_56B
    // First paint may skip ONLY the expensive canonical streak payload.
    // Full /participant/me requests keep their existing behavior.
    const fastBootstrapV126M119_56B =
      req.nextUrl.searchParams.get("bootstrap") === "1";
    if (!participant) return fail("OTP/session peserta belum aktif.", 401);

    const { data: integrations } = await supabase
      .from("wellness_integrations")
      .select("provider,provider_user_id,scope,connected_at,last_sync_at,is_active")
      .eq("participant_id", participant.id);

    const { data: activities } = await supabase
      .from("wellness_activity_logs")
      .select("*")
      .eq("participant_id", participant.id)
      .order("log_date", { ascending: false })
      .order("updated_at", { ascending: false, nullsFirst: false })
      .limit(100);

    const [{ data: historyById }, sheetClinicalResult] = await Promise.all([
      supabase
        .from("wellness_checkup_history")
        .select("*")
        .eq("participant_id", participant.id)
        .order("checkup_date", { ascending: false })
        .limit(100),
      fetchWellnessGoogleSheetRows({
        participantId: Number(participant.id),
        code: clean(participant.code || participant.employee_code || participant.no_karyawan),
        limit: 1000,
      }).catch(() => ({ ok: false, rows: [] as any[] })),
    ]);

    // WELLNESS_CANONICAL_CLINICAL_PARITY_V126M42_7
    // Portal peserta dan Coach menggunakan resolver klinis yang sama.
    const clinical_history = filterClinicalRowsForProgram(
      participant,
      resolveCanonicalClinicalHistory({
        participant,
        databaseRows: mergeUniqueRows(historyById || []),
        sheetRows: sheetClinicalResult.rows || [],
      }),
      "",
      "",
    ).sort((a, b) =>
      String(b.checkup_date || b.created_at || "").localeCompare(
        String(a.checkup_date || a.created_at || ""),
      ),
    );

    const controlMap = await loadParticipantControlMap(supabase, [participant.id]);
    const fitnessSettings = controlMap.get(Number(participant.id)) ||
      participant.wellness_control || {
        participant_id: Number(participant.id),
        session_enabled: true,
        fitness_enabled: false,
        fitness_source: "none",
        connected_providers: [],
        active_providers: [],
        has_multiple_active_providers: false,
        source_connected: false,
      };
    const selectedActivities =
      filterOperationalRowsForProgram(
        participant,
        filterActivityRowsByFitnessSource(
          activities || [],
          controlMap,
        ),
        "",
        "",
        [
          "log_date",
          "started_at",
          "created_at",
        ],
      );
    const activity_summary = buildActivitySummary(selectedActivities, participant);


    // WELLNESS_PROFILE_COMPANY_LAST_LOGIN_V126F
    // Informasi profil tambahan tanpa mengubah autentikasi peserta.
    const companyId = Number(
      participant?.wellness_company_id ||
        participant?.company_id ||
        0,
    );

    let participantCompanyName =
      clean(
        participant?.company_name ||
          participant?.company ||
          participant?.nama_perusahaan,
      );

    if (
      !participantCompanyName &&
      companyId > 0
    ) {
      const companyResult =
        await supabase
          .from("wellness_companies")
          .select("id,name")
          .eq("id", companyId)
          .maybeSingle();

      if (!companyResult.error) {
        participantCompanyName =
          clean(companyResult.data?.name);
      }
    }

    const latestSessionResult =
      await supabase
        .from(
          "wellness_participant_sessions",
        )
        .select(
          "created_at,expires_at",
        )
        .eq(
          "participant_id",
          participant.id,
        )
        .order(
          "created_at",
          { ascending: false },
        )
        .limit(1)
        .maybeSingle();

    const lastLoginAt =
      latestSessionResult.error
        ? null
        : latestSessionResult
            .data?.created_at || null;

    // PROFILE PHOTO ONLY PATCH
    // Tidak mengubah data participant lain.
    const profileResult = await postSupportWebhook(
      "wellnessProfileList",
      {
        actorType: "participant",
        actorIds: [
          String(participant.id),
        ],
      },
    ).catch(() => ({
      profiles: [],
    }));


    const profilePhoto =
      profileResult?.profiles?.[0] || {};

    // WELLNESS_PARTICIPANT_STREAK_INITIAL_DELIVERY_V126M26_1
    // Streak is included in the same authenticated response that opens the portal.
    // The dedicated endpoint remains available for later refreshes.
    const canonicalStreakPayload = fastBootstrapV126M119_56B
      ? null
      : await loadParticipantCanonicalStreak({
      supabase,
      participant: {
        ...participant,
        wellness_control: fitnessSettings,
      },
    });

    // WELLNESS_DIDIK_28_PARTICIPANT_TARGET_MIRROR_V1
    // Participant-side only. Do not change Coach/target engine/rules.
    // Didik's first Portal bootstrap must already carry the same current
    // effective step target used by Coach, instead of waiting on a second
    // browser request that can leave the UI on the 8,000 fallback.
    const managedCompanyV3=Number(participant.wellness_company_id)>0&&Number(participant.wellness_company_id)!==2;
    let managedEffectiveTargetsV3: any=null;
    if(managedCompanyV3){
      try{
        const timeline=await loadEffectiveTargetTimeline({supabase,participant});
        const target=effectiveTargetsForDate(timeline,new Date());
        managedEffectiveTargetsV3={nutrition_max_calories:Number(target.nutrition),workout_min_calories:Number(target.workout),
          daily_step_target:Number(target.steps),duration_minutes:Number(target.duration_minutes),target_weight_kg:Number(target.weight_kg)};
      }catch{/* display unavailable instead of 8,000 on managed self-targets */}
    }
    let didikEffectiveStepTargetV1 = 0;
    if (Number(participant.id || 0) === 28) {
      try {
        const didikTargetTimelineV1 = await loadEffectiveTargetTimeline({
          supabase,
          participant,
        });
        const didikCurrentTargetsV1 = effectiveTargetsForDate(
          didikTargetTimelineV1,
          new Date(),
        );
        didikEffectiveStepTargetV1 = Number(didikCurrentTargetsV1?.steps || 0);
      } catch {
        // Fail closed to the existing Portal behavior. Never make /me fail
        // because this narrow mirror read is unavailable.
        didikEffectiveStepTargetV1 = 0;
      }
    }

    return ok({
      participant: {
        ...participant,
        company_name:
          participantCompanyName || "-",
        last_login_at:
          lastLoginAt,
        photo_url:
          profilePhoto.photo_url || "",
        photo_preview_url:
          profilePhoto.photo_preview_url || "",
        wellness_control:
          fitnessSettings,
        ...(managedEffectiveTargetsV3?{daily_step_target:managedEffectiveTargetsV3.daily_step_target}:{}),
        ...(managedCompanyV3?{wellness_effective_targets_verified:!!managedEffectiveTargetsV3}:{}),
        ...(Number(participant.id || 0) === 28 &&
        didikEffectiveStepTargetV1 > 0
          ? { daily_step_target: didikEffectiveStepTargetV1 }
          : {}),
      },
      fitness_settings: fitnessSettings,
      integrations: integrations || [],
      activities: selectedActivities,
      activity_summary,
      clinical_history,
      streak_participant_id:
        canonicalStreakPayload?.participant_id || participant.id,
      streak: canonicalStreakPayload?.streak || null,
      streak_targets:
        managedCompanyV3 ? managedEffectiveTargetsV3 :
        Number(participant.id || 0) === 28 && didikEffectiveStepTargetV1 > 0
          ? {
              ...(canonicalStreakPayload?.targets || {}),
              daily_step_target: didikEffectiveStepTargetV1,
            }
          : canonicalStreakPayload?.targets || null,
      streak_sources: canonicalStreakPayload?.sources || null,
      streak_status: canonicalStreakPayload?.status || null,
      streak_deferred: fastBootstrapV126M119_56B,
    });
  } catch (error: any) {
    return fail(error?.message || "Gagal memuat portal peserta.", 500);
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  clearPortalCookie(res);
  return res;
}
