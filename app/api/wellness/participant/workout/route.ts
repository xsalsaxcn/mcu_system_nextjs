// WELLNESS_PARTICIPANT_ALL_FORMS_EXISTING_GS_V398_WORKOUT
// WELLNESS_WORKOUT_IDEMPOTENCY_V126L
// WELLNESS_WORKOUT_DELETE_V126M
// WELLNESS_LOCAL_DATE_JAKARTA_V126M13_2
// Manual workout route using the existing Apps Script v370:
// - optional workout evidence -> Google Drive by action=uploadEvidence
// - workout submission row -> Google Sheet Form Responses
// - mirror -> wellness_activity_logs so dashboard/history stay working

import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import { getParticipantFromPortalSession } from "@/lib/wellness/portalAuth";
import {
  buildBaseFormRow,
  getCompanyName,
  getDriveUrl,
  getPreviewUrl,
  getWellnessSheetName,
  postToWellnessWebhook,
  safeLogDate,
  uploadEvidenceToDrive,
} from "@/lib/wellness/googleSheetWebhook";
import { reconcileWorkoutDailyPoint } from "@/lib/wellness/pointWriter";
import { fetchWellnessGoogleSheetRows } from "@/lib/wellness/googleSheetResponses";

export const runtime = "nodejs";

const MARKER = "WELLNESS_PARTICIPANT_ALL_FORMS_EXISTING_GS_V398_WORKOUT";

const WORKOUT_STABLE_DELIVERY_MARKER_V126M66_1 =
  "WELLNESS_WORKOUT_SHEET_ONLY_STABLE_V126M66_1";

function workoutSleepV126M66_1(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function workoutSheetSubmissionIdV126M66_1(row: any) {
  return clean(
    row?.["Submission ID"] ||
      row?.submission_id ||
      row?.submissionId ||
      row?.["Submission Id"],
  );
}

async function findWorkoutSheetSubmissionV126M66_1(params: {
  participant: any;
  submissionId: string;
}) {
  try {
    const result = await fetchWellnessGoogleSheetRows({
      participantId: Number(params.participant?.id),
      code:
        clean(
          params.participant?.code ||
            params.participant?.employee_code ||
            params.participant?.no_karyawan,
        ) || undefined,
      logType: "workout",
      limit: 1000,
    });

    if (result?.ok === false) return null;

    return (
      (result?.rows || []).find(
        (row: any) =>
          workoutSheetSubmissionIdV126M66_1(row) ===
          params.submissionId,
      ) || null
    );
  } catch {
    return null;
  }
}

async function postWorkoutSheetStableV126M66_1(params: {
  participant: any;
  payload: any;
  submissionId: string;
}) {
  const maxAttempts = 2;
  let lastError: any = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const result = await Promise.race([
        postToWellnessWebhook(params.payload),
        new Promise((_, reject) =>
          setTimeout(
            () => reject(new Error("WORKOUT_SHEET_TIMEOUT")),
            10000,
          ),
        ),
      ]);

      return result;
    } catch (error: any) {
      lastError = error;
    }

    // Response can be lost after Apps Script writes the row.
    // Verify the SAME Submission ID before retrying.
    await workoutSleepV126M66_1(800);

    const recoveredRow =
      await findWorkoutSheetSubmissionV126M66_1({
        participant: params.participant,
        submissionId: params.submissionId,
      });

    if (recoveredRow) {
      return {
        ok: true,
        recovered: true,
        submissionId: params.submissionId,
        rowNumber:
          Number(
            recoveredRow?._rowNumber ||
              recoveredRow?.rowNumber ||
              0,
          ) || null,
        marker:
          WORKOUT_STABLE_DELIVERY_MARKER_V126M66_1,
      };
    }

    if (attempt < maxAttempts) {
      await workoutSleepV126M66_1(700);
    }
  }

  throw lastError || new Error("Workout Google Sheet gagal tanpa respons.");
}

async function uploadWorkoutEvidenceSafeV126M66_1(params: {
  evidence: any;
  participant: any;
  companyName: string;
  logDate: string;
}) {
  if (!params.evidence) {
    return {
      result: null,
      warning: "",
    };
  }

  try {
    const result = await Promise.race([
      uploadEvidenceToDrive({
        file: params.evidence,
        participant: params.participant,
        companyName: params.companyName,
        category: "Workout",
        activeTab: "activity",
        fieldKey: "activity_evidence",
        logDate: params.logDate,
        marker: MARKER,
      }),
      new Promise((_, reject) =>
        setTimeout(
          () => reject(new Error("WORKOUT_EVIDENCE_UPLOAD_TIMEOUT")),
          10000,
        ),
      ),
    ]);

    return {
      result,
      warning: "",
    };
  } catch (error: any) {
    console.warn(
      "WELLNESS_WORKOUT_EVIDENCE_FAIL_OPEN_V126M66_1",
      error?.message || error,
    );

    return {
      result: null,
      warning:
        "Bukti aktivitas belum berhasil diunggah, tetapi data workout tetap diproses.",
    };
  }
}


// WELLNESS_WORKOUT_CANONICAL_SHEET_HISTORY_V126M9
// Google Sheet is the durable source for participant manual workout submissions.
// Supabase remains a mirror. GET merges both so device refresh cannot hide a
// workout row that exists in Google Sheet but is absent from the mirror.
function sheetWorkoutNumberV126M9(value: any) {
  const text = clean(value).replace(/\s/g, "");
  if (!text) return null;

  let normalized = text.replace(/[^0-9,.-]/g, "");
  const hasDot = normalized.includes(".");
  const hasComma = normalized.includes(",");

  if (hasDot && hasComma) {
    // The last separator is treated as the decimal separator.
    if (normalized.lastIndexOf(",") > normalized.lastIndexOf(".")) {
      normalized = normalized.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = normalized.replace(/,/g, "");
    }
  } else if (hasComma) {
    const thousandStyle = /^-?\d{1,3}(,\d{3})+$/.test(normalized);
    normalized = thousandStyle ? normalized.replace(/,/g, "") : normalized.replace(",", ".");
  } else if (hasDot) {
    const thousandStyle = /^-?\d{1,3}(\.\d{3})+$/.test(normalized);
    normalized = thousandStyle ? normalized.replace(/\./g, "") : normalized;
  }

  const numberValue = Number(normalized);
  return Number.isFinite(numberValue) ? numberValue : null;
}

function sheetWorkoutDateV126M9(value: any) {
  const text = clean(value);
  if (!text) return "";
  return safeLogDate(text);
}

function sheetWorkoutStepsV126M9(row: any) {
  const achievement = clean(
    row?.[
      "Jelaskan pencapaian Workout/Aktifitas yang anda lakukan (Berapa Set/Berapa banyak langkah kaki)"
    ],
  );

  const match = achievement.match(
    /([\d.,]+)\s*(?:langkah|steps?)/i,
  );

  return match
    ? sheetWorkoutNumberV126M9(match[1])
    : null;
}

function sheetWorkoutDistanceV126M9(row: any) {
  const achievement = clean(
    row?.[
      "Jelaskan pencapaian Workout/Aktifitas yang anda lakukan (Berapa Set/Berapa banyak langkah kaki)"
    ],
  );

  const match = achievement.match(
    /([\d.,]+)\s*km\b/i,
  );

  return match
    ? sheetWorkoutNumberV126M9(match[1])
    : null;
}


// WELLNESS_SMARTWATCH_WORKOUT_EDITOR_V126M50B_1
// Extended smartwatch-style metadata is persisted inside the existing
// achievement column so no Google Sheet schema/migration is required.
function workoutAchievementTextV126M50B1(params: {
  notes?: any;
  steps?: number | null;
  distanceKm?: number | null;
  startTime?: string | null;
  durationMinutes?: number | null;
  durationSeconds?: number | null;
  totalCalories?: number | null;
  averageHr?: number | null;
  maxHr?: number | null;
  deviceSource?: string | null;
  calculationMode?: "manual_master" | "smartwatch";
}) {
  const minutes = Math.max(0, Math.floor(Number(params.durationMinutes || 0)));
  const seconds = Math.max(0, Math.min(59, Math.floor(Number(params.durationSeconds || 0))));
  const durationExact = minutes > 0 || seconds > 0
    ? `${minutes}:${String(seconds).padStart(2, "0")}`
    : "";

  return [
    clean(params.notes),
    params.steps != null && Number(params.steps) >= 0
      ? `${Number(params.steps)} langkah`
      : "",
    params.distanceKm != null && Number(params.distanceKm) >= 0
      ? `${Number(params.distanceKm)} km`
      : "",
    clean(params.startTime) ? `Waktu mulai: ${clean(params.startTime)}` : "",
    durationExact ? `Durasi: ${durationExact}` : "",
    params.totalCalories != null && Number(params.totalCalories) >= 0
      ? `Kalori total: ${Number(params.totalCalories)} kkal`
      : "",
    params.averageHr != null && Number(params.averageHr) > 0
      ? `HR rata-rata: ${Number(params.averageHr)} BPM`
      : "",
    params.maxHr != null && Number(params.maxHr) > 0
      ? `HR maksimal: ${Number(params.maxHr)} BPM`
      : "",
    params.calculationMode
      ? `Mode hitung: ${params.calculationMode === "smartwatch" ? "Smartwatch" : "Manual Master"}`
      : "",
    clean(params.deviceSource) ? `Sumber: ${clean(params.deviceSource)}` : "",
  ]
    .filter(Boolean)
    .join(" | ");
}

function workoutAchievementV126M50B1(row: any) {
  return clean(
    row?.[
      "Jelaskan pencapaian Workout/Aktifitas yang anda lakukan (Berapa Set/Berapa banyak langkah kaki)"
    ],
  );
}

function workoutSmartwatchNumberV126M50B1(row: any, pattern: RegExp) {
  const match = workoutAchievementV126M50B1(row).match(pattern);
  return match?.[1] ? sheetWorkoutNumberV126M9(match[1]) : null;
}

function workoutSmartwatchTextV126M50B1(row: any, pattern: RegExp) {
  const match = workoutAchievementV126M50B1(row).match(pattern);
  return clean(match?.[1]);
}

function workoutSmartwatchMetaV126M50B1(row: any) {
  const durationText = workoutSmartwatchTextV126M50B1(
    row,
    /(?:^|[|·])\s*Durasi\s*:\s*(\d{1,4}:\d{2})/i,
  );
  const durationMatch = durationText.match(/^(\d+):(\d{2})$/);
  const durationSeconds = durationMatch ? Number(durationMatch[2]) : 0;

  return {
    start_time: workoutSmartwatchTextV126M50B1(
      row,
      /(?:^|[|·])\s*Waktu mulai\s*:\s*([^|·]+)/i,
    ),
    duration_seconds: Number.isFinite(durationSeconds) ? durationSeconds : 0,
    smartwatch_total_calories: workoutSmartwatchNumberV126M50B1(
      row,
      /(?:^|[|·])\s*Kalori total\s*:\s*([\d.,]+)/i,
    ),
    average_heart_rate: workoutSmartwatchNumberV126M50B1(
      row,
      /(?:^|[|·])\s*HR rata-rata\s*:\s*([\d.,]+)/i,
    ),
    max_heart_rate: workoutSmartwatchNumberV126M50B1(
      row,
      /(?:^|[|·])\s*HR maksimal\s*:\s*([\d.,]+)/i,
    ),
    calculation_mode: (() => {
      const mode = workoutSmartwatchTextV126M50B1(
        row,
        /(?:^|[|·])\s*Mode hitung\s*:\s*([^|·]+)/i,
      ).toLowerCase();
      return mode.includes("smartwatch")
        ? "smartwatch"
        : mode.includes("manual")
          ? "manual_master"
          : "";
    })(),
    device_source: workoutSmartwatchTextV126M50B1(
      row,
      /(?:^|[|·])\s*Sumber\s*:\s*([^|·]+)/i,
    ),
  };
}

function workoutCleanNotesV126M50B1(row: any) {
  const achievement = workoutAchievementV126M50B1(row);
  if (!achievement) return "";

  return achievement
    .split(/\s*[|·]\s*/)
    .filter((part) => {
      const text = clean(part);
      if (!text) return false;
      return !(
        /^[\d.,]+\s*(?:langkah|steps?)$/i.test(text) ||
        /^[\d.,]+\s*km$/i.test(text) ||
        /^(?:Waktu mulai|Durasi|Kalori total|HR rata-rata|HR maksimal|Mode hitung|Sumber)\s*:/i.test(text)
      );
    })
    .join(" | ");
}

function isWorkoutSheetRowV126M9(row: any) {
  const logType = clean(
    row?.["Log Type"] ||
      row?.log_type,
  ).toLowerCase();

  if (logType === "workout" || logType === "activity") {
    return true;
  }

  if (
    logType === "nutrition" ||
    logType === "healthtalk"
  ) {
    return false;
  }

  return Boolean(
    clean(row?.["Jenis Workout/Aktifitas"]) ||
      clean(row?.["Kalori Aktivitas"]) ||
      clean(
        row?.[
          "Melakukan Workout/Aktifitas Ringan?"
        ],
      ),
  );
}

function workoutSheetMatchesParticipantV126M9(
  row: any,
  participant: any,
) {
  const rowParticipantId = Number(
    row?.["Participant ID"] ||
      row?.participant_id ||
      0,
  );
  const participantId = Number(
    participant?.id ||
      0,
  );

  const rowCode = clean(
    row?.KODE ||
      row?.code ||
      row?.participant_code,
  );
  const participantCode = clean(
    participant?.code ||
      participant?.employee_code ||
      participant?.no_karyawan,
  );

  return (
    (rowParticipantId > 0 &&
      participantId > 0 &&
      rowParticipantId === participantId) ||
    (Boolean(rowCode) &&
      Boolean(participantCode) &&
      rowCode === participantCode)
  );
}

function sheetRowToWorkoutV126M9(
  row: any,
  participant: any,
) {
  const submissionId = clean(
    row?.["Submission ID"] ||
      row?.submission_id,
  );
  const sheetRowNumber = Number(
    row?._rowNumber ||
      row?.row_number ||
      0,
  );
  const submissionDate = clean(
    row?.["Submission Date"] ||
      row?.created_at,
  );
  const logDate = sheetWorkoutDateV126M9(
    row?.["Log Date"] ||
      row?.log_date ||
      submissionDate,
  );
  const activityName =
    clean(row?.["Jenis Workout/Aktifitas"]) ||
    "Workout";
  const achievement = clean(
    row?.[
      "Jelaskan pencapaian Workout/Aktifitas yang anda lakukan (Berapa Set/Berapa banyak langkah kaki)"
    ],
  );
  const calories = sheetWorkoutNumberV126M9(
    row?.["Kalori Aktivitas"],
  );
  const durationMinutes = sheetWorkoutNumberV126M9(
    row?.["Berapa Menit anda melakukan nya ?"],
  );
  const steps = sheetWorkoutStepsV126M9(row);
  const distanceKm = sheetWorkoutDistanceV126M9(row);
  const smartwatchMeta = workoutSmartwatchMetaV126M50B1(row);

  return {
    id:
      submissionId
        ? `sheet-workout-${submissionId}`
        : `sheet-workout-${sheetRowNumber || `${participant?.id}-${submissionDate}`}`,
    _canonical_source:
      "google_sheet",
    _google_sheet_row_number:
      sheetRowNumber || null,
    participant_id:
      Number(participant?.id),
    source:
      "manual",
    provider:
      "manual",
    input_source:
      "manual",
    external_activity_id:
      submissionId
        ? `manual_sheet_${submissionId}`
        : `manual_sheet_row_${sheetRowNumber}`,
    provider_activity_id:
      submissionId
        ? `manual_sheet_${submissionId}`
        : `manual_sheet_row_${sheetRowNumber}`,
    activity_type:
      activityName,
    activity_name:
      activityName,
    log_date:
      logDate,
    started_at:
      submissionDate || `${logDate}T00:00:00.000Z`,
    created_at:
      submissionDate || logDate,
    updated_at:
      submissionDate || logDate,
    duration_minutes:
      durationMinutes,
    duration_seconds:
      smartwatchMeta.duration_seconds || 0,
    calories,
    active_calories:
      calories,
    smartwatch_total_calories:
      smartwatchMeta.smartwatch_total_calories,
    distance_km:
      distanceKm,
    steps,
    start_time:
      smartwatchMeta.start_time || "",
    calculation_mode:
      smartwatchMeta.calculation_mode || "",
    average_heart_rate:
      smartwatchMeta.average_heart_rate,
    max_heart_rate:
      smartwatchMeta.max_heart_rate,
    device_source:
      smartwatchMeta.device_source || "Manual",
    notes:
      workoutCleanNotesV126M50B1(row) || null,
    raw_payload: {
      ...row,
      submission_id:
        submissionId || null,
      google_sheet: {
        rowNumber:
          sheetRowNumber || null,
        row_number:
          sheetRowNumber || null,
      },
      notes:
        achievement || null,
      marker:
        "WELLNESS_WORKOUT_CANONICAL_SHEET_HISTORY_V126M9",
    },
  };
}

function workoutCanonicalKeyV126M9(
  item: any,
  index: number,
) {
  const raw =
    item?.raw_payload &&
    typeof item.raw_payload === "object"
      ? item.raw_payload
      : {};

  const submissionId = clean(
    item?.submission_id ||
      item?.submissionId ||
      raw?.submission_id ||
      raw?.submissionId ||
      raw?.["Submission ID"],
  );
  if (submissionId) {
    return `submission:${submissionId}`;
  }

  const sheetRowNumber = Number(
    item?._google_sheet_row_number ||
      raw?.google_sheet?.rowNumber ||
      raw?.google_sheet?.row_number ||
      raw?._rowNumber ||
      0,
  );
  if (sheetRowNumber > 0) {
    return `sheet-row:${sheetRowNumber}`;
  }

  const databaseId = Number(
    item?._supabase_id ||
      (item?._canonical_source !== "google_sheet"
        ? item?.id
        : 0) ||
      0,
  );
  if (databaseId > 0) {
    return `db:${databaseId}`;
  }

  return [
    "fallback",
    clean(item?.source),
    clean(item?.log_date),
    clean(item?.activity_name || item?.activity_type),
    clean(item?.started_at || item?.created_at),
    String(index),
  ].join(":");
}

function workoutComparableV126M50B6(item: any) {
  const raw =
    item?.raw_payload && typeof item.raw_payload === "object"
      ? item.raw_payload
      : {};

  const numeric = (value: any) => {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
  };

  return JSON.stringify({
    log_date: clean(item?.log_date),
    activity: clean(item?.activity_name || item?.activity_type).toLowerCase(),
    duration_minutes: numeric(item?.duration_minutes),
    duration_seconds: numeric(item?.duration_seconds ?? raw?.duration_seconds),
    calories: numeric(item?.calories ?? item?.active_calories),
    distance_km: numeric(item?.distance_km),
    steps: numeric(item?.steps),
    start_time: clean(item?.start_time ?? raw?.start_time).slice(0, 5),
    total_calories: numeric(
      item?.smartwatch_total_calories ?? raw?.smartwatch_total_calories,
    ),
    average_heart_rate: numeric(
      item?.average_heart_rate ?? raw?.average_heart_rate,
    ),
    max_heart_rate: numeric(item?.max_heart_rate ?? raw?.max_heart_rate),
    calculation_mode: clean(
      item?.calculation_mode ?? raw?.calculation_mode,
    ).toLowerCase(),
    device_source: clean(item?.device_source ?? raw?.device_source).toLowerCase(),
  });
}

function isFreshEditedMirrorV126M50B6(item: any) {
  if (clean(item?._canonical_source) === "google_sheet") return false;
  const raw =
    item?.raw_payload && typeof item.raw_payload === "object"
      ? item.raw_payload
      : {};
  return Boolean(
    clean(raw?.edited_at) &&
      (
        clean(raw?.marker) ===
          "WELLNESS_WORKOUT_EDIT_PERSISTENCE_V126M50B_6" ||
        clean(raw?.marker) ===
          "WELLNESS_SMARTWATCH_WORKOUT_EDIT_PERSISTENCE_V126M50B_1"
      ),
  );
}

function mergeWorkoutHistoryV126M9(
  supabaseRows: any[] = [],
  sheetRows: any[] = [],
) {
  const byKey = new Map<string, any>();
  const insertionOrder: string[] = [];

  function remember(item: any, index: number, origin: "sheet" | "mirror") {
    const key = workoutCanonicalKeyV126M9(item, index);
    const existing = byKey.get(key);

    if (!existing) {
      byKey.set(key, item);
      insertionOrder.push(key);
      return;
    }

    if (origin !== "mirror") return;

    // WELLNESS_WORKOUT_EDIT_PERSISTENCE_V126M50B_6
    // Normally the durable Sheet row wins. Immediately after a successful
    // edit, however, listRows can briefly return the pre-edit row. If the
    // matching Supabase mirror carries a newer edit marker and the values
    // differ, keep that edited mirror until Sheet read-back catches up.
    if (
      clean(existing?._canonical_source) === "google_sheet" &&
      isFreshEditedMirrorV126M50B6(item) &&
      workoutComparableV126M50B6(existing) !== workoutComparableV126M50B6(item)
    ) {
      byKey.set(key, item);
    }
  }

  (sheetRows || []).forEach((item: any, index: number) =>
    remember(item, index, "sheet"),
  );
  (supabaseRows || []).forEach((item: any, index: number) =>
    remember(item, index + (sheetRows || []).length, "mirror"),
  );

  return insertionOrder
    .map((key) => byKey.get(key))
    .filter(Boolean)
    .sort((left: any, right: any) =>
      clean(
        right?.started_at ||
          right?.created_at ||
          right?.log_date,
      ).localeCompare(
        clean(
          left?.started_at ||
            left?.created_at ||
            left?.log_date,
        ),
      ),
    );
}

function clean(value: any) {
  return String(value ?? "").trim();
}

function toNumberOrNull(value: any) {
  const text = clean(value);
  if (!text) return null;

  const n = Number(text.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function todayDate() {
  return safeLogDate(new Date());
}

function isoFromLocal(value: any) {
  const text = clean(value);
  if (!text) return null;

  const hasExplicitZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
  const normalized =
    hasExplicitZone || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)
      ? text
      : `${text}+07:00`;

  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return null;

  return date.toISOString();
}

function normalizeText(value: any) {
  return clean(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function parseRequestBody(req: NextRequest) {
  const contentType = clean(req.headers.get("content-type")).toLowerCase();

  if (contentType.includes("multipart/form-data")) {
    const formData = await req.formData();
    const body: Record<string, any> = {};

    for (const [key, value] of formData.entries()) {
      if (typeof value === "string") body[key] = value;
    }

    const evidence =
      formData.get("activity_evidence") ||
      formData.get("workout_evidence") ||
      formData.get("evidence") ||
      formData.get("photo") ||
      formData.get("file") ||
      null;

    return { body, evidence };
  }

  const body = await req.json().catch(() => ({}));
  return { body: body || {}, evidence: null };
}

async function getParticipant(req: NextRequest) {
  const supabase = getSupabaseAdmin();
  const participant = await getParticipantFromPortalSession(supabase, req);

  return { supabase, participant };
}

function fallbackMet(activityType: string) {
  const type = normalizeText(activityType);

  if (type.includes("run")) return 9.8;
  if (type.includes("jog")) return 7.0;
  if (type.includes("walk") || type.includes("jalan")) return 3.5;
  if (type.includes("cycl") || type.includes("bike") || type.includes("sepeda")) return 7.5;
  if (type.includes("swim") || type.includes("renang")) return 8.0;
  if (type.includes("strength") || type.includes("gym") || type.includes("angkat")) return 5.0;
  if (type.includes("yoga")) return 3.0;

  return 5.0;
}

function getWeightFromObject(value: any) {
  const candidateKeys = [
    "weight_kg",
    "baseline_weight_kg",
    "initial_weight_kg",
    "latest_weight_kg",
    "body_weight",
    "weight",
    "bb",
    "berat_badan",
  ];

  for (const key of candidateKeys) {
    const n = toNumberOrNull(value?.[key]);
    if (n && n > 0) return n;
  }

  return null;
}

async function getLatestWeightKg(supabase: any, participant: any) {
  const fromParticipant = getWeightFromObject(participant);
  if (fromParticipant) return fromParticipant;

  const { data } = await supabase
    .from("wellness_weight_logs")
    .select("*")
    .eq("participant_id", participant.id)
    .order("log_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  const fromLog = getWeightFromObject(data);
  if (fromLog) return fromLog;

  return 70;
}

async function findActivityReference(supabase: any, activityType: string, activityName: string) {
  const wantedType = normalizeText(activityType);
  const wantedName = normalizeText(activityName);
  const wanted = wantedName || wantedType;

  const { data, error } = await supabase
    .from("wellness_activity_calories")
    .select("id,activity_name,met,calories_per_km,unit,category")
    .limit(1000);

  if (error) throw error;

  const rows = data || [];
  if (!wanted) return null;

  const exact = rows.find((row: any) => normalizeText(row.activity_name) === wanted);
  if (exact) return { ...exact, match_status: "exact_activity_name" };

  const exactType = rows.find((row: any) => normalizeText(row.activity_name) === wantedType);
  if (exactType) return { ...exactType, match_status: "exact_activity_type" };

  const partial = rows.find((row: any) => {
    const name = normalizeText(row.activity_name);
    return name && (name.includes(wanted) || wanted.includes(name));
  });
  if (partial) return { ...partial, match_status: "partial_activity_name" };

  const partialType = rows.find((row: any) => {
    const name = normalizeText(row.activity_name);
    return name && (name.includes(wantedType) || wantedType.includes(name));
  });
  if (partialType) return { ...partialType, match_status: "partial_activity_type" };

  return null;
}

function calculateCalories(params: {
  activityType: string;
  durationMinutes: number;
  distanceKm: number | null;
  weightKg: number;
  activityRef: any;
}) {
  const { activityType, durationMinutes, distanceKm, weightKg, activityRef } = params;

  const caloriesPerKm = toNumberOrNull(activityRef?.calories_per_km);
  if (caloriesPerKm && distanceKm && distanceKm > 0) {
    return {
      calories: Math.round(caloriesPerKm * distanceKm),
      method: "master_calories_per_km",
      met: null,
      calories_per_km: caloriesPerKm,
    };
  }

  const met = toNumberOrNull(activityRef?.met) || fallbackMet(activityType);
  const calories = Math.round((met * 3.5 * weightKg * durationMinutes) / 200);

  return {
    calories,
    method: activityRef?.met ? "master_met" : "fallback_met",
    met,
    calories_per_km: caloriesPerKm || null,
  };
}

function buildWorkoutRow(params: {
  participant: any;
  body: any;
  logDate: string;
  activityType: string;
  activityName: string;
  durationMinutes: number;
  distanceKm: number | null;
  steps: number | null;
  notes: string | null;
  calories: number;
  calculationMode?: "manual_master" | "smartwatch";
  startTime?: string | null;
  durationSeconds?: number | null;
  totalCalories?: number | null;
  averageHr?: number | null;
  maxHr?: number | null;
  deviceSource?: string | null;
  evidenceResult: any;
}) {
  const row: any = buildBaseFormRow({
    participant: params.participant,
    body: params.body,
    logDate: params.logDate,
    logType: "workout",
    marker: MARKER,
  });

  row["Submission ID"] = clean(
    params.body?.submission_id ||
      params.body?.submissionId,
  );

  const driveUrl = getDriveUrl(params.evidenceResult);
  const previewUrl = getPreviewUrl(params.evidenceResult);
  const achievements = workoutAchievementTextV126M50B1({
    notes: params.notes,
    steps: params.steps,
    distanceKm: params.distanceKm,
    startTime: params.startTime || null,
    durationMinutes: params.durationMinutes,
    durationSeconds: params.durationSeconds || 0,
    totalCalories:
      params.calculationMode === "smartwatch"
        ? params.totalCalories ?? null
        : null,
    averageHr:
      params.calculationMode === "smartwatch"
        ? params.averageHr ?? null
        : null,
    maxHr:
      params.calculationMode === "smartwatch"
        ? params.maxHr ?? null
        : null,
    calculationMode: params.calculationMode || "manual_master",
    deviceSource:
      params.calculationMode === "smartwatch"
        ? params.deviceSource || "Smartwatch"
        : "Manual",
  });

  row["Melakukan Workout/Aktifitas Ringan?"] = "Ya";
  row["Jenis Workout/Aktifitas"] = params.activityName || params.activityType;
  row["Jelaskan pencapaian Workout/Aktifitas yang anda lakukan (Berapa Set/Berapa banyak langkah kaki)"] = achievements;
  row["Berapa Menit anda melakukan nya ?"] = params.durationMinutes;
  row["Kalori Aktivitas"] = params.calories;
  row["Bukti Aktivitas"] = driveUrl;
  row["Preview Bukti Aktivitas"] = previewUrl;
  row["Evidence Count"] = driveUrl ? 1 : 0;

  return row;
}


// WELLNESS_WORKOUT_HISTORY_GOOGLE_SHEET_V126M6
function sheetWorkoutDateV126M6(value: any) {
  const text = clean(value);
  if (!text) return "";
  return safeLogDate(text);
}

function sheetWorkoutNumberV126M6(value: any) {
  const text = clean(value).replace(/[^0-9,.-]/g, "");
  if (!text) return 0;
  const normalized = text.includes(",") && !text.includes(".")
    ? text.replace(",", ".")
    : text;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : 0;
}

function googleSheetWorkoutLogsV126M6(rows: any[] = [], participant: any) {
  return (rows || [])
    .filter((row: any) => {
      const logType = clean(row?.["Log Type"] || row?.log_type).toLowerCase();
      if (logType) return logType === "workout" || logType === "activity";
      return Boolean(
        clean(row?.["Jenis Workout/Aktifitas"]) ||
          clean(row?.["Kalori Aktivitas"]) ||
          clean(row?.["Berapa Menit anda melakukan nya ?"]),
      );
    })
    .map((row: any) => {
      const submissionDate = clean(row?.["Submission Date"]);
      const logDate = sheetWorkoutDateV126M6(
        row?.["Log Date"] || submissionDate,
      );
      const rowNumber = Number(row?._rowNumber || row?.__row_index || 0);
      const submissionId = clean(row?.["Submission ID"]);
      const activityName = clean(row?.["Jenis Workout/Aktifitas"]) || "Workout";
      const achievement = clean(
        row?.["Jelaskan pencapaian Workout/Aktifitas yang anda lakukan (Berapa Set/Berapa banyak langkah kaki)"],
      );

      return {
        id: `sheet-workout-${rowNumber || submissionId || logDate}`,
        participant_id: Number(participant?.id || row?.["Participant ID"] || 0),
        participant_code: clean(participant?.code || row?.["KODE"]),
        source: "manual",
        input_source: "google_sheet",
        activity_type: activityName,
        activity_name: activityName,
        log_date: logDate,
        started_at: submissionDate || logDate,
        created_at: submissionDate || logDate,
        updated_at: submissionDate || logDate,
        duration_minutes: sheetWorkoutNumberV126M6(
          row?.["Berapa Menit anda melakukan nya ?"],
        ),
        calories: sheetWorkoutNumberV126M6(row?.["Kalori Aktivitas"]),
        notes: achievement,
        description: achievement,
        evidence_url: clean(row?.["Bukti Aktivitas"]),
        evidence_preview_url: clean(row?.["Preview Bukti Aktivitas"]),
        _submission_id: submissionId,
        submission_id: submissionId,
        _google_sheet_row_number: rowNumber,
        google_sheet_row_number: rowNumber,
        raw_payload: row,
      };
    })
    .sort((left: any, right: any) =>
      clean(right?.created_at || right?.log_date).localeCompare(
        clean(left?.created_at || left?.log_date),
      ),
    );
}

export async function GET(req: NextRequest) {
  const { supabase, participant } = await getParticipant(req);

  if (!participant?.id) {
    return NextResponse.json(
      {
        ok: false,
        message: "OTP/session peserta belum aktif.",
      },
      { status: 401 },
    );
  }

  // WELLNESS_WORKOUT_RESTORE_MASTER_PREVIEW_V126M66_2
  // Preserve the V126M66.1 Sheet-only manual-history path, but restore the
  // read-only Master Workout calculation branch that the input preview uses.
  const requestUrlV126M66_2 = new URL(req.url);
  if (requestUrlV126M66_2.searchParams.get("calculate") === "master") {
    const activityType =
      clean(requestUrlV126M66_2.searchParams.get("activity_type")) ||
      "Workout";
    const activityName = clean(
      requestUrlV126M66_2.searchParams.get("activity_name"),
    );
    const durationMinutes = toNumberOrNull(
      requestUrlV126M66_2.searchParams.get("duration_minutes"),
    );
    const distanceKm = toNumberOrNull(
      requestUrlV126M66_2.searchParams.get("distance_km"),
    );

    if (!durationMinutes || durationMinutes <= 0) {
      return NextResponse.json(
        {
          ok: false,
          preview: true,
          message:
            "Durasi wajib diisi untuk menghitung kalori dari Master Workout.",
          marker:
            "WELLNESS_WORKOUT_RESTORE_MASTER_PREVIEW_V126M66_2",
        },
        { status: 400 },
      );
    }

    const weightKg = await getLatestWeightKg(
      supabase,
      participant,
    );
    const activityRef = await findActivityReference(
      supabase,
      activityType,
      activityName,
    );
    const calculated = calculateCalories({
      activityType,
      durationMinutes,
      distanceKm,
      weightKg,
      activityRef,
    });

    return NextResponse.json({
      ok: true,
      preview: true,
      source: "manual",
      calculation_source: "master_workout",
      active_calories: calculated.calories,
      participant_weight_kg_used: weightKg,
      activity_reference_id: activityRef?.id || null,
      activity_reference_name:
        activityRef?.activity_name || null,
      master_found: Boolean(activityRef?.id),
      calorie_method: calculated.method,
      met_used: calculated.met,
      calories_per_km_used:
        calculated.calories_per_km,
      calorie_match_status:
        activityRef?.match_status || "not_found",
      warning: activityRef?.id
        ? null
        : "Aktivitas belum ditemukan di Master Workout. Sistem memakai fallback MET existing.",
      marker:
        "WELLNESS_WORKOUT_RESTORE_MASTER_PREVIEW_V126M66_2",
    });
  }

  const participantCode = clean(
    participant?.code ||
      participant?.employee_code ||
      participant?.no_karyawan,
  );

  // WELLNESS_WORKOUT_SHEET_ONLY_STABLE_V126M66_1
  // Participant manual-workout history has ONE visible source: Google Sheet.
  // Supabase remains an internal mirror for points/streak/reconciliation only
  // and is intentionally excluded from Portal history to prevent duplicates.
  // WELLNESS_WORKOUT_SHEET_PRIMARY_MIRROR_FALLBACK_V126M67_1_1
  // Google Sheet tetap primary. Supabase manual mirror hanya dibaca ketika
  // hasil exact Sheet untuk peserta kosong/gagal. Kedua sumber TIDAK di-merge
  // pada kondisi normal sehingga duplicate history tidak kembali muncul.
  const sheetResult = await fetchWellnessGoogleSheetRows({
    participantId: Number(participant.id),
    code: participantCode || undefined,
    logType: "workout",
    limit: 1000,
  }).catch((error: any) => ({
    ok: false,
    rows: [],
    message:
      error?.message ||
      "Gagal membaca Google Sheet.",
  }));

  const sheetLogsV126M67_1_1 =
    (sheetResult?.rows || [])
      .filter(isWorkoutSheetRowV126M9)
      .filter((row: any) =>
        workoutSheetMatchesParticipantV126M9(
          row,
          participant,
        ),
      )
      .map((row: any) =>
        sheetRowToWorkoutV126M9(
          row,
          participant,
        ),
      )
      .sort((left: any, right: any) =>
        clean(
          right?.started_at ||
            right?.created_at ||
            right?.log_date,
        ).localeCompare(
          clean(
            left?.started_at ||
              left?.created_at ||
              left?.log_date,
          ),
        ),
      );

  let mirrorLogsV126M67_1_1: any[] = [];
  let mirrorErrorV126M67_1_1 = "";

  if (
    sheetResult?.ok === false ||
    sheetLogsV126M67_1_1.length === 0
  ) {
    const mirrorResultV126M67_1_1 = await supabase
      .from("wellness_activity_logs")
      .select("*")
      .eq("participant_id", Number(participant.id))
      .eq("source", "manual")
      .order("log_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500);

    if (mirrorResultV126M67_1_1.error) {
      mirrorErrorV126M67_1_1 =
        mirrorResultV126M67_1_1.error.message ||
        "Gagal membaca mirror workout manual.";
    } else {
      mirrorLogsV126M67_1_1 =
        mirrorResultV126M67_1_1.data || [];
    }
  }

  const useMirrorFallbackV126M67_1_1 =
    sheetLogsV126M67_1_1.length === 0 &&
    mirrorLogsV126M67_1_1.length > 0;

  if (
    sheetResult?.ok === false &&
    !useMirrorFallbackV126M67_1_1
  ) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "Gagal membaca riwayat workout manual dari Google Sheet dan mirror.",
        google_sheet_message:
          sheetResult?.message || "",
        mirror_message:
          mirrorErrorV126M67_1_1 || "",
        marker:
          "WELLNESS_WORKOUT_SHEET_PRIMARY_MIRROR_FALLBACK_V126M67_1_1",
      },
      { status: 500 },
    );
  }

  const logs = useMirrorFallbackV126M67_1_1
    ? mirrorLogsV126M67_1_1
    : sheetLogsV126M67_1_1;

  return NextResponse.json({
    ok: true,
    marker:
      "WELLNESS_WORKOUT_SHEET_PRIMARY_MIRROR_FALLBACK_V126M67_1_1",
    participant_id:
      Number(participant.id),
    logs,
    history_source:
      useMirrorFallbackV126M67_1_1
        ? "supabase_mirror_fallback"
        : "google_sheet",
    sources: {
      primary:
        "google_sheet",
      canonical:
        useMirrorFallbackV126M67_1_1
          ? "supabase_mirror_fallback"
          : "google_sheet",
      google_sheet:
        sheetLogsV126M67_1_1.length,
      google_sheet_ok:
        sheetResult?.ok !== false,
      google_sheet_message:
        sheetResult?.message || "",
      supabase_fallback:
        mirrorLogsV126M67_1_1.length,
      supabase_fallback_read:
        sheetResult?.ok === false ||
        sheetLogsV126M67_1_1.length === 0,
      fallback_used:
        useMirrorFallbackV126M67_1_1,
      mirror_message:
        mirrorErrorV126M67_1_1 || "",
    },
  });
}

export async function POST(req: NextRequest) {
  const { supabase, participant } = await getParticipant(req);

  if (!participant?.id) {
    return NextResponse.json(
      { ok: false, message: "OTP/session peserta belum aktif." },
      { status: 401 }
    );
  }
  if(Number(participant.wellness_company_id)!==2)return NextResponse.json({ok:false,message:"Routing submission modul ini belum aktif untuk perusahaan Anda. Data tidak dikirim ke Sheet perusahaan lain."},{status:409});


  try {
    const { body, evidence } = await parseRequestBody(req);

    const submissionId = clean(
      body?.submission_id ||
        body?.submissionId ||
        req.headers.get("x-submission-id"),
    );

    if (!submissionId) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "Submission ID workout tidak tersedia. Silakan refresh aplikasi.",
        },
        { status: 400 },
      );
    }

    body.submission_id = submissionId;

    const activityType =
      clean(
        body?.activity_type ||
          body?.activityType,
      ) || "Workout";

    const durationMinutes =
      toNumberOrNull(
        body?.duration_minutes ||
          body?.durationMinutes,
      );

    if (!durationMinutes || durationMinutes <= 0) {
      return NextResponse.json(
        { ok: false, message: "Durasi workout wajib diisi." },
        { status: 400 }
      );
    }

    const logDate = safeLogDate(body?.log_date || body?.logDate) || todayDate();
    const submittedStartedAt = clean(body?.started_at || body?.startedAt);
    const submittedStartTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(submittedStartedAt)
      ? submittedStartedAt.slice(11, 16)
      : "";
    const startedAt = isoFromLocal(submittedStartedAt) || `${logDate}T00:00:00.000+07:00`;
    const activityName = clean(body?.activity_name || body?.activityName) || activityType;
    const distanceKm = toNumberOrNull(body?.distance_km || body?.distanceKm);
    const steps = toNumberOrNull(body?.steps);
    const notes = clean(body?.notes || body?.catatan) || null;
    const calculationMode: "manual_master" | "smartwatch" =
      clean(body?.calculation_mode || body?.workout_calculation_mode).toLowerCase() === "smartwatch"
        ? "smartwatch"
        : "manual_master";
    const durationSeconds = Math.max(
      0,
      Math.min(59, Math.floor(toNumberOrNull(body?.duration_seconds || body?.durationSeconds) || 0)),
    );
    const submittedActiveCalories = toNumberOrNull(body?.active_calories ?? body?.calories);
    const totalCalories = toNumberOrNull(body?.total_calories ?? body?.smartwatch_total_calories);
    const averageHr = toNumberOrNull(body?.average_heart_rate ?? body?.average_hr);
    const maxHr = toNumberOrNull(body?.max_heart_rate ?? body?.max_hr);
    const deviceSource = clean(body?.device_source || body?.workout_source || "Smartwatch");
    const companyName =
      getCompanyName(participant, body);

    const externalId =
      `manual_${participant.id}_${submissionId}`;

    const existingResult = await supabase
      .from("wellness_activity_logs")
      .select("*")
      .eq(
        "participant_id",
        Number(participant.id),
      )
      .eq("source", "manual")
      .eq(
        "external_activity_id",
        externalId,
      )
      .limit(1)
      .maybeSingle();

    if (existingResult.error) {
      throw existingResult.error;
    }

    if (existingResult.data?.id) {
      return NextResponse.json({
        ok: true,
        deduplicated: true,
        message:
          "Workout ini sudah tersimpan sebelumnya.",
        log: existingResult.data,
        points_total_delta: 0,
      });
    }

    let weightKg: number | null = null;
    let activityRef: any = null;
    let calculated: {
      calories: number;
      method: string;
      met: number | null;
      calories_per_km: number | null;
    };

    if (calculationMode === "smartwatch") {
      if (submittedActiveCalories == null || submittedActiveCalories < 0) {
        return NextResponse.json(
          { ok: false, message: "Kalori aktif dari smartwatch wajib berupa angka 0 atau lebih." },
          { status: 400 },
        );
      }
      calculated = {
        calories: Number(submittedActiveCalories),
        method: "smartwatch_input",
        met: null,
        calories_per_km: null,
      };
    } else {
      weightKg = await getLatestWeightKg(supabase, participant);
      activityRef = await findActivityReference(supabase, activityType, activityName);
      calculated = calculateCalories({
        activityType,
        durationMinutes,
        distanceKm,
        weightKg,
        activityRef,
      });
    }

    const evidenceDeliveryV126M66_1 =
      await uploadWorkoutEvidenceSafeV126M66_1({
        evidence,
        participant,
        companyName,
        logDate,
      });
    const evidenceResult =
      evidenceDeliveryV126M66_1.result;
    const evidenceWarningV126M66_1 =
      evidenceDeliveryV126M66_1.warning;

    const sheetRow = buildWorkoutRow({
      participant,
      body,
      logDate,
      activityType,
      activityName,
      durationMinutes,
      distanceKm,
      steps,
      notes,
      calories: calculated.calories,
      calculationMode,
      startTime: submittedStartTime,
      durationSeconds,
      totalCalories,
      averageHr,
      maxHr,
      deviceSource,
      evidenceResult,
    });

    const sheetResult =
      await postWorkoutSheetStableV126M66_1({
        participant,
        submissionId,
        payload: {
          sheet: getWellnessSheetName(),
          row: sheetRow,
          submissionId,
          submission_id: submissionId,
          marker: MARKER,
        },
      });

    const payload: any = {
      participant_id: Number(participant.id),
      source: "manual",
      external_activity_id: externalId,
      provider_activity_id: externalId,
      activity_type: activityType,
      activity_name: activityName,
      log_date: logDate,
      started_at: startedAt,
      duration_minutes: durationMinutes,
      calories: calculated.calories,
      distance_km: distanceKm,
      steps,
      raw_payload: {
        ...body,
        notes,
        calculation_mode: calculationMode,
        duration_seconds: durationSeconds,
        active_calories: calculated.calories,
        smartwatch_total_calories:
          calculationMode === "smartwatch" ? totalCalories : null,
        average_heart_rate:
          calculationMode === "smartwatch" ? averageHr : null,
        max_heart_rate:
          calculationMode === "smartwatch" ? maxHr : null,
        device_source:
          calculationMode === "smartwatch"
            ? deviceSource || "Smartwatch"
            : "Manual",
        participant_weight_kg_used: weightKg,
        activity_reference_id: activityRef?.id || null,
        activity_reference_name: activityRef?.activity_name || null,
        calorie_method: calculated.method,
        met_used: calculated.met,
        calories_per_km_used: calculated.calories_per_km,
        calorie_match_status: activityRef?.match_status || "not_found",
        google_drive: evidenceResult || null,
        google_sheet: sheetResult || null,
        saved_at: new Date().toISOString(),
        marker: MARKER,
      },
    };

    let data: any = null;
    let mirrorWarningV126M66_1 = "";

    const mirrorInsertV126M66_1 = await supabase
      .from("wellness_activity_logs")
      .insert(payload)
      .select("*")
      .single();

    if (mirrorInsertV126M66_1.error) {
      const existingMirrorV126M66_1 = await supabase
        .from("wellness_activity_logs")
        .select("*")
        .eq("participant_id", Number(participant.id))
        .eq("source", "manual")
        .eq("external_activity_id", externalId)
        .limit(1)
        .maybeSingle();

      if (existingMirrorV126M66_1.data?.id) {
        data = existingMirrorV126M66_1.data;
      } else {
        mirrorWarningV126M66_1 =
          mirrorInsertV126M66_1.error?.message ||
          "Google Sheet sudah tersimpan, tetapi mirror internal belum tersimpan.";
      }
    } else {
      data = mirrorInsertV126M66_1.data;
    }

    let workoutPoint: any = {
      ok: false,
      points: 0,
      delta: 0,
      warning: mirrorWarningV126M66_1
        ? "Poin workout menunggu mirror internal."
        : "",
    };

    if (data?.id) {
      try {
        workoutPoint = await reconcileWorkoutDailyPoint({
          supabase,
          participant,
          logDate,
          sourceId: data.id,
        });
      } catch (pointError: any) {
        workoutPoint = {
          ok: false,
          points: 0,
          delta: 0,
          warning:
            pointError?.message ||
            "Workout tersimpan, tetapi poin harian belum berhasil direkonsiliasi.",
        };
      }
    }

    return NextResponse.json({
      ok: true,
      message:
        calculationMode === "smartwatch"
          ? `Workout smartwatch berhasil disimpan. Kalori aktif: ${calculated.calories} kkal. Point harian: +${workoutPoint.points || 0}.`
          : `Workout berhasil disimpan ke Google Sheet. Kalori otomatis dari master: ${calculated.calories} kkal. Point harian: +${workoutPoint.points || 0}.`,
      log: data,
      points_total_delta: workoutPoint.delta || 0,
      workout_point: workoutPoint,
      point_warnings: [
        ...(workoutPoint.warning ? [workoutPoint.warning] : []),
        ...(mirrorWarningV126M66_1 ? [mirrorWarningV126M66_1] : []),
        ...(evidenceWarningV126M66_1 ? [evidenceWarningV126M66_1] : []),
      ],
      mirror_warning:
        mirrorWarningV126M66_1 || null,
      evidence_warning:
        evidenceWarningV126M66_1 || null,
      history_source:
        "google_sheet",
      google_drive: evidenceResult,
      google_sheet: sheetResult,
      stable_delivery_marker:
        WORKOUT_STABLE_DELIVERY_MARKER_V126M66_1,
    });
  } catch (error: any) {
    console.error("WELLNESS_PARTICIPANT_ALL_FORMS_EXISTING_GS_V398_WORKOUT_ERROR", error);

    return NextResponse.json(
      {
        ok: false,
        message:
          "Layanan penyimpanan workout belum merespons dengan benar. Silakan coba Simpan kembali.",
        error_code: "WORKOUT_SAVE_FAILED",
        marker: "WELLNESS_WORKOUT_SAFE_PUBLIC_ERROR_V126M62_4",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const { supabase, participant } =
    await getParticipant(req);

  if (!participant?.id) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "OTP/session peserta belum aktif.",
      },
      { status: 401 },
    );
  }
  if(Number(participant.wellness_company_id)!==2)return NextResponse.json({ok:false,message:"Routing submission modul ini belum aktif untuk perusahaan Anda. Data tidak dikirim ke Sheet perusahaan lain."},{status:409});


  try {
    const body = await req.json().catch(
      () => ({}),
    );

    const requestedId = Number(
      body?.id || 0,
    );

    const requestedSubmissionId = clean(
      body?.submission_id ||
        body?.submissionId,
    );

    const requestedSheetRow = Number(
      body?.google_sheet_row_number ||
        body?.sheet_row_number ||
        body?.row_number ||
        0,
    );

    let query = supabase
      .from("wellness_activity_logs")
      .select("*")
      .eq(
        "participant_id",
        Number(participant.id),
      )
      .eq("source", "manual")
      .limit(1000);

    if (requestedId > 0) {
      query = query.eq("id", requestedId);
    }

    const lookup = await query;

    if (lookup.error) {
      throw lookup.error;
    }

    const log = (lookup.data || []).find(
      (row: any) => {
        const raw =
          row?.raw_payload &&
          typeof row.raw_payload === "object"
            ? row.raw_payload
            : {};

        const submissionId = clean(
          raw?.submission_id ||
            raw?.submissionId,
        );

        const sheetRow = Number(
          raw?.google_sheet?.rowNumber ||
            raw?.google_sheet?.row_number ||
            0,
        );

        return (
          (requestedId > 0 &&
            Number(row?.id) ===
              requestedId) ||
          (requestedSubmissionId &&
            submissionId ===
              requestedSubmissionId) ||
          (requestedSheetRow > 0 &&
            sheetRow ===
              requestedSheetRow)
        );
      },
    );

    if (!log?.id) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "Workout manual tidak ditemukan atau bukan milik peserta.",
        },
        { status: 404 },
      );
    }

    if (
      isNaN(Number(log.id)) ||
      clean(log.source).toLowerCase() !==
        "manual"
    ) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "Hanya workout manual yang dapat dihapus.",
        },
        { status: 400 },
      );
    }

    const raw =
      log?.raw_payload &&
      typeof log.raw_payload === "object"
        ? log.raw_payload
        : {};

    const submissionId = clean(
      requestedSubmissionId ||
        raw?.submission_id ||
        raw?.submissionId,
    );

    const sheetRowNumber = Number(
      requestedSheetRow ||
        raw?.google_sheet?.rowNumber ||
        raw?.google_sheet?.row_number ||
        0,
    );

    const sheetDeleteResult =
      await postToWellnessWebhook({
        action: "deleteSubmission",
        sheet: getWellnessSheetName(),
        submissionId,
        submission_id: submissionId,
        rowNumber:
          sheetRowNumber || null,
        row_number:
          sheetRowNumber || null,
        participantId:
          Number(participant.id),
        participant_id:
          Number(participant.id),
        logType: "workout",
        log_type: "workout",
        marker:
          "WELLNESS_WORKOUT_DELETE_V126M",
      });

    const deleted = await supabase
      .from("wellness_activity_logs")
      .delete()
      .eq("id", Number(log.id))
      .eq(
        "participant_id",
        Number(participant.id),
      )
      .eq("source", "manual");

    if (deleted.error) {
      throw deleted.error;
    }

    const workoutPoint =
      await reconcileWorkoutDailyPoint({
        supabase,
        participant,
        logDate:
          clean(log.log_date).slice(0, 10) ||
          safeLogDate(body?.log_date) ||
          todayDate(),
        sourceId: null,
      });

    return NextResponse.json({
      ok: true,
      message:
        "Riwayat workout berhasil dihapus.",
      deleted_id: Number(log.id),
      submission_id:
        submissionId || null,
      google_sheet_row_number:
        sheetRowNumber || null,
      google_sheet:
        sheetDeleteResult,
      workout_point:
        workoutPoint,
    });
  } catch (error: any) {
    console.error(
      "WELLNESS_WORKOUT_DELETE_V126M_ERROR",
      error,
    );

    return NextResponse.json(
      {
        ok: false,
        message:
          error?.message ||
          "Gagal menghapus riwayat workout.",
      },
      { status: 500 },
    );
  }
}



// WELLNESS_HISTORY_EDIT_FOLLOWS_DELETE_V126M6
// WELLNESS_SMARTWATCH_WORKOUT_EDIT_PERSISTENCE_V126M50B_1
// WELLNESS_WORKOUT_CALCULATION_MODE_V126M50B_3
export async function PATCH(req: NextRequest) {
  const { supabase, participant } = await getParticipant(req);

  if (!participant?.id) {
    return NextResponse.json(
      { ok: false, message: "OTP/session peserta belum aktif." },
      { status: 401 },
    );
  }
  if(Number(participant.wellness_company_id)!==2)return NextResponse.json({ok:false,message:"Routing submission modul ini belum aktif untuk perusahaan Anda. Data tidak dikirim ke Sheet perusahaan lain."},{status:409});


  try {
    const body = await req.json().catch(() => ({}));
    const submissionId = clean(body?.submission_id || body?.submissionId);
    const rowNumber = Number(body?.google_sheet_row_number || body?.row_number || 0);
    const requestedMirrorId = Number(body?.mirror_id || 0);
    const logDate = safeLogDate(body?.log_date || body?.logDate);
    const activityType = clean(body?.activity_type || body?.activityType || body?.title);
    const activityName = clean(body?.activity_name || body?.activityName) || activityType;
    const durationMinutesWhole = toNumberOrNull(body?.duration_minutes || body?.durationMinutes);
    const durationSeconds = Math.max(
      0,
      Math.min(59, Math.floor(toNumberOrNull(body?.duration_seconds || body?.durationSeconds) || 0)),
    );
    const durationMinutes = durationMinutesWhole == null
      ? null
      : Number(durationMinutesWhole);
    const distanceKm = toNumberOrNull(body?.distance_km || body?.distanceKm);
    const steps = toNumberOrNull(body?.steps);
    const notes = clean(body?.notes || body?.catatan);
    const calculationMode: "manual_master" | "smartwatch" =
      clean(body?.calculation_mode || body?.workout_calculation_mode).toLowerCase() === "smartwatch"
        ? "smartwatch"
        : "manual_master";
    // Active calories remain the canonical calories used by workout target/points/graph.
    const submittedCalories = toNumberOrNull(body?.active_calories ?? body?.calories);
    let calories = submittedCalories;
    // Smartwatch total calories are informational only and never replace active calories.
    const totalCalories = toNumberOrNull(body?.total_calories ?? body?.smartwatch_total_calories);
    const averageHr = toNumberOrNull(body?.average_heart_rate ?? body?.average_hr);
    const maxHr = toNumberOrNull(body?.max_heart_rate ?? body?.max_hr);
    const startTime = clean(body?.start_time || body?.started_time).slice(0, 5);
    const deviceSource = clean(body?.device_source || body?.workout_source || "Manual");
    const expectedLogDate = safeLogDate(body?.expected_log_date || body?.expectedLogDate);
    const expectedActivityType = clean(body?.expected_activity_type || body?.expectedActivityType);
    const expectedDurationMinutes = toNumberOrNull(
      body?.expected_duration_minutes ?? body?.expectedDurationMinutes,
    );
    const expectedCalories = toNumberOrNull(body?.expected_calories ?? body?.expectedCalories);

    if (!submissionId && (!Number.isFinite(rowNumber) || rowNumber < 2)) {
      return NextResponse.json(
        { ok: false, message: "Submission ID atau nomor row Google Sheet wajib tersedia." },
        { status: 400 },
      );
    }

    if (!logDate || !activityType || durationMinutes == null || durationMinutes <= 0) {
      return NextResponse.json(
        { ok: false, message: "Tanggal, jenis workout, dan durasi wajib diisi." },
        { status: 400 },
      );
    }

    let calculationAudit: any = null;
    if (calculationMode === "manual_master") {
      const weightKg = await getLatestWeightKg(supabase, participant);
      const activityRef = await findActivityReference(
        supabase,
        activityType,
        activityName,
      );
      const calculated = calculateCalories({
        activityType,
        durationMinutes: Number(durationMinutes),
        distanceKm,
        weightKg,
        activityRef,
      });
      calories = calculated.calories;
      calculationAudit = {
        participant_weight_kg_used: weightKg,
        activity_reference_id: activityRef?.id || null,
        activity_reference_name: activityRef?.activity_name || null,
        calorie_method: calculated.method,
        met_used: calculated.met,
        calories_per_km_used: calculated.calories_per_km,
        calorie_match_status: activityRef?.match_status || "not_found",
      };
    } else if (calories == null || calories < 0) {
      return NextResponse.json(
        { ok: false, message: "Kalori aktif dari smartwatch wajib berupa angka 0 atau lebih." },
        { status: 400 },
      );
    }

    if (startTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) {
      return NextResponse.json(
        { ok: false, message: "Waktu mulai harus menggunakan format HH:MM." },
        { status: 400 },
      );
    }

    const achievement = workoutAchievementTextV126M50B1({
      notes,
      steps,
      distanceKm,
      startTime,
      durationMinutes: durationMinutesWhole,
      durationSeconds,
      totalCalories: calculationMode === "smartwatch" ? totalCalories : null,
      averageHr: calculationMode === "smartwatch" ? averageHr : null,
      maxHr: calculationMode === "smartwatch" ? maxHr : null,
      calculationMode,
      deviceSource:
        calculationMode === "smartwatch"
          ? deviceSource || "Smartwatch"
          : "Manual",
    });

    const result = await postToWellnessWebhook({
      action: "updateSubmissionV126M6",
      sheet: getWellnessSheetName(),
      submissionId,
      submission_id: submissionId,
      rowNumber,
      row_number: rowNumber,
      participantId: Number(participant.id),
      participant_id: Number(participant.id),
      participantCode: clean(participant?.code),
      participant_code: clean(participant?.code),
      logType: "workout",
      log_type: "workout",
      updates: {
        "Submission Date": logDate,
        "Log Date": logDate,
        "Melakukan Workout/Aktifitas Ringan?": "Ya",
        "Jenis Workout/Aktifitas": activityType,
        "Jelaskan pencapaian Workout/Aktifitas yang anda lakukan (Berapa Set/Berapa banyak langkah kaki)": achievement,
        "Berapa Menit anda melakukan nya ?": durationMinutes,
        "Kalori Aktivitas": calories,
      },
      allowedHeaders: [
        "Submission Date",
        "Log Date",
        "Melakukan Workout/Aktifitas Ringan?",
        "Jenis Workout/Aktifitas",
        "Jelaskan pencapaian Workout/Aktifitas yang anda lakukan (Berapa Set/Berapa banyak langkah kaki)",
        "Berapa Menit anda melakukan nya ?",
        "Kalori Aktivitas",
      ],
      expected: {
        logDate: expectedLogDate,
        activityType: expectedActivityType,
        durationMinutes: expectedDurationMinutes,
        calories: expectedCalories,
      },
      marker: "WELLNESS_SMARTWATCH_WORKOUT_EDIT_PERSISTENCE_V126M50B_1",
    });

    if (result?.updated !== true) {
      return NextResponse.json(
        {
          ok: false,
          message: result?.message || "Data workout belum berhasil diperbarui.",
          google_sheet: result,
        },
        { status: 409 },
      );
    }

    // WELLNESS_WORKOUT_READBACK_RETRY_V126M50B_5
    // Google Sheet/App Script can acknowledge the durable update before listRows
    // exposes the refreshed row. Retry read-back briefly and never turn an
    // already-accepted durable update into a user-facing failure solely because
    // the read path is a few seconds behind.
    const effectiveSubmissionId =
      submissionId ||
      clean(result?.submissionId || result?.submission_id);
    const effectiveRowNumber = Number(
      result?.rowNumber || result?.row_number || rowNumber || 0,
    );
    const readbackDelaysMs = [0, 250, 600, 1000, 1600];
    let readback: any = null;
    let verifiedRow: any = null;
    let verifiedWorkout: any = null;
    let verificationErrors: string[] = [];

    function verifyWorkoutReadbackV126M50B5(item: any) {
      const errors: string[] = [];
      const duration = Number(item?.duration_minutes || 0);
      const activeCalories = Number(item?.calories || 0);

      if (clean(item?.log_date) !== logDate) errors.push("tanggal");
      if (clean(item?.activity_name) !== activityType) errors.push("jenis workout");
      if (Math.abs(duration - Number(durationMinutes)) > 0.02) errors.push("durasi");
      if (Math.abs(activeCalories - Number(calories)) > 0.01) errors.push("kalori aktif");
      if (steps != null && Math.abs(Number(item?.steps || 0) - Number(steps)) > 0.01) errors.push("langkah");
      if (distanceKm != null && Math.abs(Number(item?.distance_km || 0) - Number(distanceKm)) > 0.01) errors.push("jarak");
      if (startTime && clean(item?.start_time) !== startTime) errors.push("waktu mulai");
      if (
        calculationMode === "smartwatch" &&
        totalCalories != null &&
        Math.abs(Number(item?.smartwatch_total_calories || 0) - Number(totalCalories)) > 0.01
      ) errors.push("kalori total");
      if (
        calculationMode === "smartwatch" &&
        averageHr != null &&
        Math.abs(Number(item?.average_heart_rate || 0) - Number(averageHr)) > 0.01
      ) errors.push("HR rata-rata");
      if (
        calculationMode === "smartwatch" &&
        maxHr != null &&
        Math.abs(Number(item?.max_heart_rate || 0) - Number(maxHr)) > 0.01
      ) errors.push("HR maksimal");

      return errors;
    }

    for (const delayMs of readbackDelaysMs) {
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }

      readback = await fetchWellnessGoogleSheetRows({
        participantId: Number(participant.id),
        code: clean(participant?.code) || undefined,
        logType: "workout",
        limit: 1000,
      });

      const participantRows = (readback?.rows || [])
        .filter(isWorkoutSheetRowV126M9)
        .filter((row: any) => workoutSheetMatchesParticipantV126M9(row, participant));

      let candidate = participantRows.find((row: any) => {
        const currentSubmissionId = clean(
          row?.["Submission ID"] || row?.submission_id,
        );
        const currentRow = Number(row?._rowNumber || row?.row_number || 0);
        return (
          (effectiveSubmissionId && currentSubmissionId === effectiveSubmissionId) ||
          (effectiveRowNumber > 0 && currentRow === effectiveRowNumber)
        );
      });

      // Some old rows do not expose Submission ID/_rowNumber consistently on
      // listRows. A unique value match is safe for verification only; it never
      // performs another write.
      if (!candidate) {
        const semanticMatches = participantRows.filter((row: any) => {
          const item = sheetRowToWorkoutV126M9(row, participant);
          return verifyWorkoutReadbackV126M50B5(item).length === 0;
        });
        if (semanticMatches.length === 1) {
          candidate = semanticMatches[0];
        }
      }

      if (!candidate) continue;

      const candidateWorkout = sheetRowToWorkoutV126M9(candidate, participant);
      const candidateErrors = verifyWorkoutReadbackV126M50B5(candidateWorkout);

      verifiedRow = candidate;
      verifiedWorkout = candidateWorkout;
      verificationErrors = candidateErrors;

      if (candidateErrors.length === 0) break;
    }

    // WELLNESS_WORKOUT_EDIT_PERSISTENCE_V126M50B_6
    // Do not return before aligning the mirror. B.5 returned here while
    // read-back was pending, leaving the old mirror in place; the next GET
    // could therefore rehydrate the pre-edit values and make the form appear
    // to "snap back" even though the Sheet write was accepted.
    const verificationPendingV126M50B6 =
      !verifiedRow || verificationErrors.length > 0;

    const submittedWorkoutV126M50B6 = {
      id: effectiveSubmissionId
        ? `manual_sheet_${effectiveSubmissionId}`
        : `manual_sheet_row_${effectiveRowNumber || rowNumber}`,
      _canonical_source: "supabase_edit_pending",
      _google_sheet_row_number: effectiveRowNumber || rowNumber || null,
      participant_id: Number(participant.id),
      source: "manual",
      provider: "manual",
      input_source: "manual",
      submission_id: effectiveSubmissionId || null,
      activity_type: activityType,
      activity_name: activityName,
      log_date: logDate,
      started_at: startTime
        ? `${logDate}T${startTime}:00+07:00`
        : `${logDate}T00:00:00+07:00`,
      created_at: logDate,
      updated_at: new Date().toISOString(),
      duration_minutes: durationMinutes,
      duration_seconds: durationSeconds,
      calories,
      active_calories: calories,
      smartwatch_total_calories:
        calculationMode === "smartwatch" ? totalCalories : null,
      distance_km: distanceKm,
      steps,
      start_time: startTime || "",
      calculation_mode: calculationMode,
      average_heart_rate:
        calculationMode === "smartwatch" ? averageHr : null,
      max_heart_rate:
        calculationMode === "smartwatch" ? maxHr : null,
      device_source:
        calculationMode === "smartwatch"
          ? deviceSource || "Smartwatch"
          : "Manual",
      notes: notes || null,
      raw_payload: {
        submission_id: effectiveSubmissionId || null,
        notes,
        calculation_mode: calculationMode,
        start_time: startTime || null,
        duration_seconds: durationSeconds,
        active_calories: calories,
        smartwatch_total_calories:
          calculationMode === "smartwatch" ? totalCalories : null,
        average_heart_rate:
          calculationMode === "smartwatch" ? averageHr : null,
        max_heart_rate:
          calculationMode === "smartwatch" ? maxHr : null,
        device_source:
          calculationMode === "smartwatch"
            ? deviceSource || "Smartwatch"
            : "Manual",
        ...(calculationAudit || {}),
        google_sheet: {
          rowNumber: effectiveRowNumber || rowNumber || null,
          row_number: effectiveRowNumber || rowNumber || null,
          updated: true,
          verification_pending: verificationPendingV126M50B6,
        },
        edited_at: new Date().toISOString(),
        marker: "WELLNESS_WORKOUT_EDIT_PERSISTENCE_V126M50B_6",
      },
    };

    // Keep the Supabase mirror aligned when a matching mirror exists. Failure
    // here does not overwrite the durable Sheet; GET now prefers the Sheet row.
    const mirrorLookup = await supabase
      .from("wellness_activity_logs")
      .select("*")
      .eq("participant_id", Number(participant.id))
      .eq("source", "manual")
      .limit(1000);

    let mirrorUpdated = false;
    let mirrorWarning = "";

    if (!mirrorLookup.error) {
      const mirror = (mirrorLookup.data || []).find((row: any) => {
        const raw = row?.raw_payload && typeof row.raw_payload === "object" ? row.raw_payload : {};
        const currentSubmissionId = clean(raw?.submission_id || raw?.submissionId);
        const currentSheetRow = Number(
          raw?.google_sheet?.rowNumber || raw?.google_sheet?.row_number || 0,
        );
        return (
          (requestedMirrorId > 0 && Number(row?.id) === requestedMirrorId) ||
          (effectiveSubmissionId && currentSubmissionId === effectiveSubmissionId) ||
          (effectiveRowNumber > 0 && currentSheetRow === effectiveRowNumber)
        );
      });

      if (mirror?.id) {
        const previousRaw =
          mirror?.raw_payload && typeof mirror.raw_payload === "object"
            ? mirror.raw_payload
            : {};
        const verifiedSheetRowNumber = Number(
          verifiedRow?._rowNumber ||
            verifiedRow?.row_number ||
            effectiveRowNumber ||
            rowNumber ||
            0,
        );
        const startedAt = startTime
          ? `${logDate}T${startTime}:00+07:00`
          : `${logDate}T00:00:00+07:00`;

        const mirrorResult = await supabase
          .from("wellness_activity_logs")
          .update({
            activity_type: activityType,
            activity_name: activityName,
            log_date: logDate,
            started_at: startedAt,
            duration_minutes: durationMinutes,
            calories,
            distance_km: distanceKm,
            steps,
            raw_payload: {
              ...previousRaw,
              notes,
              submission_id:
                effectiveSubmissionId || previousRaw?.submission_id || null,
              calculation_mode: calculationMode,
              start_time: startTime || null,
              duration_seconds: durationSeconds,
              active_calories: calories,
              smartwatch_total_calories:
                calculationMode === "smartwatch" ? totalCalories : null,
              average_heart_rate:
                calculationMode === "smartwatch" ? averageHr : null,
              max_heart_rate:
                calculationMode === "smartwatch" ? maxHr : null,
              device_source:
                calculationMode === "smartwatch"
                  ? deviceSource || "Smartwatch"
                  : "Manual",
              ...(calculationAudit || {}),
              google_sheet: {
                ...(previousRaw?.google_sheet || {}),
                rowNumber: verifiedSheetRowNumber || null,
                row_number: verifiedSheetRowNumber || null,
                updated: true,
              },
              edited_at: new Date().toISOString(),
              marker: "WELLNESS_WORKOUT_EDIT_PERSISTENCE_V126M50B_6",
            },
          })
          .eq("id", Number(mirror.id))
          .eq("participant_id", Number(participant.id))
          .eq("source", "manual");

        if (mirrorResult.error) {
          mirrorWarning = mirrorResult.error.message;
        } else {
          mirrorUpdated = true;
        }
      }
    } else {
      mirrorWarning = mirrorLookup.error.message;
    }

    return NextResponse.json({
      ok: true,
      updated: true,
      verified: !verificationPendingV126M50B6,
      verification_pending: verificationPendingV126M50B6,
      readback_ok: !verificationPendingV126M50B6,
      message: verificationPendingV126M50B6
        ? "Workout berhasil diperbarui. Tampilan memakai nilai edit terbaru sambil menunggu read-back Google Sheet."
        : "Data workout berhasil diperbarui dan diverifikasi dari Google Sheet.",
      log: verificationPendingV126M50B6
        ? submittedWorkoutV126M50B6
        : verifiedWorkout,
      verified_log: verifiedWorkout,
      submitted_log: submittedWorkoutV126M50B6,
      verification_errors: verificationErrors,
      google_sheet: result,
      mirror_updated: mirrorUpdated,
      mirror_warning: mirrorWarning || null,
      calculation_mode: calculationMode,
      active_calories: calories,
      calculation_audit: calculationAudit,
      marker: "WELLNESS_WORKOUT_EDIT_PERSISTENCE_V126M50B_6",
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, message: error?.message || "Gagal memperbarui workout." },
      { status: 500 },
    );
  }
}

