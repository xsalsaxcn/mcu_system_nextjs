// WELLNESS_ADMIN_MONITORING_EXPORT_HEALTH_HISTORY_V2_BULK_SHEET
// Export-only endpoint. It does not mutate monitoring, streak, point, target,
// nutrition, activity, or clinical records. Participant IDs come from the
// already-filtered Admin Monitoring UI so Company/Group/Search parity is exact.

import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { getSessionUser } from "@/lib/server/session";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import {
  buildCoachGroupUnitMap,
  canonicalParticipantGroupName,
  dedupeCoachParticipants,
} from "@/lib/wellness/coachGroupAccess";
import { loadWellnessMemberMonitoring } from "@/lib/wellness/memberMonitoringServer";
import { fetchWellnessGoogleSheetRows } from "@/lib/wellness/googleSheetResponses";
import {
  resolveCanonicalClinicalHistory,
} from "@/lib/wellness/canonicalClinicalHistory";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const ROLES = new Set([
  "admin",
  "super_admin",
  "supervisor",
  "doctor",
  "wellness_admin",
]);

function clean(value: any) {
  return String(value ?? "").trim();
}
function num(value: any) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
function active(value: any) {
  return ![false, 0, "0", "false", "inactive", "nonaktif"].includes(
    typeof value === "string" ? value.toLowerCase() : value,
  );
}
function safeText(value: any) {
  const text = clean(value);
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}
function codeOf(row: any) {
  return clean(
    row?.code ||
      row?.employee_code ||
      row?.participant_code ||
      row?.kode_karyawan ||
      row?.no_karyawan ||
      row?.nik,
  );
}
function nameOf(row: any) {
  return clean(
    row?.name ||
      row?.employee_name ||
      row?.full_name ||
      row?.nama ||
      "-",
  );
}
function validDate(value: any) {
  const text = clean(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === text
  );
}
function rangeDays(from: string, to: string) {
  return (
    Math.floor(
      (new Date(`${to}T00:00:00Z`).getTime() -
        new Date(`${from}T00:00:00Z`).getTime()) /
        86400000,
    ) + 1
  );
}
function parseIds(value: any) {
  return [...new Set(
    clean(value)
      .split(",")
      .map((item) => Number(item))
      .filter((id) => Number.isInteger(id) && id > 0),
  )];
}
function columnName(index: number) {
  let result = "";
  let value = index + 1;
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}
function makeSheet(headers: string[], rows: any[][], widths: number[]) {
  const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  sheet["!cols"] = headers.map((_, index) => ({
    wch: widths[index] || 16,
  }));
  if (headers.length) {
    sheet["!autofilter"] = {
      ref: `A1:${columnName(headers.length - 1)}${Math.max(rows.length + 1, 1)}`,
    };
  }
  return sheet;
}
function chunks<T>(rows: T[], size: number) {
  const result: T[][] = [];
  for (let i = 0; i < rows.length; i += size) {
    result.push(rows.slice(i, i + size));
  }
  return result;
}
async function pagedRows(
  supabase: any,
  table: string,
  ids: number[],
  dateColumn: string,
) {
  const all: any[] = [];
  for (const idChunk of chunks(ids, 80)) {
    let offset = 0;
    for (;;) {
      const result = await supabase
        .from(table)
        .select("*")
        .in("participant_id", idChunk)
        .order(dateColumn, { ascending: true, nullsFirst: false })
        .range(offset, offset + 999);
      if (result.error) throw result.error;
      const rows = result.data || [];
      all.push(...rows);
      if (rows.length < 1000) break;
      offset += 1000;
      if (offset >= 100000) {
        throw new Error(
          `${table} melewati safety cap export; export dihentikan agar data tidak terpotong.`,
        );
      }
    }
  }
  return all;
}
function latestWith(rows: any[], field: string) {
  return [...(rows || [])]
    .reverse()
    .find((row) => row?.[field] !== null && row?.[field] !== undefined && clean(row?.[field]) !== "");
}
function sourceOf(row: any) {
  return clean(
    row?._canonical_source ||
      row?.source ||
      row?.raw_payload?.source ||
      row?.history_type ||
      row?.visit_label,
  );
}

export async function GET(request: NextRequest) {
  try {
    const user: any = getSessionUser(request);
    if (!user) {
      return NextResponse.json(
        { ok: false, message: "Session Admin belum aktif." },
        { status: 401 },
      );
    }
    if (!ROLES.has(clean(user.role).toLowerCase())) {
      return NextResponse.json(
        { ok: false, message: "Akun ini tidak memiliki akses Portal Admin." },
        { status: 403 },
      );
    }

    const from = clean(request.nextUrl.searchParams.get("from"));
    const to = clean(request.nextUrl.searchParams.get("to"));
    const ids = parseIds(request.nextUrl.searchParams.get("ids"));

    if (!validDate(from) || !validDate(to) || from > to) {
      return NextResponse.json(
        { ok: false, message: "Range tanggal export tidak valid." },
        { status: 400 },
      );
    }
    const days = rangeDays(from, to);
    if (days < 1 || days > 366) {
      return NextResponse.json(
        { ok: false, message: "Range monitoring maksimal 366 hari." },
        { status: 400 },
      );
    }
    if (!ids.length || ids.length > 1000) {
      return NextResponse.json(
        { ok: false, message: "Daftar peserta export tidak valid." },
        { status: 400 },
      );
    }

    const supabase = getSupabaseAdmin();
    const [participantResult, companyResult, groupResult] = await Promise.all([
      supabase
        .from("wellness_participants")
        .select("*")
        .in("id", ids)
        .limit(Math.max(ids.length, 1)),
      supabase.from("wellness_companies").select("id,name,is_active").limit(2000),
      supabase.from("wellness_group_units").select("*").limit(5000),
    ]);
    if (participantResult.error) throw participantResult.error;
    if (companyResult.error) throw companyResult.error;
    if (groupResult.error) throw groupResult.error;

    const requested = new Set(ids);
    const participants = dedupeCoachParticipants(participantResult.data || [])
      .filter((row: any) => active(row?.is_active))
      .filter((row: any) => requested.has(num(row?.id)));

    if (!participants.length) {
      return NextResponse.json(
        { ok: false, message: "Peserta pada filter aktif tidak ditemukan." },
        { status: 404 },
      );
    }

    const groupMap = buildCoachGroupUnitMap(groupResult.data || []);
    const companyMap = new Map<number, string>(
      (companyResult.data || []).map((row: any) => [
        num(row?.id),
        clean(row?.name),
      ]),
    );

    const monitoring = await loadWellnessMemberMonitoring({
      supabase,
      participants,
      groupUnitMap: groupMap,
      companyNameById: companyMap,
      fromDate: from,
      toDate: to,
    });

    const participantIds = participants.map((row: any) => num(row?.id));

    const [checkups, miniMcu, weights] = await Promise.all([
      pagedRows(
        supabase,
        "wellness_checkup_history",
        participantIds,
        "checkup_date",
      ),
      pagedRows(
        supabase,
        "wellness_mini_mcu_logs",
        participantIds,
        "exam_date",
      ),
      pagedRows(
        supabase,
        "wellness_weight_logs",
        participantIds,
        "log_date",
      ),
    ]);

    // WELLNESS_ADMIN_MONITORING_EXPORT_HEALTH_HISTORY_V2_BULK_SHEET
    // Critical timeout fix: read Google Sheet NAKES ONCE for the whole export,
    // then let the existing canonical resolver filter rows by participant ID/KODE.
    // V1 performed one external Sheet request per participant, which could cause
    // Vercel HTTP 504 for large cohorts/ranges.
    let bulkNakesSheet: any = {
      ok: false,
      rows: [],
      message: "",
    };
    try {
      bulkNakesSheet = await fetchWellnessGoogleSheetRows({
        limit: 12000, participantIds,
      });
    } catch (error: any) {
      bulkNakesSheet = {
        ok: false,
        rows: [],
        message:
          error?.message || "Google Sheet NAKES tidak dapat dibaca saat export.",
      };
    }

    const bulkNakesRows = Array.isArray(bulkNakesSheet?.rows)
      ? bulkNakesSheet.rows
      : [];

    const checkupsByParticipant = new Map<number, any[]>();
    const miniMcuByParticipant = new Map<number, any[]>();
    const weightsByParticipant = new Map<number, any[]>();

    for (const row of checkups) {
      const id = num(row?.participant_id);
      const list = checkupsByParticipant.get(id) || [];
      list.push(row);
      checkupsByParticipant.set(id, list);
    }
    for (const row of miniMcu) {
      const id = num(row?.participant_id);
      const list = miniMcuByParticipant.get(id) || [];
      list.push(row);
      miniMcuByParticipant.set(id, list);
    }
    for (const row of weights) {
      const id = num(row?.participant_id);
      const list = weightsByParticipant.get(id) || [];
      list.push(row);
      weightsByParticipant.set(id, list);
    }

    const clinicalByParticipant = new Map<number, any[]>();

    for (const participant of participants) {
      const id = num(participant?.id);
      const clinical = resolveCanonicalClinicalHistory({
        participant,
        databaseRows: [
          ...(checkupsByParticipant.get(id) || []),
          ...(miniMcuByParticipant.get(id) || []),
          ...(weightsByParticipant.get(id) || []),
        ],
        sheetRows: bulkNakesRows,
      });
      clinicalByParticipant.set(id, clinical || []);
    }

    const workbook = XLSX.utils.book_new();
    workbook.Props = {
      Title: "Harmony Health Wellness Monitoring Export",
      Subject: `Monitoring ${from} - ${to}`,
      Author: clean(user.name || user.full_name || user.username || "Admin"),
      Company: "inHARMONY",
      CreatedDate: new Date(),
    };

    const monitorHeaders = [
      "Member",
      "Kode",
      "Perusahaan",
      "Group",
      "Tanggal",
      "Hari",
      "Target Kalori Makanan",
      "Nutrisi Input",
      "Nutrisi kkal",
      "Workout kkal",
      "Target Workout kkal",
      "Steps",
      "Target Steps",
      "BB Terakhir (kg)",
      "TB (cm)",
      "BMI Terakhir",
      "Tanggal Cek Terakhir",
      "Visit Label Terakhir",
      "Point Harian",
      "PASS",
      "Status",
      "Alasan",
      "Streak Saat Ini",
      "Streak Terpanjang",
      "PASS Periode",
      "Hari Periode",
      "Avg Nutrisi kkal",
      "Avg Workout kkal",
      "Avg Steps",
      "Point Periode",
      "Avg Point",
      "Fitness Source",
    ];

    const monitoringRows = (monitoring.participants || []).flatMap((item: any) => {
      const id = num(item?.id);
      const history = clinicalByParticipant.get(id) || [];
      const latestClinical = [...history].at(-1) || null;
      const latestWeight = latestWith(history, "weight_kg");
      const latestHeight = latestWith(history, "height_cm");
      const latestBmi = latestWith(history, "bmi");
      const periodDays = num(monitoring?.period?.days) || (item?.days || []).length;

      return (item?.days || []).map((day: any) => [
        safeText(item?.name),
        safeText(item?.code),
        safeText(item?.company_name),
        safeText(item?.group_name),
        safeText(day?.date),
        safeText(day?.label),
        num(item?.target?.nutrition),
        num(day?.nutrition_count),
        num(day?.nutrition_calories),
        num(day?.workout_calories),
        num(day?.workout_target_calories),
        num(day?.steps),
        num(item?.target?.steps),
        latestWeight ? num(latestWeight?.weight_kg) : "",
        latestHeight ? num(latestHeight?.height_cm) : "",
        latestBmi ? num(latestBmi?.bmi) : "",
        safeText(latestClinical?.checkup_date),
        safeText(latestClinical?.visit_label || latestClinical?.history_type),
        num(day?.points),
        day?.success ? "PASS" : "FAIL",
        safeText(day?.status?.label),
        safeText(day?.status?.reason),
        num(item?.streak?.current_streak),
        num(item?.streak?.longest_streak),
        num(item?.weekly?.success_days),
        periodDays,
        num(item?.weekly?.average_nutrition_calories),
        num(item?.weekly?.average_workout_calories),
        num(item?.weekly?.average_steps),
        num(item?.weekly?.total_points),
        num(item?.weekly?.average_points),
        safeText(item?.fitness_source),
      ]);
    });

    XLSX.utils.book_append_sheet(
      workbook,
      makeSheet(
        monitorHeaders,
        monitoringRows,
        [
          28, 16, 28, 24, 14, 10, 22, 14, 14, 14, 20, 14, 16, 16, 14, 16,
          20, 26, 14, 10, 18, 46, 16, 18, 16, 14, 18, 18, 16, 16, 14, 18,
        ],
      ),
      "Monitoring",
    );

    const historyHeaders = [
      "Member",
      "Kode",
      "Perusahaan",
      "Group",
      "Tanggal Pemeriksaan",
      "Dalam Range Monitoring",
      "Visit Label",
      "Jenis History",
      "BB (kg)",
      "TB (cm)",
      "BMI",
      "Lingkar Perut (cm)",
      "Sistolik",
      "Diastolik",
      "Nadi",
      "HbA1c (%)",
      "Gula Darah",
      "Source",
    ];

    const participantMeta = new Map(
      (monitoring.participants || []).map((item: any) => [num(item?.id), item]),
    );

    const historyRows: any[][] = [];
    for (const participant of participants) {
      const id = num(participant?.id);
      const meta: any = participantMeta.get(id) || {};
      const rows = clinicalByParticipant.get(id) || [];
      for (const row of rows) {
        const date = clean(row?.checkup_date);
        historyRows.push([
          safeText(meta?.name || nameOf(participant)),
          safeText(meta?.code || codeOf(participant)),
          safeText(meta?.company_name || companyMap.get(num(participant?.wellness_company_id || participant?.company_id))),
          safeText(meta?.group_name || canonicalParticipantGroupName(participant, groupMap)),
          safeText(date),
          date && date >= from && date <= to ? "Ya" : "Tidak",
          safeText(row?.visit_label),
          safeText(row?.history_type),
          row?.weight_kg ?? "",
          row?.height_cm ?? "",
          row?.bmi ?? "",
          row?.waist_cm ?? "",
          row?.systolic ?? "",
          row?.diastolic ?? "",
          row?.pulse ?? "",
          row?.hba1c_percent ?? "",
          row?.glucose_value ?? "",
          safeText(sourceOf(row)),
        ]);
      }
    }

    XLSX.utils.book_append_sheet(
      workbook,
      makeSheet(
        historyHeaders,
        historyRows,
        [28, 16, 28, 24, 20, 22, 28, 22, 14, 14, 12, 20, 12, 12, 12, 14, 16, 28],
      ),
      "Health History",
    );

    const infoRows = [
      ["Tanggal Mulai", from],
      ["Tanggal Akhir", to],
      ["Hari Periode", days],
      ["Peserta sesuai filter", participants.length],
      ["Monitoring rows", monitoringRows.length],
      ["Health history rows", historyRows.length],
      ["Google Sheet NAKES bulk read", bulkNakesSheet?.ok ? "Berhasil" : "Fallback ke database"],
      ["Google Sheet NAKES rows dibaca", bulkNakesRows.length],
      ["Google Sheet NAKES message", clean(bulkNakesSheet?.message)],
      [
        "Catatan",
        "Sheet Monitoring mengikuti range aktif. Sheet Health History memuat seluruh riwayat canonical peserta terfilter dan menandai apakah tanggalnya berada dalam range Monitoring.",
      ],
      [
        "Sumber Clinical",
        "Canonical Clinical History: database checkup/mini MCU/weight + satu bulk read NAKES Google Sheet bila tersedia.",
      ],
    ];

    XLSX.utils.book_append_sheet(
      workbook,
      makeSheet(["Informasi", "Nilai"], infoRows, [34, 100]),
      "Export Info",
    );

    const output = XLSX.write(workbook, {
      type: "buffer",
      bookType: "xlsx",
      compression: true,
    });

    const fileName = `Wellness_Monitoring_${from}_${to}.xlsx`;
    return new NextResponse(output, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      {
        ok: false,
        message: error?.message || "Export Monitoring gagal.",
      },
      { status: 500 },
    );
  }
}
