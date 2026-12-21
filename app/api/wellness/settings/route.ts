import { adminNutritionSheet } from "@/lib/wellness/companyNutritionRoute";
import { NextRequest } from "next/server";
import { isWellnessCompanyActive, isWellnessCompanyExplicitlyInactive } from "@/lib/wellness/companyVisibility";
import crypto from "crypto";
import { publicSheetSetupConfig, verifyCompanySheet, probeVerifiedCompanySheet, SheetSetupError, parseCompanySpreadsheetLink, sheetSetupConfig, isProtectedLegacyCompany } from "@/lib/wellness/companySheetSetup";
import { registrationDomains, validCorporateDomain } from "@/lib/wellness/domainRegistration";
import { fail, ok } from "@/lib/server/response";
import { getSessionUser } from "@/lib/server/session";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import { canManageWellness } from "@/lib/wellness/auth";
import { canCreateWellnessCompany, normalizeCompanyName, validCompanyName, validateCompanyScope } from "@/lib/wellness/companyOnboarding";

// WELLNESS_SETTINGS_PARAMETER_V350_API
// WELLNESS_SETTINGS_COACH_DROPDOWN_V121

const MAIN_PARAMETERS = [
  { parameter_key: "nutrition", label: "Nutrisi", frequency: "Harian", filled_by: "Peserta", sort_order: 10 },
  { parameter_key: "height_weight", label: "TB & BB", frequency: "Berkala", filled_by: "Peserta/Nakes", sort_order: 20 },
  { parameter_key: "workout", label: "Workout", frequency: "Harian", filled_by: "Peserta", sort_order: 30 },
  { parameter_key: "mini_mcu", label: "Mini MCU", frequency: "Berkala", filled_by: "Nakes", sort_order: 40 },
];

const MINI_MCU_PARAMETERS = [
  { parameter_key: "weight_kg", label: "Berat Badan", unit: "kg", sort_order: 10 },
  { parameter_key: "bmi", label: "BMI", unit: "kg/m2", sort_order: 20 },
  { parameter_key: "waist_cm", label: "Lingkar Perut", unit: "cm", sort_order: 30 },
  { parameter_key: "blood_pressure", label: "Tekanan Darah", unit: "mmHg", sort_order: 40 },
  { parameter_key: "glucose", label: "Gula Darah", unit: "mg/dL", sort_order: 50 },
  { parameter_key: "hba1c", label: "HbA1c", unit: "%", sort_order: 60 },
  { parameter_key: "lipid", label: "Profil Lipid", unit: "mg/dL", sort_order: 70 },
  { parameter_key: "uric_acid", label: "Asam Urat", unit: "mg/dL", sort_order: 80 },
  { parameter_key: "notes", label: "Catatan Nakes", unit: "", sort_order: 90 },
];

function clean(value: any) {
  return String(value ?? "").trim();
}

function toNumber(value: any) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function isEnabled(value: any) {
  return value === true || value === 1 || value === "1" || value === "true";
}

// WELLNESS_OPTIONAL_COMPANY_COACH_V1
class InvalidCoachScopeId extends Error {}
function optionalId(value: unknown) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
    throw new InvalidCoachScopeId("ID perusahaan, kelompok, atau Coach tidak valid.");
  }
  return Number(raw);
}

function coachRpcError(error: any) {
  if (error.code === "23505") return fail("Nama kelompok, email, atau username sudah terdaftar. Tidak ada data yang diubah.", 409);
  if (error.code === "22023") return fail(error.message || "Perusahaan, kelompok, atau Coach tidak valid.", 400);
  if (error.code === "PGRST202" || error.code === "42883") return fail("Jalankan SQL wellness_optional_company_coach_v1.sql terlebih dahulu.", 503);
  console.error("WELLNESS_OPTIONAL_COMPANY_COACH_V1", error.code);
  return fail("Penyimpanan gagal. Transaksi dibatalkan, periksa struktur database Wellness.", 500);
}

async function getOrCreateGroupUnit(supabase: any, input: any) {
  const companyId = toNumber(input.companyId || input.company_id);
  const unitType = clean(input.unitType || input.unit_type || "kelompok") || "kelompok";
  const parentId = unitType === "group" ? toNumber(input.parentId || input.parent_id) : null;
  const name = clean(input.name);
  const coachName = clean(input.coachName || input.coach_name);
  if (!companyId) throw new Error("Pilih perusahaan terlebih dahulu.");
  if (!name) throw new Error("Nama kelompok/group wajib diisi.");
  if (unitType === "group" && !parentId) throw new Error("Pilih kelompok induk terlebih dahulu.");
  const scopeError = await validateCompanyScope(supabase, companyId, unitType === "group" ? parentId : null);
  if (scopeError) throw new Error(scopeError);

  let query = supabase
    .from("wellness_group_units")
    .select("*")
    .eq("company_id", companyId)
    .eq("unit_type", unitType)
    .eq("name", name);

  query = parentId ? query.eq("parent_id", parentId) : query.is("parent_id", null);
  const { data: existing, error: selectError } = await query.maybeSingle();
  if (selectError) throw selectError;

  if (existing?.id) {
    const { data, error } = await supabase
      .from("wellness_group_units")
      .update({ coach_name: coachName || existing.coach_name || null, updated_at: new Date().toISOString() })
      .eq("id", existing.id)
      .select("*")
      .single();
    if (error) throw error;
    return data;
  }

  const { data, error } = await supabase
    .from("wellness_group_units")
    .insert({
      company_id: companyId,
      parent_id: parentId,
      unit_type: unitType,
      name,
      coach_name: coachName || null,
      is_active: 1,
    })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

async function saveProgramParameters(supabase: any, companyId: number, parameters: any[] = [], miniMcuParameters: any[] = []) {
  const parameterMap = new Map(parameters.map((item: any) => [clean(item.parameter_key || item.key), item]));
  const miniMap = new Map(miniMcuParameters.map((item: any) => [clean(item.parameter_key || item.key), item]));

  for (const item of MAIN_PARAMETERS) {
    const selected = parameterMap.get(item.parameter_key);
    const enabled = selected ? isEnabled((selected as any).is_enabled ?? (selected as any).enabled) : item.parameter_key !== "mini_mcu";
    const { error } = await supabase.from("wellness_program_parameters").upsert({
      company_id: companyId,
      parameter_key: item.parameter_key,
      label: item.label,
      frequency: item.frequency,
      filled_by: item.filled_by,
      is_enabled: enabled ? 1 : 0,
      sort_order: item.sort_order,
      updated_at: new Date().toISOString(),
    }, { onConflict: "company_id,parameter_key" });
    if (error) throw error;
  }

  for (const item of MINI_MCU_PARAMETERS) {
    const selected = miniMap.get(item.parameter_key);
    const enabled = selected ? isEnabled((selected as any).is_enabled ?? (selected as any).enabled) : ["weight_kg", "bmi", "waist_cm", "blood_pressure", "glucose", "hba1c", "notes"].includes(item.parameter_key);
    const { error } = await supabase.from("wellness_mini_mcu_parameters").upsert({
      company_id: companyId,
      parameter_key: item.parameter_key,
      label: item.label,
      unit: item.unit,
      is_enabled: enabled ? 1 : 0,
      sort_order: item.sort_order,
      updated_at: new Date().toISOString(),
    }, { onConflict: "company_id,parameter_key" });
    if (error) throw error;
  }
}

export async function GET(req: NextRequest) {
  const user = getSessionUser(req);
  if (!user) return fail("Unauthorized", 401);
  if (!canManageWellness(user)) return fail("Akses ditolak.", 403);

  try {
    const supabase = getSupabaseAdmin();
    const setupAdmin = canCreateWellnessCompany(user.role);
    const [
      companiesRes,
      groupsRes,
      parametersRes,
      miniMcuRes,
      coachesRes,
      registrationRes,
      sheetConnectionsRes,
      sheetDraftsRes,
    ] = await Promise.all([
      supabase
        .from("wellness_companies")
        .select("*")
        .order("name", { ascending: true }),

      supabase
        .from("wellness_group_units")
        .select("*")
        .order("unit_type", { ascending: true })
        .order("name", { ascending: true }),

      supabase
        .from("wellness_program_parameters")
        .select("*")
        .order("sort_order", { ascending: true }),

      supabase
        .from("wellness_mini_mcu_parameters")
        .select("*")
        .order("sort_order", { ascending: true }),

      supabase.rpc("wellness_company_coach_scope_v1"),
      supabase.rpc("wellness_read_registration_policies_v2", { p_company: null }),
      setupAdmin ? supabase.from("wellness_company_sheet_connections").select("company_id,spreadsheet_id,spreadsheet_title,tab_name,tab_exists,connection_state,verified_at") : Promise.resolve({data:[],error:null}),
      setupAdmin ? supabase.from("wellness_company_sheet_drafts").select("company_id,spreadsheet_id,updated_at") : Promise.resolve({data:[],error:null}),
    ]);

    if (companiesRes.error) throw companiesRes.error;
    if (groupsRes.error) throw groupsRes.error;
    if (parametersRes.error) throw parametersRes.error;
    if (miniMcuRes.error) throw miniMcuRes.error;
    // Keep read-only company/group settings available for import consumers even
    // if the new roster migration is unavailable. Fail closed for Coach choices.
    const coachScopeReady = !coachesRes.error && Array.isArray(coachesRes.data);
    if (!coachScopeReady) console.error("WELLNESS_COACH_SCOPE_UNAVAILABLE_V1", coachesRes.error?.code);
    const activeCoaches = coachScopeReady ? coachesRes.data : [];

    return ok({
      companies: companiesRes.data || [],
      groupUnits: groupsRes.data || [],
      programParameters: parametersRes.data || [],
      miniMcuParameters: miniMcuRes.data || [],
      coaches: activeCoaches,
      coachScopeReady,
      registrationPolicies: !registrationRes.error && Array.isArray(registrationRes.data) ? registrationRes.data : [],
      registrationReady: !registrationRes.error && Array.isArray(registrationRes.data),
      sheetSetupReady: setupAdmin && !sheetConnectionsRes.error,
      sheetSetupConfig: setupAdmin ? publicSheetSetupConfig() : null,
      sheetDraftReady: setupAdmin && !sheetDraftsRes.error,
      sheetDrafts: setupAdmin && !sheetDraftsRes.error ? sheetDraftsRes.data || [] : [],
      sheetConnections: setupAdmin && !sheetConnectionsRes.error ? sheetConnectionsRes.data || [] : [],
      canManageCoachAccounts: canCreateWellnessCompany(user.role),
      defaults: {
        mainParameters: MAIN_PARAMETERS,
        miniMcuParameters: MINI_MCU_PARAMETERS,
      },
    });
  } catch (error: any) {
    return fail(error?.message || "Gagal memuat setting Wellness. Jalankan sql/wellness_settings_v350.sql terlebih dahulu.", 500);
  }
}

export async function POST(req: NextRequest) {
  const user = getSessionUser(req);
  if (!user) return fail("Unauthorized", 401);
  if (!canManageWellness(user)) return fail("Akses ditolak.", 403);

  try {
    const body = await req.json();
    const action = clean(body.action);
    const supabase = getSupabaseAdmin();

    // WELLNESS_COMPANY_PORTAL_VISIBILITY_V3. Explicit admin action, one row only.
    if (action === "activate_company_portal") {
      if (!canCreateWellnessCompany(user.role)) return fail("Hanya Administrator yang dapat mengaktifkan perusahaan.", 403);
      const companyId = optionalId(body.companyId);
      const expectedName = typeof body.expectedName === "string" ? body.expectedName : "";
      if (!companyId || !expectedName.trim()) return fail("Pilih perusahaan yang valid.", 400);
      const { data: target, error: targetError } = await supabase
        .from("wellness_companies").select("id,name,is_active").eq("id", companyId).maybeSingle();
      if (targetError) return fail("Gagal memeriksa status master.", 503);
      if (!target || target.name !== expectedName) return fail("Identitas perusahaan berubah atau tidak ditemukan. Refresh Settings.", 409);
      if (isWellnessCompanyActive(target.is_active)) return ok({ company: target, changed: false });
      if (isProtectedLegacyCompany(target.name)) return fail("Perusahaan Guntner dilindungi; lakukan audit terpisah.", 409);
      if (!isWellnessCompanyExplicitlyInactive(target.is_active)) return fail("Status master tidak sesuai skema 0/1. Perlu pemeriksaan database.", 409);
      // Compare-and-set on the exact ID/name/status. No insert, no group/participant changes.
      const { data: company, error } = await supabase.from("wellness_companies")
        .update({ is_active: 1 }).eq("id", companyId).eq("name", expectedName).eq("is_active", 0)
        .select("id,name,is_active").maybeSingle();
      if (error) return fail("Aktivasi gagal. Periksa akses database.", 503);
      if (!company || Number(company.id) !== companyId || !isWellnessCompanyActive(company.is_active))
        return fail("Status belum terkonfirmasi atau telah berubah. Refresh Settings.", 409);
      return ok({ company, changed: true });
    }

    // WELLNESS_COMPANY_SHEET_DRAFT_V2 — save URL metadata only, no Google access.
    if (action === "save_company_sheet_draft") {
      if (!canCreateWellnessCompany(user.role)) return fail("Hanya Administrator yang dapat mengatur integrasi Google Sheets.", 403);
      const companyId = optionalId(body.companyId);
      const spreadsheetId = parseCompanySpreadsheetLink(body.spreadsheetUrl);
      if (!companyId || !spreadsheetId) return fail("Masukkan perusahaan dan link Google Sheets yang valid.", 400);
      const config = sheetSetupConfig();
      const { data, error } = await supabase.rpc("wellness_save_company_sheet_draft_v2", {
        p_company: companyId, p_spreadsheet: spreadsheetId,
        p_legacy_company: config.legacyCompanyId, p_legacy_spreadsheet: config.legacySpreadsheetId,
      });
      if (error) {
        if (error.code === "23505") return fail("Sheet sudah dipilih oleh perusahaan lain.", 409);
        if (error.code === "22023") return fail("Perusahaan tidak valid atau integrasi legacy dilindungi.", 400);
        console.error("WELLNESS_COMPANY_SHEET_DRAFT_V2", error.code);
        return fail("Draft belum tersimpan. Periksa SQL konfigurasi draft.", 503);
      }
      if (String(data?.company_id) !== String(companyId) || data?.spreadsheet_id !== spreadsheetId)
        return fail("Status draft belum terkonfirmasi. Refresh halaman.", 502);
      return ok({ draft: data });
    }

    // WELLNESS_COMPANY_SHEET_SETUP_V1 - metadata only; never route submissions.
    // WELLNESS_COMPANY_SHEET_ROUTING_PROBE_V1 — administrator-only synthetic probe.
    if (action === "test_company_sheet_routing") {
      if (!canCreateWellnessCompany(user.role)) return fail("Hanya Administrator dapat menguji routing.", 403);
      if (req.headers.get("origin") !== req.nextUrl.origin) return fail("Permintaan harus berasal dari portal administrator.", 403);
      const companyId = optionalId(body.companyId);
      if (!companyId) return fail("Pilih perusahaan yang valid.", 400);
      try {
        const config = sheetSetupConfig();
        if (!config.ready || !config.legacyCompanyId || !config.legacySpreadsheetId) return fail("Pengaman legacy atau konfigurasi Google belum siap.", 503);
        if (companyId === config.legacyCompanyId) return fail("Integrasi Guntner dilindungi.", 400);
        const [legacy, target, connection, draft] = await Promise.all([
          supabase.from("wellness_companies").select("id,name").eq("id", config.legacyCompanyId).maybeSingle(),
          supabase.from("wellness_companies").select("id,name,is_active").eq("id", companyId).maybeSingle(),
          supabase.from("wellness_company_sheet_connections").select("company_id,spreadsheet_id,tab_name,tab_exists,connection_state").eq("company_id", companyId).maybeSingle(),
          supabase.from("wellness_company_sheet_drafts").select("company_id,spreadsheet_id").eq("company_id", companyId).maybeSingle(),
        ]);
        if ([legacy, target, connection, draft].some(result => result.error)) return fail("Konfigurasi database belum terkonfirmasi.", 503);
        if (!legacy.data || !isProtectedLegacyCompany(legacy.data.name) || !target.data ||
            isProtectedLegacyCompany(target.data.name) || !isEnabled(target.data.is_active)) return fail("Master perusahaan atau pengaman Guntner tidak sesuai.", 400);
        const id = connection.data?.spreadsheet_id;
        if (!id || id === config.legacySpreadsheetId || draft.data?.spreadsheet_id !== id ||
            connection.data?.tab_name !== "Form Responses" || connection.data?.tab_exists !== true ||
            connection.data?.connection_state !== "verified_setup_only") return fail("Simpan dan verifikasi link perusahaan terlebih dahulu.", 409);
        const [otherConnection, otherDraft] = await Promise.all([
          supabase.from("wellness_company_sheet_connections").select("company_id").eq("spreadsheet_id", id).neq("company_id", companyId).limit(1),
          supabase.from("wellness_company_sheet_drafts").select("company_id").eq("spreadsheet_id", id).neq("company_id", companyId).limit(1),
        ]);
        if (otherConnection.error || otherDraft.error) return fail("Eksklusivitas tujuan belum dapat diperiksa.", 503);
        if (otherConnection.data?.length || otherDraft.data?.length) return fail("Spreadsheet dipakai perusahaan lain.", 409);
        const probe = await probeVerifiedCompanySheet(companyId, String(id));
        return ok({ probe });
      } catch (error: unknown) {
        if (error instanceof SheetSetupError) return fail(error.message, error.status);
        return fail("Uji Google Sheets gagal atau melewati batas waktu. Periksa tab dummy sebelum mengulang.", 503);
      }
    }

    if(action==="company_nutrition_admin"){
      if(!canCreateWellnessCompany(user.role))return fail("Hanya Administrator dapat mengatur routing nutrisi.",403);
      if(req.headers.get("origin")!==req.nextUrl.origin)return fail("Permintaan harus berasal dari portal administrator.",403);
      const companyId=optionalId(body.companyId);
      if(!companyId)return fail("Pilih perusahaan yang valid.",400);
      try{return ok({nutritionRoute:await adminNutritionSheet(supabase,companyId,clean(body.mode),clean(body.confirmation),clean(body.expectedSheetId))});}
      catch(error:unknown){if(error instanceof SheetSetupError)return fail(error.message,error.status);return fail("Operasi routing belum terkonfirmasi. Jangan ulangi sebelum memeriksa status.",503);}
    }

    if (action === "verify_company_sheet_setup") {
      if (!canCreateWellnessCompany(user.role)) return fail("Hanya Administrator yang dapat mengatur integrasi Google Sheets.", 403);
      const companyId = optionalId(body.companyId);
      if (!companyId) return fail("Pilih perusahaan yang valid.", 400);
      try {
        const scopeError = await validateCompanyScope(supabase, companyId);
        if (scopeError) return fail(scopeError, 400);
        const config = sheetSetupConfig();
        if (!config.ready || !config.legacyCompanyId) return fail("Environment Google Sheets belum lengkap.", 503);
        const { data: legacy, error: legacyError } = await supabase.from("wellness_companies").select("id,name").eq("id",config.legacyCompanyId).maybeSingle();
        const { data: target, error: targetError } = await supabase.from("wellness_companies").select("id,name").eq("id",companyId).maybeSingle();
        if (legacyError || targetError || !legacy || !isProtectedLegacyCompany(legacy.name) || !target)
          return fail("ID perusahaan legacy belum sesuai dengan master Guntner.", 503);
        if (isProtectedLegacyCompany(target.name)) return fail("Integrasi Guntner dilindungi.", 400);
        const verified = await verifyCompanySheet(companyId, body.spreadsheetUrl);
        const { data, error } = await supabase.rpc("wellness_save_company_sheet_setup_v1", {
          p_company: companyId, p_spreadsheet: verified.id, p_title: verified.title,
          p_tab_exists: verified.tabExists, p_legacy_company: verified.legacyCompanyId,
          p_legacy_spreadsheet: verified.legacySpreadsheetId,
        });
        if (error) {
          if (error.code === "23505") return fail("Sheet sudah digunakan oleh perusahaan lain. Pilih Sheet terpisah.", 409);
          if (error.code === "22023") return fail("Perusahaan atau integrasi legacy tidak valid.", 400);
          console.error("WELLNESS_COMPANY_SHEET_SETUP_V1", error.code);
          return fail("Konfigurasi belum tersimpan. Periksa SQL dan akses database.", 503);
        }
        if (String(data?.company_id) !== String(companyId) || data?.spreadsheet_id !== verified.id)
          return fail("Status konfigurasi belum terkonfirmasi. Refresh halaman.", 502);
        return ok({ connection: data });
      } catch(error: unknown) {
        if (error instanceof SheetSetupError) return fail(error.message, error.status);
        return fail("Pemeriksaan Google Sheets gagal. Periksa koneksi dan konfigurasi server.", 503);
      }
    }

    // WELLNESS_GROUP_STRUCTURE_MANAGE_V1 — admin-only, exact company/unit/old-name scope.
    if (action === "rename_group_unit" || action === "delete_group_unit") {
      if (!canCreateWellnessCompany(user.role)) return fail("Hanya Administrator yang dapat mengubah struktur kelompok/group.", 403);
      const companyId = optionalId(body.companyId);
      const unitId = optionalId(body.unitId);
      const unitType = clean(body.unitType);
      const expectedName = typeof body.expectedName === "string" ? body.expectedName : null;
      const rename = action === "rename_group_unit";
      const name = rename ? normalizeCompanyName(body.name) : null;
      if (!companyId || !unitId || !["kelompok", "group"].includes(unitType) || expectedName === null ||
          (rename && (!name || name.length > 160 || /[\x00-\x1f\x7f]/.test(name)))) {
        return fail("Data kelompok/group tidak valid. Refresh halaman dan coba lagi.", 400);
      }
      const { data, error } = await supabase.rpc("wellness_manage_group_structure_v1", {
        p_company_id: companyId, p_unit_id: unitId, p_action: rename ? "rename" : "delete",
        p_unit_type: unitType, p_expected_name: expectedName, p_new_name: name,
      });
      if (error) {
        if (["23503", "23505"].includes(error.code)) return fail(error.message || "Struktur masih digunakan atau nama duplikat.", 409);
        if (error.code === "22023") return fail(error.message || "Struktur tidak valid.", 400);
        if (["55P03","40P01","57014"].includes(error.code)) return fail("Database sedang digunakan untuk operasi lain. Coba lagi setelah proses selesai; tidak ada perubahan.", 409);
        if (["PGRST202","42883"].includes(error.code)) return fail("Fitur edit/hapus belum aktif. Administrator perlu menjalankan SQL struktur Wellness.", 503);
        console.error("WELLNESS_GROUP_STRUCTURE_MANAGE_V1", error.code);
        return fail("Perubahan dibatalkan. Hubungi Administrator untuk audit struktur dan izin database.", 500);
      }
      if (rename ? String(data?.groupUnit?.id) !== String(unitId) : String(data?.deletedId) !== String(unitId)) {
        return fail("Status perubahan belum terkonfirmasi. Refresh halaman sebelum mencoba lagi.", 502);
      }
      return ok(data);
    }

    if (action === "save_registration_policy") {
      if (!canCreateWellnessCompany(user.role)) return fail("Hanya Administrator yang dapat mengatur pendaftaran.", 403);
      const companyId = optionalId(body.companyId);
      const mode = clean(body.mode);
      const domains = registrationDomains(body.domains);
      const kelompok = mode === "open_domain" ? optionalId(body.kelompokId) : null;
      const group = mode === "open_domain" ? optionalId(body.groupUnitId) : null;
      if (!companyId || !["open_domain", "import_only"].includes(mode)) return fail("Pilih perusahaan dan mode pendaftaran.", 400);
      if (mode === "open_domain" && (!kelompok || !domains.length || domains.length > 10 || !domains.every(validCorporateDomain))) {
        return fail("Isi 1–10 domain email perusahaan (bukan Gmail/email publik) dan pilih kelompok tujuan.", 400);
      }
      const { data, error } = await supabase.rpc("wellness_set_registration_policy_v1", {
        p_company: companyId, p_mode: mode, p_domains: mode === "open_domain" ? domains : [],
        p_kelompok: kelompok, p_group: group,
      });
      if (error) {
        if (error.code === "22023") return fail(error.message || "Setting pendaftaran tidak valid.", 400);
        console.error("WELLNESS_REGISTRATION_POLICY_V1", error.code);
        return fail("Setting pendaftaran belum dapat disimpan. Periksa SQL dan akses database.", 503);
      }
      // Confirm the committed policy through the same fresh RPC used by the settings reader.
      const fresh = await supabase.rpc("wellness_read_registration_policies_v2", {p_company:companyId});
      const saved = Array.isArray(fresh.data) && fresh.data.length === 1 ? fresh.data[0] : null;
      if (fresh.error || !saved || String(saved.company_id)!==String(companyId) || saved.mode!==mode ||
          String(saved.revision)!==String(data?.revision) ||
          JSON.stringify(saved.domains)!==JSON.stringify(mode==="open_domain" ? domains : []) ||
          String(saved.kelompok_id ?? "")!==String(kelompok ?? "") ||
          String(saved.group_unit_id ?? "")!==String(group ?? "")) {
        return fail("Perubahan belum terkonfirmasi. Muat ulang setting sebelum mencoba lagi.",502);
      }
      return ok({ policy: saved });
    }

    if (action === "save_company") {
      if (!canCreateWellnessCompany(user.role)) return fail("Hanya Administrator yang dapat menambahkan perusahaan.", 403);
      const name = normalizeCompanyName(body.name || body.companyName);
      if (!validCompanyName(name)) return fail("Nama perusahaan wajib diisi (2–160 karakter).", 400);

      // The RPC inserts the new company and both canonical parameter sets in ONE transaction.
      // No upsert/reset of existing company settings. No copying participants or historical data.
      const { data: company, error } = await supabase.rpc("wellness_create_company_onboarding_v1", {
        p_name: name,
        p_main_parameters: MAIN_PARAMETERS,
        p_mini_parameters: MINI_MCU_PARAMETERS,
      });
      if (error) {
        if (error.code === "23505") return fail("Nama perusahaan sudah terdaftar. Pilih perusahaan yang ada di Setting Wellness; tidak ada data yang diubah.", 409);
        if (error.code === "PGRST202" || error.code === "42883") return fail("Setup onboarding belum aktif. Administrator perlu menjalankan SQL wellness_create_company_onboarding_v1.sql.", 503);
        console.error("WELLNESS_COMPANY_ONBOARDING_V1", error.code);
        return fail("Perusahaan gagal dibuat. Transaksi dibatalkan; periksa koneksi dan schema Wellness.", 500);
      }
      if (!company?.id) return fail("Status pembuatan belum terkonfirmasi. Refresh daftar perusahaan sebelum mencoba ulang.", 502);
      return ok({ company });
    }

    if (action === "add_company_coach") {
      if (!canCreateWellnessCompany(user.role)) return fail("Hanya Administrator yang dapat membuat akun Coach.", 403);
      const companyId = optionalId(body.companyId);
      const name = clean(body.name).replace(/\s+/g, " ");
      const email = clean(body.email).toLowerCase();
      const username = clean(body.username).toLowerCase();
      if (!companyId || name.length < 2 || name.length > 160 || email.length > 254 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^[a-z0-9._-]{3,40}$/.test(username)) {
        return fail("Isi perusahaan, nama, email valid, dan username (3–40 karakter huruf kecil/angka/._-).", 400);
      }
      const { data: coach, error } = await supabase.rpc("wellness_create_company_coach_v1", {
        p_company_id: companyId, p_name: name, p_email: email, p_username: username,
        p_access_code: crypto.randomBytes(6).toString("hex").toUpperCase(),
      });
      if (error) return coachRpcError(error);
      if (!coach?.id) return fail("Akun belum terkonfirmasi. Refresh daftar Coach sebelum mencoba lagi.", 502);
      return ok({ coach });
    }

    if (action === "add_kelompok" || action === "assign_kelompok_coach") {
      const isAssignment = action === "assign_kelompok_coach";
      if (isAssignment && !canCreateWellnessCompany(user.role)) {
        return fail("Hanya Administrator yang dapat mengubah penugasan Coach.", 403);
      }
      const companyId = optionalId(body.companyId ?? body.company_id);
      const coachUserId = optionalId(body.coachUserId ?? body.coach_user_id);
      const kelompokId = isAssignment ? optionalId(body.kelompokId) : null;
      const name = clean(body.name);
      if (!companyId || (isAssignment ? !kelompokId || !coachUserId : !name || name.length > 160)) {
        return fail("Perusahaan dan kelompok wajib valid. Coach opsional untuk kelompok baru.", 400);
      }
      // RPC checks company association and writes group + assignment atomically.
      // A blank Coach never resets any existing assignment.
      const { data, error } = await supabase.rpc("wellness_save_kelompok_optional_coach_v1", {
        p_company_id: companyId, p_name: name, p_coach_user_id: coachUserId,
        p_kelompok_id: kelompokId,
      });
      if (error) return coachRpcError(error);
      if (!data?.groupUnit?.id) return fail("Kelompok belum terkonfirmasi. Refresh daftar sebelum mencoba lagi.", 502);
      return ok(data);
    }

    if (action === "add_group") {
      const groupUnit = await getOrCreateGroupUnit(supabase, { ...body, unitType: "group" });
      return ok({ groupUnit });
    }

    if (action === "save_parameters") {
      const companyId = toNumber(body.companyId || body.company_id);
      if (!companyId) return fail("Pilih perusahaan terlebih dahulu.");
      const scopeError = await validateCompanyScope(supabase, companyId);
      if (scopeError) return fail(scopeError, 400);
      await saveProgramParameters(supabase, companyId, body.parameters || [], body.miniMcuParameters || []);
      return ok({ saved: true });
    }

    return fail("Action setting Wellness tidak dikenal.");
  } catch (error: any) {
    if (error instanceof InvalidCoachScopeId) return fail(error.message, 400);
    return fail(error?.message || "Gagal menyimpan setting Wellness. Jalankan sql/wellness_settings_v350.sql terlebih dahulu.", 500);
  }
}
