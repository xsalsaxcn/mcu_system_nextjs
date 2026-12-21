"use client";

import { useEffect, useMemo, useState } from "react";
import AuthGate from "@/components/AuthGate";
import { isWellnessCompanyActive, isWellnessCompanyExplicitlyInactive, isListedWellnessCompany, WELLNESS_COMPANY_LIST_URL } from "@/lib/wellness/companyVisibility";

// WELLNESS_SETTINGS_PARAMETER_V350_PAGE
// WELLNESS_SETTINGS_COACH_DROPDOWN_V121

type ParameterDraft = {
  parameter_key: string;
  label: string;
  frequency?: string;
  filled_by?: string;
  unit?: string;
  is_enabled?: number | boolean;
  sort_order?: number;
};

const FALLBACK_MAIN_PARAMETERS: ParameterDraft[] = [
  { parameter_key: "nutrition", label: "Nutrisi", frequency: "Harian", filled_by: "Peserta", is_enabled: true },
  { parameter_key: "height_weight", label: "TB & BB", frequency: "Berkala", filled_by: "Peserta/Nakes", is_enabled: true },
  { parameter_key: "workout", label: "Workout", frequency: "Harian", filled_by: "Peserta", is_enabled: true },
  { parameter_key: "mini_mcu", label: "Mini MCU", frequency: "Berkala", filled_by: "Nakes", is_enabled: true },
];

const FALLBACK_MINI_MCU_PARAMETERS: ParameterDraft[] = [
  { parameter_key: "weight_kg", label: "Berat Badan", unit: "kg", is_enabled: true },
  { parameter_key: "bmi", label: "BMI", unit: "kg/m2", is_enabled: true },
  { parameter_key: "waist_cm", label: "Lingkar Perut", unit: "cm", is_enabled: true },
  { parameter_key: "blood_pressure", label: "Tekanan Darah", unit: "mmHg", is_enabled: true },
  { parameter_key: "glucose", label: "Gula Darah", unit: "mg/dL", is_enabled: true },
  { parameter_key: "hba1c", label: "HbA1c", unit: "%", is_enabled: true },
  { parameter_key: "lipid", label: "Profil Lipid", unit: "mg/dL", is_enabled: false },
  { parameter_key: "uric_acid", label: "Asam Urat", unit: "mg/dL", is_enabled: false },
  { parameter_key: "notes", label: "Catatan Nakes", unit: "", is_enabled: true },
];

function enabled(value: any) {
  return value === true || value === 1 || value === "1" || value === "true";
}

export default function WellnessSettingsPage() {
  return <AuthGate>{() => <WellnessSettings />}</AuthGate>;
}

function WellnessSettings() {
  const [companies, setCompanies] = useState<any[]>([]);
  const [groupUnits, setGroupUnits] = useState<any[]>([]);
  const [registrationPolicies, setRegistrationPolicies] = useState<any[]>([]);
  const [registrationReady, setRegistrationReady] = useState(false);
  const [sheetSetupReady, setSheetSetupReady] = useState(false);
  const [sheetSetupConfig, setSheetSetupConfig] = useState<any>(null);
  const [sheetConnections, setSheetConnections] = useState<any[]>([]);
  const [sheetDraftReady, setSheetDraftReady] = useState(false);
  const [sheetDrafts, setSheetDrafts] = useState<any[]>([]);
  const [coaches, setCoaches] = useState<any[]>([]);
  const [programParameters, setProgramParameters] = useState<any[]>([]);
  const [miniMcuParameters, setMiniMcuParameters] = useState<any[]>([]);
  const [defaultMain, setDefaultMain] = useState<ParameterDraft[]>(FALLBACK_MAIN_PARAMETERS);
  const [defaultMini, setDefaultMini] = useState<ParameterDraft[]>(FALLBACK_MINI_MCU_PARAMETERS);
  const [selectedCompanyId, setSelectedCompanyId] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [kelompokName, setKelompokName] = useState("");
  const [selectedCoachId, setSelectedCoachId] = useState("");
  const [canManageCoachAccounts, setCanManageCoachAccounts] = useState(false);
  const [coachScopeReady, setCoachScopeReady] = useState(false);
  const [showAddCoach, setShowAddCoach] = useState(false);
  const [newCoachName, setNewCoachName] = useState("");
  const [newCoachEmail, setNewCoachEmail] = useState("");
  const [newCoachUsername, setNewCoachUsername] = useState("");
  const [editingKelompokId, setEditingKelompokId] = useState("");
  const [groupName, setGroupName] = useState("");
  const [parentKelompokId, setParentKelompokId] = useState("");
  const [message, setMessage] = useState("Setting Wellness hanya menyimpan tabel wellness_* dan tidak menyentuh MCU/CAPASKA/Vaksinasi.");
  const [loading, setLoading] = useState(false);
  const [editingStructure, setEditingStructure] = useState<any>(null);
  const [structureName, setStructureName] = useState("");
  const [structureMessage, setStructureMessage] = useState("");

  async function load() {
    setLoading(true);
    try {
      const json = await fetch("/api/wellness/settings", { cache: "no-store" }).then((r) => r.json());
      if (!json.ok) {
        setMessage(json.message || "Gagal memuat setting Wellness.");
        return;
      }
      setCompanies(json.companies || []);
      setGroupUnits(json.groupUnits || []);
      setRegistrationPolicies(json.registrationPolicies || []);
      setRegistrationReady(Boolean(json.registrationReady));
      setSheetSetupReady(Boolean(json.sheetSetupReady));
      setSheetSetupConfig(json.sheetSetupConfig || null);
      setSheetConnections(json.sheetConnections || []);
      setSheetDraftReady(Boolean(json.sheetDraftReady));
      setSheetDrafts(json.sheetDrafts || []);
      setCoaches(json.coaches || []);
      setCanManageCoachAccounts(Boolean(json.canManageCoachAccounts));
      setCoachScopeReady(Boolean(json.coachScopeReady));
      setProgramParameters(json.programParameters || []);
      setMiniMcuParameters(json.miniMcuParameters || []);
      setDefaultMain(json.defaults?.mainParameters || FALLBACK_MAIN_PARAMETERS);
      setDefaultMini(json.defaults?.miniMcuParameters || FALLBACK_MINI_MCU_PARAMETERS);
      const requested = selectedCompanyId || new URLSearchParams(window.location.search).get("company_id") || "";
      const chosen = requested
        ? (json.companies || []).find((company: any) => String(company.id) === requested)
        : json.companies?.[0];
      setSelectedCompanyId(chosen ? String(chosen.id) : "");
      setMessage(requested && !chosen ? "Perusahaan yang diminta tidak ditemukan. Pilih perusahaan yang benar." : "Setting Wellness berhasil dimuat.");
    } catch (error: any) {
      setMessage(error?.message || "Gagal memuat setting Wellness.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  const selectedCompany = useMemo(() => companies.find((item) => String(item.id) === String(selectedCompanyId)), [companies, selectedCompanyId]);

  // Verify the actual public API, not just the inferred master status.
  const [portalRefresh, setPortalRefresh] = useState(0);
  const [portalList, setPortalList] = useState<{ key: string; state: string; listed: boolean; marker?: string; source?: string; mode?: string; domains?: string[] }>({ key: "", state: "loading", listed: false });
  const portalKey = selectedCompanyId + ":" + String(selectedCompany?.name ?? "") + ":" + String(selectedCompany?.is_active);
  useEffect(() => {
    if (!selectedCompanyId) return;
    let active = true;
    const controller = new AbortController();
    setPortalList({ key: portalKey, state: "loading", listed: false });
    const timer = window.setTimeout(() => controller.abort(), 12000);
    fetch(WELLNESS_COMPANY_LIST_URL, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const result = await response.json();
        if (!response.ok || !result.ok || !Array.isArray(result.companies)) throw new Error("list");
        if (active) setPortalList({ key: portalKey, state: "ready",
          listed: isListedWellnessCompany(result.companies, selectedCompanyId), mode: result.companies.find((c:any)=>String(c.id)===selectedCompanyId)?.registration_mode, domains: result.companies.find((c:any)=>String(c.id)===selectedCompanyId)?.registration_domains, marker: String(result.marker || ""), source: String(result.source || "") });
      })
      .catch(() => { if (active) setPortalList({ key: portalKey, state: "error", listed: false }); })
      .finally(() => window.clearTimeout(timer));
    return () => { active = false; window.clearTimeout(timer); controller.abort(); };
  }, [selectedCompanyId, portalKey, portalRefresh]);
  const portalListCurrent = portalList.key === portalKey ? portalList : null;
  const portalListed = portalListCurrent?.state === "ready" && portalListCurrent.listed;
  const loginHref = "/wellness/portal?company_id=" + encodeURIComponent(selectedCompanyId);
  async function activateCompanyPortal() {
    if (!canManageCoachAccounts || loading || !selectedCompany ||
        !isWellnessCompanyExplicitlyInactive(selectedCompany.is_active)) return;
    if (!window.confirm(`Aktifkan perusahaan "${selectedCompany.name}" (ID ${selectedCompanyId}) agar muncul di portal? Pengaturan OTP dan metode pendaftaran tetap berlaku.`)) return;
    const result = await post({ action: "activate_company_portal", companyId: selectedCompanyId,
      expectedName: selectedCompany.name }, "Perusahaan aktif. Memeriksa daftar login...");
    if (result) setPortalRefresh(value => value + 1);
  }

  const companyCoaches = useMemo(
    () => coaches.filter((coach) => Array.isArray(coach.company_ids) &&
      coach.company_ids.some((id: any) => String(id) === selectedCompanyId)),
    [coaches, selectedCompanyId],
  );
  const selectedCoach = companyCoaches.find((coach) => String(coach.id) === selectedCoachId);

  const kelompokList = useMemo(() => groupUnits.filter((item) => String(item.company_id) === String(selectedCompanyId) && item.unit_type === "kelompok"), [groupUnits, selectedCompanyId]);
  const childGroupList = useMemo(() => groupUnits.filter((item) => String(item.company_id) === String(selectedCompanyId) && item.unit_type === "group"), [groupUnits, selectedCompanyId]);

  function mergedParameters(defaults: ParameterDraft[], saved: any[]) {
    const savedByKey = new Map(saved.filter((item) => String(item.company_id) === String(selectedCompanyId)).map((item) => [item.parameter_key, item]));
    return defaults.map((item) => ({ ...item, ...(savedByKey.get(item.parameter_key) || {}) }));
  }

  const sheetDraft = sheetDrafts.find((item) => String(item.company_id) === selectedCompanyId);
  const sheetConnection = sheetConnections.find((item) => String(item.company_id) === selectedCompanyId);
  const registrationPolicy = registrationPolicies.find((item) => String(item.company_id) === selectedCompanyId);
  const openRegistration = registrationReady && registrationPolicy?.mode === "open_domain";

  const mainParams = mergedParameters(defaultMain, programParameters);
  const miniParams = mergedParameters(defaultMini, miniMcuParameters);

  async function post(body: any, successMessage: string, onError?: (message: string) => void) {
    setLoading(true);
    try {
      const json = await fetch("/api/wellness/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).then((r) => r.json());

      if (!json.ok) {
        const errorMessage = json.message || "Gagal menyimpan setting Wellness.";
        setMessage(errorMessage);
        onError?.(errorMessage);
        return null;
      }
      setMessage(successMessage);
      await load();
      return json;
    } catch (error: any) {
      const errorMessage = error?.message || "Gagal menyimpan setting Wellness.";
      setMessage(errorMessage);
      onError?.(errorMessage);
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function saveCompany(event: React.FormEvent) {
    event.preventDefault();
    const json = await post({ action: "save_company", name: companyName }, "Perusahaan Wellness berhasil disimpan.");
    if (json?.company?.id) {
      setSelectedCompanyId(String(json.company.id));
      setCompanyName("");
      setParentKelompokId("");
      setEditingStructure(null);
      setStructureMessage("");
      setStructureName("");
      resetCoachDraft();
      setMessage("Perusahaan baru siap. Tambahkan kelompok; Coach opsional.");

    }
  }

  function resetCoachDraft() {
    setSelectedCoachId("");
    setEditingKelompokId("");
    setKelompokName("");
    setShowAddCoach(false);
    setNewCoachName("");
    setNewCoachEmail("");
    setNewCoachUsername("");
  }

  async function addCompanyCoach() {
    if (loading || !selectedCompanyId || !canManageCoachAccounts || !coachScopeReady) return;
    if (!newCoachName.trim() || !newCoachEmail.trim() || !newCoachUsername.trim()) {
      setMessage("Nama, email, dan username Coach wajib diisi.");
      return;
    }
    const json = await post({
      action: "add_company_coach",
      companyId: selectedCompanyId,
      name: newCoachName,
      email: newCoachEmail,
      username: newCoachUsername,
    }, "Coach khusus perusahaan berhasil dibuat.");
    if (json?.coach?.id) {
      setCoaches((rows) => [...rows.filter((row) => String(row.id) !== String(json.coach.id)), json.coach]);
      setSelectedCoachId(String(json.coach.id));
      setShowAddCoach(false);
      setNewCoachName("");
      setNewCoachEmail("");
      setNewCoachUsername("");
      setMessage("Coach dibuat dan dipilih. Simpan kelompok untuk menetapkan penugasan.");
    }
  }

  async function addKelompok(event: React.FormEvent) {
    event.preventDefault();
    if (loading || !selectedCompanyId || !kelompokName.trim() || !coachScopeReady) return;
    if (selectedCoachId && !selectedCoach) {
      setMessage("Coach bukan bagian dari perusahaan ini.");
      return;
    }
    if (editingKelompokId && !selectedCoachId) {
      setMessage("Pilih Coach untuk kelompok yang sudah ada. Coach lama tidak dilepas otomatis.");
      return;
    }
    if (showAddCoach) {
      setMessage("Simpan atau batalkan form Add Coach terlebih dahulu.");
      return;
    }
    const json = await post({
      action: editingKelompokId ? "assign_kelompok_coach" : "add_kelompok",
      companyId: selectedCompanyId, name: kelompokName,
      coachUserId: selectedCoachId || null,
      ...(editingKelompokId ? { kelompokId: editingKelompokId } : {}),
    }, selectedCoachId ? "Kelompok dan Coach berhasil disimpan." : "Kelompok tanpa Coach berhasil dibuat.");
    if (json?.groupUnit?.id) {
      setParentKelompokId(String(json.groupUnit.id));
      resetCoachDraft();
      setMessage(json.coach ? "Kelompok dan Coach berhasil disimpan." : "Kelompok tanpa Coach berhasil dibuat. Coach dapat ditetapkan kemudian.");
    }
  }

  function editKelompokCoach(kelompok: any) {
    if (!canManageCoachAccounts || loading || !coachScopeReady) return;
    if (String(kelompok.company_id) !== selectedCompanyId) return;
    resetCoachDraft();
    setEditingKelompokId(String(kelompok.id));
    setKelompokName(kelompok.name);
    window.requestAnimationFrame(() => document.getElementById("kelompok-coach-form")?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }

  function beginStructureEdit(unit: any) {
    if (loading || !canManageCoachAccounts || String(unit.company_id) !== selectedCompanyId) return;
    setEditingStructure(unit);
    setStructureName(unit.name || "");
    setStructureMessage("");
  }

  async function saveStructureName(event: React.FormEvent) {
    event.preventDefault();
    const unit = editingStructure;
    if (!unit || loading || !canManageCoachAccounts || String(unit.company_id) !== selectedCompanyId || !structureName.trim()) return;
    setStructureMessage("");
    const json = await post({
      action: "rename_group_unit", companyId: selectedCompanyId, unitId: String(unit.id),
      unitType: unit.unit_type, expectedName: unit.name, name: structureName,
    }, "Nama struktur berhasil disimpan.", setStructureMessage);
    if (json?.groupUnit?.id) {
      setEditingStructure(null);
      setStructureName("");
      if (editingKelompokId === String(unit.id)) setKelompokName(json.groupUnit.name);
      setStructureMessage("Nama berhasil diperbarui. ID dan relasi yang ada tetap.");
    }
  }

  async function deleteStructure(unit: any) {
    if (loading || !canManageCoachAccounts || String(unit.company_id) !== selectedCompanyId) return;
    const label = unit.unit_type === "kelompok" ? "Kelompok" : "Group";
    if (!window.confirm(`Hapus ${label} "${unit.name}" dari ${selectedCompany?.name || "perusahaan ini"}? Sistem akan menolak jika struktur masih digunakan. Penghapusan yang berhasil tidak dapat dibatalkan.`)) return;
    setStructureMessage("");
    const json = await post({
      action: "delete_group_unit", companyId: selectedCompanyId, unitId: String(unit.id),
      unitType: unit.unit_type, expectedName: unit.name,
    }, "Struktur berhasil dihapus.", setStructureMessage);
    if (String(json?.deletedId) === String(unit.id)) {
      if (parentKelompokId === String(unit.id)) setParentKelompokId("");
      if (editingKelompokId === String(unit.id)) resetCoachDraft();
      if (String(editingStructure?.id) === String(unit.id)) { setEditingStructure(null); setStructureName(""); }
      setStructureMessage(`${label} berhasil dihapus. Tidak ada peserta atau relasi yang dihapus.`);
    }
  }

  function structureActions(unit: any) {
    if (!canManageCoachAccounts) return null;
    const hasChildren = groupUnits.some(row => String(row.parent_id || "") === String(unit.id));
    const isPolicyTarget = registrationPolicies.some(row => String(row.kelompok_id || "") === String(unit.id) || String(row.group_unit_id || "") === String(unit.id));
    const deleteBlocked = loading || !registrationReady || hasChildren || isPolicyTarget || Boolean(unit.coach_name || unit.coach_contact);
    const deleteHint = hasChildren ? "Masih memiliki struktur turunan" : isPolicyTarget ? "Masih menjadi tujuan pendaftaran" : unit.coach_name || unit.coach_contact ? "Masih terhubung ke Coach" : "Hapus struktur kosong";
    return <div className="flex flex-wrap items-center gap-1.5">
      <button type="button" disabled={loading || !registrationReady} onClick={() => beginStructureEdit(unit)} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-700 disabled:opacity-40">Edit</button>
      <button type="button" disabled={deleteBlocked} title={deleteHint} onClick={() => deleteStructure(unit)} className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-xs font-bold text-rose-700 disabled:opacity-40">Hapus</button>
      {hasChildren || isPolicyTarget || unit.coach_name || unit.coach_contact ? <span className="text-[10px] text-slate-500">{deleteHint}</span> : null}
    </div>;
  }

  async function addGroup(event: React.FormEvent) {
    event.preventDefault();
    const json = await post({ action: "add_group", companyId: selectedCompanyId, parentId: parentKelompokId, name: groupName }, "Group di bawah kelompok berhasil disimpan.");
    if (json?.groupUnit?.id) setGroupName("");
  }

  async function saveParameters() {
    await post({
      action: "save_parameters",
      companyId: selectedCompanyId,
      parameters: mainParams.map((item) => ({ parameter_key: item.parameter_key, is_enabled: enabled(item.is_enabled) })),
      miniMcuParameters: miniParams.map((item) => ({ parameter_key: item.parameter_key, is_enabled: enabled(item.is_enabled) })),
    }, "Parameter form dan Mini MCU berhasil disimpan.");
  }

  function toggleParam(type: "main" | "mini", key: string) {
    const setter = type === "main" ? setProgramParameters : setMiniMcuParameters;
    const currentRows = type === "main" ? programParameters : miniMcuParameters;
    const defaults = type === "main" ? defaultMain : defaultMini;
    const baseItem = defaults.find((item) => item.parameter_key === key);
    const existing = currentRows.find((item) => String(item.company_id) === String(selectedCompanyId) && item.parameter_key === key);
    const nextEnabled = existing ? !enabled(existing.is_enabled) : !enabled(baseItem?.is_enabled ?? true);
    setter([
      ...currentRows.filter((item) => !(String(item.company_id) === String(selectedCompanyId) && item.parameter_key === key)),
      { ...(baseItem || {}), ...(existing || {}), company_id: selectedCompanyId, parameter_key: key, is_enabled: nextEnabled ? 1 : 0 },
    ]);
  }

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-[2rem] bg-gradient-to-r from-fuchsia-600 via-rose-600 to-orange-500 shadow-sm">
        <div className="p-7 text-white">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <div className="text-3xl font-black">Setting Parameter Wellness</div>
              <div className="mt-2 max-w-3xl text-sm font-medium text-rose-50">Atur Main Entity, Kelompok, Group, Coach, metode pendaftaran, form harian, dan parameter Mini MCU.</div>
            </div>
            {openRegistration ? <a href={`/wellness/signup?company_id=${encodeURIComponent(selectedCompanyId)}`} target="_blank" rel="noopener noreferrer" className="rounded-2xl bg-white px-4 py-3 text-center text-sm font-black text-rose-700 shadow-sm">Buka Link Pendaftaran</a> :
              <a href={selectedCompanyId ? `/wellness/import?company_id=${encodeURIComponent(selectedCompanyId)}` : "/wellness/import"} className="rounded-2xl bg-white px-4 py-3 text-center text-sm font-black text-rose-700 shadow-sm">Lanjut Import Peserta</a>}
          </div>
        </div>
      </section>

      <div className="rounded-2xl bg-slate-100 px-4 py-3 text-sm font-bold text-slate-600">{loading ? "Memproses... " : ""}{message}</div>

      <section className="grid gap-6 xl:grid-cols-[420px_1fr]">
        <div className="space-y-5">
          <form onSubmit={saveCompany} className="rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xl font-black text-slate-900">1. Nama Perusahaan</div>
            <div className="mt-1 text-sm font-semibold text-slate-500">Main Entity program Wellness.</div>
            <input className="mt-4 w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm font-bold" placeholder="Contoh: PT Sehat Indonesia" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
            <button disabled={loading || !companyName.trim()} className="mt-3 w-full rounded-2xl bg-rose-600 px-4 py-3 text-sm font-black text-white disabled:opacity-60">Simpan Perusahaan</button>
          </form>

          <div className="rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xl font-black text-slate-900">Pilih Entity Aktif</div>
            <select className="mt-4 w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm font-bold" value={selectedCompanyId} disabled={loading} onChange={(e) => {
              setSelectedCompanyId(e.target.value);
              setParentKelompokId("");
              setGroupName("");
              setEditingStructure(null);
              setStructureName("");
              setStructureMessage("");
              resetCoachDraft();
            }}>
              <option value="">Pilih perusahaan</option>
              {companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
            </select>
            <div className="mt-3 rounded-2xl bg-blue-50 px-4 py-3 text-sm font-bold text-blue-800">Dipilih: {selectedCompany?.name || "Belum dipilih"}</div>
            {selectedCompany ? <div className="mt-3 space-y-2 rounded-2xl border border-slate-200 p-3 text-xs">
              <p className="font-black text-slate-800">Akses Portal Peserta · ID {selectedCompanyId}</p>
              <p>Status master: <strong>{isWellnessCompanyActive(selectedCompany.is_active) ? "Aktif" : isWellnessCompanyExplicitlyInactive(selectedCompany.is_active) ? "Tidak aktif" : "Status perlu diperiksa"}</strong> (is_active: {String(selectedCompany.is_active)})</p>
              <p className={portalListed ? "font-semibold text-emerald-700" : "font-semibold text-amber-800"}>Daftar login aktual: {portalListCurrent?.state === "ready" ? (portalListed ? "Tampil" : "Belum tampil") : portalListCurrent?.state === "error" ? "Gagal diperiksa" : "Memeriksa..."}</p>
              {portalListCurrent?.state === "ready" && portalListCurrent.marker !== "WELLNESS_COMPANY_VISIBILITY_V4" ? <p className="text-amber-800">Endpoint login belum memakai versi V4. Periksa deployment Vercel.</p> : null}
              {portalListCurrent?.state === "ready" && portalListCurrent.marker === "WELLNESS_COMPANY_VISIBILITY_V4" ? <p className={portalListCurrent.source === "rpc_v4" ? "text-emerald-700" : "text-amber-800"}>Sumber katalog: {portalListCurrent.source === "rpc_v4" ? "Database langsung (RPC V4)" : "Fallback query — RPC belum tersedia pada database Production"}</p> : null}
              {isWellnessCompanyActive(selectedCompany.is_active) && portalListCurrent?.state === "ready" && !portalListed ? <p className="text-amber-800">Master aktif tetapi API login belum menampilkan perusahaan. Periksa deployment dan database Production; jangan membuat perusahaan duplikat.</p> : null}
              {canManageCoachAccounts && isWellnessCompanyExplicitlyInactive(selectedCompany.is_active) ? <button type="button" disabled={loading} onClick={activateCompanyPortal} className="w-full rounded-xl bg-emerald-600 px-3 py-2 font-bold text-white disabled:opacity-50">Aktifkan perusahaan di portal</button> : null}
              <button type="button" disabled={loading} onClick={async () => { await load(); setPortalRefresh(v => v + 1); }} className="w-full rounded-xl border px-3 py-2 font-bold text-slate-700 disabled:opacity-50">Cek ulang status portal</button>
              {portalListed ? <div className="grid gap-2">
                <a href={loginHref} target="_blank" rel="noopener noreferrer" className="rounded-xl bg-slate-950 px-3 py-2 text-center font-bold text-white">Buka Login Peserta</a>
                <a href={`/wellness/signup?company_id=${encodeURIComponent(selectedCompanyId)}`} target="_blank" rel="noopener noreferrer" className="rounded-xl bg-teal-50 px-3 py-2 text-center font-bold text-teal-800">Buka Pendaftaran Peserta</a>
              </div> : null}
              <p className="text-slate-500">Login tidak membutuhkan koneksi Google Sheets. Uji pendaftaran/login saja; submission kesehatan perusahaan baru menunggu routing terverifikasi.</p>
            </div> : null}
          </div>

          <form id="kelompok-coach-form" onSubmit={addKelompok} className="rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xl font-black text-slate-900">{editingKelompokId ? "Atur Coach Kelompok" : "2. Add Kelompok"}</div>
              {editingKelompokId ? <button type="button" disabled={loading} onClick={resetCoachDraft} className="text-xs font-bold text-slate-600">Batal</button> : null}
            </div>
            <input disabled={!!editingKelompokId || loading} className="mt-4 w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm font-bold disabled:bg-slate-100" placeholder="Nama kelompok" maxLength={160} value={kelompokName} onChange={(e) => setKelompokName(e.target.value)} />
            <label className="mt-4 block text-xs font-black text-slate-700">Coach penanggung jawab {editingKelompokId ? "" : "(opsional)"}</label>
            {!coachScopeReady && !loading ? <p role="alert" className="mt-2 text-xs font-bold text-amber-800">Roster Coach belum siap. Hubungi Administrator untuk setup SQL; data perusahaan tidak diubah.</p> : null}
            <select disabled={loading || !selectedCompanyId || !coachScopeReady} className="mt-2 w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-sm font-bold"
              value={selectedCoachId} onChange={(event) => setSelectedCoachId(event.target.value)}>
              <option value="">{editingKelompokId ? "Pilih Coach" : "Tanpa Coach"}</option>
              {companyCoaches.map((coach) => <option key={coach.id} value={coach.id}>
                {coach.name} — {coach.email} (@{coach.username})
              </option>)}
            </select>
            {selectedCompanyId && coachScopeReady && !companyCoaches.length ? <p className="mt-2 text-xs font-medium text-slate-500">Belum ada Coach untuk perusahaan ini.</p> : null}
            {canManageCoachAccounts && coachScopeReady && selectedCompanyId ? (
              <button type="button" disabled={loading} onClick={() => setShowAddCoach(!showAddCoach)} className="mt-3 w-full rounded-2xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-black text-blue-700 disabled:opacity-50">
                {showAddCoach ? "Tutup form Add Coach" : "+ Add Coach (opsional)"}
              </button>
            ) : null}
            {showAddCoach && canManageCoachAccounts && coachScopeReady && selectedCompanyId ? (
              <div className="mt-3 space-y-2 rounded-2xl border border-blue-100 bg-slate-50 p-3">
                <p className="text-xs font-bold text-blue-800">Coach khusus {selectedCompany?.name}</p>
                <label className="block text-xs font-bold text-slate-700">Nama Coach<input disabled={loading} maxLength={160} className="mt-1 w-full rounded-xl border bg-white px-3 py-2" value={newCoachName} onChange={(e) => setNewCoachName(e.target.value)} /></label>
                <label className="block text-xs font-bold text-slate-700">Email<input disabled={loading} type="email" maxLength={254} className="mt-1 w-full rounded-xl border bg-white px-3 py-2" value={newCoachEmail} onChange={(e) => setNewCoachEmail(e.target.value)} /></label>
                <label className="block text-xs font-bold text-slate-700">Username<input disabled={loading} maxLength={40} className="mt-1 w-full rounded-xl border bg-white px-3 py-2" placeholder="coach.baru" value={newCoachUsername} onChange={(e) => setNewCoachUsername(e.target.value)} /></label>
                <button type="button" disabled={loading || !newCoachName.trim() || !newCoachEmail.trim() || !newCoachUsername.trim()} onClick={addCompanyCoach} className="w-full rounded-xl bg-blue-700 px-3 py-2 text-sm font-black text-white disabled:opacity-50">Simpan Coach</button>
              </div>
            ) : null}
            <button disabled={loading || !selectedCompanyId || !coachScopeReady || !kelompokName.trim() || !!(editingKelompokId && !selectedCoachId) || showAddCoach}
              className="mt-3 w-full rounded-2xl bg-blue-600 px-4 py-3 text-sm font-black text-white disabled:opacity-60">
              {editingKelompokId ? "Simpan Penugasan Coach" : "Tambah Kelompok"}
            </button>
          </form>

          <form onSubmit={addGroup} className="rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xl font-black text-slate-900">3. Add Group</div>
            <select className="mt-4 w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm font-bold" value={parentKelompokId} onChange={(e) => setParentKelompokId(e.target.value)}>
              <option value="">Pilih parent kelompok</option>
              {kelompokList.map((item) => <option key={item.id} value={item.id}>{item.name} {item.coach_name ? `- Coach ${item.coach_name}` : ""}</option>)}
            </select>
            <input className="mt-3 w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm font-bold" placeholder="Nama group/divisi/shift" value={groupName} onChange={(e) => setGroupName(e.target.value)} />
            <button disabled={loading || !selectedCompanyId || !parentKelompokId || !groupName.trim()} className="mt-3 w-full rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-black text-white disabled:opacity-60">Tambah Group</button>
          </form>
        </div>

        <div className="space-y-5">
          {selectedCompanyId ? <RegistrationPolicyCard
            key={selectedCompanyId + JSON.stringify(registrationPolicy || null)}
            companyId={selectedCompanyId} companyName={selectedCompany?.name || ""}
            policy={registrationPolicy} ready={registrationReady} editable={canManageCoachAccounts}
            loading={loading} kelompokList={kelompokList} childGroupList={childGroupList}
            portalMode={portalListCurrent?.mode} portalDomains={portalListCurrent?.domains}
            save={async (payload: any) => { const result=await post({ action: "save_registration_policy", companyId: selectedCompanyId, ...payload }, "Metode pendaftaran berhasil disimpan."); if(result) {setPortalRefresh(v=>v+1);setMessage("Metode tersimpan. Memeriksa status portal peserta.");} }}
          /> : null}
          {selectedCompanyId && canManageCoachAccounts ? <CompanySheetSetupCard
            key={selectedCompanyId + ":" + (sheetDraft?.updated_at || "") + ":" + (sheetConnection?.verified_at || "")}
            companyId={selectedCompanyId} companyName={selectedCompany?.name || ""}
            config={sheetSetupConfig} connection={sheetConnection} draft={sheetDraft}
            ready={sheetSetupReady} draftReady={sheetDraftReady} loading={loading}
            saveDraft={async (url, reportError) => { await post({action:"save_company_sheet_draft",companyId:selectedCompanyId,spreadsheetUrl:url},"Draft link tersimpan. Belum terverifikasi.",reportError); }}
            verify={async (url, reportError) => { await post({action:"verify_company_sheet_setup",companyId:selectedCompanyId,spreadsheetUrl:url},"Akses Google Sheets terverifikasi; routing submission belum aktif.",reportError); }}
          /> : null}
          <section className="rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <div className="text-xl font-black text-slate-900">Struktur Kelompok & Group</div>
                <div className="mt-1 text-sm font-semibold text-slate-500">Group berada di bawah parent Kelompok. Coach disimpan di level Kelompok.</div>
              </div>
              <div className="rounded-2xl bg-slate-100 px-4 py-3 text-sm font-black text-slate-700">{kelompokList.length} kelompok · {childGroupList.length} group</div>
            </div>
            {canManageCoachAccounts && !registrationReady ? <p className="mt-3 text-xs font-bold text-amber-700">Edit/hapus belum tersedia sampai setting pendaftaran dapat dimuat.</p> : null}
            {structureMessage ? <div role="status" className="mt-3 rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700">{structureMessage}</div> : null}
            {editingStructure && String(editingStructure.company_id) === selectedCompanyId ? <form onSubmit={saveStructureName} className="mt-4 space-y-3 rounded-2xl border border-blue-200 bg-blue-50/50 p-4">
              <label className="block text-sm font-black text-slate-800">Edit nama {editingStructure.unit_type === "kelompok" ? "Kelompok" : "Group"} — {editingStructure.name}
                <input autoFocus value={structureName} maxLength={160} disabled={loading} onChange={e => setStructureName(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium" />
              </label>
              <p className="text-xs text-slate-500">ID, perusahaan, induk dan Coach tidak berubah.</p>
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={loading || !structureName.trim()} className="rounded-xl bg-blue-700 px-4 py-2 text-xs font-black text-white disabled:opacity-50">Simpan Perubahan</button>
                <button type="button" disabled={loading} onClick={() => {setEditingStructure(null);setStructureName("");}} className="rounded-xl border bg-white px-4 py-2 text-xs font-bold text-slate-600">Batal</button>
              </div>
            </form> : null}
            <div className="mt-5 grid gap-3 md:grid-cols-2">
              {kelompokList.map((kelompok) => {
                const children = childGroupList.filter((group) => String(group.parent_id) === String(kelompok.id));
                return (
                  <div key={kelompok.id} className="rounded-3xl border border-slate-200 bg-slate-50 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 break-words text-sm font-black text-slate-950">{kelompok.name}</div>
                      {structureActions(kelompok)}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-blue-700">Coach: {kelompok.coach_name || "Tanpa Coach"}</span>
                      {canManageCoachAccounts && coachScopeReady ? <button type="button" disabled={loading} onClick={() => editKelompokCoach(kelompok)} className="rounded-xl border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-bold text-blue-700">{kelompok.coach_name ? "Atur Coach" : "+ Tetapkan Coach"}</button> : null}
                    </div>
                    <div className="mt-3 space-y-2">
                      {children.length ? children.map((group) => <div key={group.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white px-3 py-2 text-xs font-black text-slate-700 shadow-sm"><span className="min-w-0 break-words">{group.name}</span>{structureActions(group)}</div>) : <div className="rounded-2xl bg-white px-3 py-2 text-xs font-bold text-slate-400">Belum ada group</div>}
                    </div>
                  </div>
                );
              })}
              {!kelompokList.length ? <div className="rounded-3xl border border-dashed border-slate-300 p-5 text-sm font-bold text-slate-500">Belum ada kelompok untuk entity ini.</div> : null}
            </div>
          </section>

          <section className="grid gap-5 lg:grid-cols-2">
            <div className="rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm">
              <div className="text-xl font-black text-slate-900">4. Parameter Form</div>
              <div className="mt-1 text-sm font-semibold text-slate-500">Parameter ini menentukan menu/form monitoring peserta.</div>
              <div className="mt-4 space-y-3">
                {mainParams.map((param) => (
                  <label key={param.parameter_key} className="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <input type="checkbox" className="mt-1" checked={enabled(param.is_enabled)} onChange={() => toggleParam("main", param.parameter_key)} />
                    <div>
                      <div className="text-sm font-black text-slate-900">{param.label}</div>
                      <div className="mt-1 text-xs font-bold text-slate-500">{param.frequency || "-"} · Diisi oleh {param.filled_by || "-"}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <div className="rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm">
              <div className="text-xl font-black text-slate-900">Mini MCU oleh Nakes</div>
              <div className="mt-1 text-sm font-semibold text-slate-500">Pilih item pemeriksaan berkala untuk before-after.</div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {miniParams.map((param) => (
                  <label key={param.parameter_key} className="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <input type="checkbox" className="mt-1" checked={enabled(param.is_enabled)} onChange={() => toggleParam("mini", param.parameter_key)} />
                    <div>
                      <div className="text-sm font-black text-slate-900">{param.label}</div>
                      <div className="mt-1 text-xs font-bold text-slate-500">{param.unit || "Catatan"}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          </section>

          <button disabled={loading || !selectedCompanyId} onClick={saveParameters} className="w-full rounded-2xl bg-slate-950 px-5 py-4 text-sm font-black text-white disabled:opacity-60">Simpan Parameter Wellness</button>
        </div>
      </section>
    </div>
  );
}


function RegistrationPolicyCard({ companyId, companyName, policy, ready, editable, loading, kelompokList, childGroupList, portalMode, portalDomains, save }: {
  companyId: string; companyName: string; policy: any; ready: boolean; editable: boolean; loading: boolean;
  kelompokList: any[]; childGroupList: any[]; portalMode?: string; portalDomains?: string[]; save: (payload: any) => Promise<void>;
}) {
  const [mode, setMode] = useState(policy?.mode === "open_domain" ? "open_domain" : "import_only");
  const [domains, setDomains] = useState<string>((policy?.domains || []).join(", "));
  const [kelompokId, setKelompokId] = useState<string>(String(policy?.kelompok_id || ""));
  const [groupUnitId, setGroupUnitId] = useState<string>(String(policy?.group_unit_id || ""));
  const disabled = loading || !editable || !ready;
  const savedOpen = ready && policy?.mode === "open_domain";
  const activeDomains: string[] = savedOpen && Array.isArray(policy?.domains) ? policy.domains : [];
  const draftDomains=domains.split(",").map(d=>d.trim().toLowerCase().replace(/^@/,"")).filter(Boolean);
  const draftChanged=mode!==(savedOpen?"open_domain":"import_only") ||
    (mode==="open_domain" && (JSON.stringify(draftDomains)!==JSON.stringify(activeDomains) || kelompokId!==String(policy?.kelompok_id||"") || groupUnitId!==String(policy?.group_unit_id||"")));
  const missingDomain=mode==="open_domain"&&!draftDomains.length;

  const signupPath = `/wellness/signup?company_id=${encodeURIComponent(companyId)}`;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (kelompokId && !kelompokList.some(item => String(item.id) === kelompokId)) {
      setKelompokId("");
      setGroupUnitId("");
    } else if (groupUnitId && !childGroupList.some(item => String(item.id) === groupUnitId && String(item.parent_id) === kelompokId)) {
      setGroupUnitId("");
    }
  }, [kelompokId, groupUnitId, kelompokList, childGroupList]);
  return (
    <section className="rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm">
      <div className="text-xl font-black text-slate-900">Metode Pendaftaran Peserta</div>
      <p className="mt-1 text-sm font-semibold text-slate-500">{companyName}</p>
      {!ready ? <p className="mt-3 text-sm font-bold text-amber-700">Setting pendaftaran belum siap. Hubungi Administrator.</p> : <>
        <p className="mt-3 text-xs font-bold text-teal-800">Status tersimpan: {savedOpen ? "Pendaftaran terbuka (domain email)" : "Peserta ditentukan / import"}</p>
        <div className="mt-3 rounded-xl border border-teal-100 bg-teal-50 px-3 py-3">
          <p className="text-xs font-black text-teal-900">Domain yang diterima: {activeDomains.length ? activeDomains.join(", ") : savedOpen ? "Belum terkonfirmasi" : "Belum ada (mode import)"}</p>
          <p className="mt-1 text-xs text-teal-800">Domain portal aktual: {portalMode==="open_domain" && portalDomains?.length ? portalDomains.join(", ") : portalMode==="import_only" ? "— (mode import)" : "Belum terkonfirmasi"}</p>
        </div>
        {draftChanged ? <p role="status" className="mt-3 rounded-xl bg-amber-50 p-3 text-xs font-bold text-amber-800">Perubahan belum disimpan. Portal masih mengikuti pengaturan tersimpan. {missingDomain ? "Isi domain email terlebih dahulu." : mode==="open_domain"&&!kelompokId ? "Pilih kelompok tujuan." : "Klik Simpan Metode Pendaftaran untuk mengaktifkan perubahan."}</p> : null}
        <p className="mt-1 text-xs font-bold text-slate-600">Mode portal aktual: {portalMode === "open_domain" ? "Email perusahaan + OTP" : portalMode === "import_only" ? "Kode Karyawan + email + OTP" : "Belum terkonfirmasi"}</p>
        {portalMode && (portalMode !== (savedOpen ? "open_domain" : "import_only") || (savedOpen && JSON.stringify(portalDomains || []) !== JSON.stringify(policy?.domains || []))) ? <p role="alert" className="mt-2 text-xs font-bold text-amber-800">Setting tersimpan dan mode portal belum sesuai. Cek ulang status portal; jangan buat perusahaan duplikat.</p> : null}
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <label className={`rounded-2xl border p-4 cursor-pointer ${mode === "open_domain" ? "border-teal-500 bg-teal-50" : "border-slate-200"}`}>
            <input type="radio" name="registrationMode" checked={mode === "open_domain"} disabled={disabled} onChange={() => setMode("open_domain")} />
            <span className="ml-2 text-sm font-black">Siapa saja boleh daftar</span>
            <p className="mt-2 text-xs text-slate-600">Wajib email domain perusahaan dan verifikasi OTP. Tidak perlu import peserta terlebih dahulu.</p>
          </label>
          <label className={`rounded-2xl border p-4 cursor-pointer ${mode === "import_only" ? "border-teal-500 bg-teal-50" : "border-slate-200"}`}>
            <input type="radio" name="registrationMode" checked={mode === "import_only"} disabled={disabled} onChange={() => setMode("import_only")} />
            <span className="ml-2 text-sm font-black">Peserta ditentukan</span>
            <p className="mt-2 text-xs text-slate-600">Admin import daftar peserta. Aktivasi menggunakan kode karyawan yang sudah terdaftar.</p>
          </label>
        </div>
        {mode === "open_domain" ? <div className="mt-4 space-y-3">
          <label className="block text-xs font-black text-slate-700">Domain email perusahaan
            <input value={domains} disabled={disabled} onChange={(e) => setDomains(e.target.value)} placeholder="perusahaan.co.id, perusahaan.com" maxLength={2540} className="mt-2 w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm" />
          </label>
          <p className="text-xs text-slate-500">Pisahkan beberapa domain dengan koma. Domain harus sama persis, bukan Gmail atau domain publik.</p>
          <label className="block text-xs font-black text-slate-700">Kelompok tujuan peserta baru
            <select value={kelompokId} disabled={disabled} onChange={(e) => {setKelompokId(e.target.value);setGroupUnitId("");}} className="mt-2 w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm">
              <option value="">Pilih kelompok</option>{kelompokList.filter(item => item.is_active == null || enabled(item.is_active)).map(item => <option key={item.id} value={String(item.id)}>{item.name}</option>)}
            </select>
          </label>
          {!kelompokList.length ? <p className="text-xs text-amber-700">Tambahkan kelompok terlebih dahulu. Coach boleh kosong.</p> : null}
          <label className="block text-xs font-black text-slate-700">Group tujuan (opsional)
            <select value={groupUnitId} disabled={disabled || !kelompokId} onChange={(e) => setGroupUnitId(e.target.value)} className="mt-2 w-full rounded-2xl border border-slate-300 px-4 py-3 text-sm">
              <option value="">Tanpa group tambahan</option>{childGroupList.filter(item => String(item.parent_id) === kelompokId && (item.is_active == null || enabled(item.is_active))).map(item => <option key={item.id} value={String(item.id)}>{item.name}</option>)}
            </select>
          </label>
          <p className="text-xs text-slate-500">Peserta login menggunakan email perusahaan dan OTP, tanpa kode karyawan. Tanggal mulai program adalah hari aktivasi (WIB).</p>
        </div> : null}
        {editable ? <button type="button" disabled={disabled || (mode === "open_domain" && (missingDomain || !kelompokId))} onClick={() => save({ mode, domains: draftDomains, kelompokId, groupUnitId })} className="mt-4 w-full rounded-2xl bg-slate-950 px-4 py-3 text-sm font-black text-white disabled:opacity-50">Simpan Metode Pendaftaran</button> : null}
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {savedOpen ? <>
            <a href={signupPath} target="_blank" rel="noopener noreferrer" className="rounded-2xl bg-teal-50 p-3 text-center text-sm font-bold text-teal-800">Buka Pendaftaran</a>
            <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(window.location.origin + signupPath); setCopied(true); } catch { setCopied(false); } }} className="rounded-2xl border border-teal-200 p-3 text-sm font-bold text-teal-800">{copied ? "Link tersalin" : "Salin Link Pendaftaran"}</button>
          </> : <a href={`/wellness/import?company_id=${encodeURIComponent(companyId)}`} className="rounded-2xl bg-teal-50 p-3 text-center text-sm font-bold text-teal-800">Import Data Peserta</a>}
        </div>
        <p className="mt-3 text-xs text-slate-500">Mode terbuka mengaktifkan login tanpa kode, pendaftaran mandiri, dan menu Setup Target pribadi. Perubahan berlaku setelah disimpan dan domain terkonfirmasi.</p>
      </>}
    </section>
  );
}


function CompanySheetSetupCard({companyId,companyName,config,connection,draft,ready,draftReady,loading,saveDraft,verify}: {
  companyId: string; companyName:string; config: any; connection: any; draft:any; ready: boolean; draftReady:boolean; loading: boolean;
  saveDraft: (url: string, reportError: (value:string)=>void)=>Promise<void>;
  verify: (url: string, reportError: (value:string)=>void)=>Promise<void>;
}) {
  // Draft is separate from the verified connection; a new draft never changes the old connection.
  const initialId = draft?.spreadsheet_id || connection?.spreadsheet_id;
  const [url,setUrl] = useState(initialId ? "https://docs.google.com/spreadsheets/d/"+initialId+"/edit" : "");
  const [message,setMessage] = useState("");
  const [copied,setCopied] = useState(false);
  const legacy = companyName.trim().replace(/\s+/g," ").toLowerCase()==="pt guntner indonesia" || Boolean(config?.legacyCompanyId && String(config.legacyCompanyId)===companyId);
  const disabled = loading || legacy;
  let inputId = "";
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol==="https:" && parsed.hostname==="docs.google.com" && !parsed.port && !parsed.username && !parsed.password) {
      inputId = /^\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,150})(?:\/edit(?:\/)?|\/)?$/.exec(parsed.pathname)?.[1] || "";
    }
  } catch {}
  const savedId = draft?.spreadsheet_id || connection?.spreadsheet_id;
  const verifyDisabled = disabled || !ready || !draftReady || !config?.ready || !inputId || inputId !== savedId;
  // WELLNESS_COMPANY_SHEET_ROUTING_PROBE_V1
  const [probeLoading, setProbeLoading] = useState(false);
  const [nutritionRoute, setNutritionRoute] = useState<any>(null);
  const [routeBusy, setRouteBusy] = useState(false);
  const [routeError, setRouteError] = useState("");
  const canManageRoute = !disabled && !routeBusy && !!inputId && !!draft?.spreadsheet_id && inputId===draft.spreadsheet_id && inputId===connection?.spreadsheet_id && !!config?.ready;
  async function manageNutritionRoute(mode:"status"|"reset"|"activate"){
    if(!canManageRoute)return;
    let confirmation="";
    if(mode!=="status"){
      if(nutritionRoute?.spreadsheetId!==inputId||nutritionRoute?.active)return;
      const phrase=(mode==="reset"?"RESET SALINAN ":"AKTIFKAN NUTRISI ")+companyId;
      const explanation=mode==="reset"?
        "Hapus SELURUH tab lama di spreadsheet SALINAN ini dan buat hanya Form Responses kosong. Riwayat versi dan Apps Script salinan mungkin tetap ada. Jangan gunakan tombol ini pada file yang berisi data sah.":
        "Aktifkan routing nutrisi ke spreadsheet perusahaan ini. File harus bersih. Jangan mengubah, menyortir atau menyisipkan baris pada tab yang dikelola sistem.";
      confirmation=window.prompt(explanation+"\n\nPerusahaan: "+companyName+"\nSheet ID: "+inputId+"\nKetik "+phrase+" untuk melanjutkan.")||"";
      if(confirmation!==phrase)return;
    }
    setRouteBusy(true);setRouteError("");
    try{
      const res=await fetch("/api/wellness/settings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"company_nutrition_admin",companyId,mode,confirmation,expectedSheetId:inputId}),cache:"no-store"});
      const j=await res.json();const r=j.nutritionRoute??j.data?.nutritionRoute;
      if(!res.ok||!j.ok||!r||r.spreadsheetId!==inputId||String(r.companyId)!==companyId)throw Error(j.message||"Status routing belum terkonfirmasi.");
      setNutritionRoute(r);if(mode!=="status")setProbeResult(null);
    }catch(e:unknown){setRouteError(e instanceof Error?e.message:"Pemeriksaan routing gagal.");setNutritionRoute(null);}
    finally{setRouteBusy(false);}
  }

  const [probeResult, setProbeResult] = useState<any>(null);
  const [probeError, setProbeError] = useState("");
  const probeDisabled = disabled || probeLoading || !ready || !draftReady || !config?.ready ||
    !connection?.tab_exists || !draft?.spreadsheet_id || draft.spreadsheet_id !== connection?.spreadsheet_id ||
    inputId !== draft.spreadsheet_id;
  async function runRoutingProbe() {
    if (probeDisabled) return;
    setProbeLoading(true); setProbeResult(null); setProbeError("");
    try {
      const response = await fetch("/api/wellness/settings", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test_company_sheet_routing", companyId }),
        cache: "no-store",
      });
      const json = await response.json();
      if (!response.ok || !json.ok) throw new Error(json.message || json.error || "Uji routing gagal.");
      const result = json.probe ?? json.data?.probe;
      if (!result || String(result.companyId) !== String(companyId) || result.spreadsheetId !== savedId ||
          result.headerCheck !== true || result.readback !== true || result.cleanup !== true || result.liveRouting !== false)
        throw new Error("Hasil uji belum terkonfirmasi.");
      setProbeResult(result);
    } catch (error: unknown) {
      setProbeError(error instanceof Error ? error.message : "Uji routing gagal. Periksa tab dummy sebelum mengulang.");
    } finally { setProbeLoading(false); }
  }
  async function copyEmail() {
    try { await navigator.clipboard.writeText(config.accountEmail); setCopied(true); }
    catch { setMessage("Salin alamat email sistem secara manual."); }
  }
  return <section className="rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm">
    <div className="text-xl font-black text-slate-900">Integrasi Google Sheets</div>
    {legacy ? <p className="mt-3 rounded-2xl bg-teal-50 p-3 text-sm font-semibold text-teal-900">Integrasi legacy dilindungi. Apps Script yang sudah berjalan tidak diubah.</p> : <>
      <p className="mt-3 rounded-2xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">{nutritionRoute?.active&&nutritionRoute.spreadsheetId===inputId?"Routing nutrisi aktif. Modul submission lainnya tetap menunggu integrasi khusus.":"Verifikasi dan aktifkan routing nutrisi sebelum menerima data peserta."}</p>
      {!draftReady ? <p className="mt-3 text-xs font-bold text-amber-700">SQL draft belum terpasang. Link dapat diketik, tetapi belum bisa disimpan.</p> : null}
      {!ready ? <p className="mt-3 text-xs font-bold text-amber-700">SQL koneksi Google Sheets belum siap.</p> : null}
      {Array.isArray(config?.missing) && config.missing.length ? <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
        <div className="font-bold">Environment Vercel belum lengkap:</div>
        <ul className="mt-1 list-disc pl-4">{config.missing.map((key:string)=><li key={key} className="break-all">{key}</li>)}</ul>
      </div> : null}
      {config?.accountEmail ? <div className="mt-4 rounded-2xl border border-slate-200 p-3">
        <div className="text-xs font-bold text-slate-600">Share Google Sheet sebagai Editor ke email sistem:</div>
        <div className="mt-2 break-all text-sm font-semibold text-slate-900">{config.accountEmail}</div>
        <button type="button" onClick={copyEmail} className="mt-2 rounded-xl bg-teal-50 px-3 py-2 text-xs font-bold text-teal-800">{copied ? "Tersalin" : "Salin email"}</button>
      </div> : null}
      <form onSubmit={async e=>{e.preventDefault();setMessage("");if (!disabled && draftReady && url.trim()) await saveDraft(url,setMessage);}} className="mt-4">
        <label className="text-xs font-bold text-slate-700" htmlFor="company-sheet-url">Link Google Sheets perusahaan</label>
        <input id="company-sheet-url" type="url" required maxLength={2048} value={url} disabled={disabled} onChange={e=>setUrl(e.target.value)}
          placeholder="https://docs.google.com/spreadsheets/d/..." className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm" />
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <button type="submit" disabled={disabled || routeBusy || !draftReady || !url.trim()} className="rounded-2xl bg-teal-700 px-4 py-3 text-sm font-black text-white disabled:opacity-50">Simpan Link (Draft)</button>
          <button type="button" disabled={verifyDisabled || routeBusy} onClick={async()=>{setMessage("");await verify(url,setMessage);}} className="rounded-2xl bg-slate-950 px-4 py-3 text-sm font-black text-white disabled:opacity-50">Cek Akses & Simpan Koneksi</button>
        </div>
      </form>
      {inputId && inputId !== savedId ? <p className="mt-2 text-xs text-slate-500">Simpan link sebagai draft terlebih dahulu sebelum memeriksa akses.</p> : null}
      {message ? <p role="alert" className="mt-3 text-sm font-semibold text-rose-700">{message}</p> : null}
      {draft ? <div className="mt-3 rounded-2xl bg-blue-50 p-3 text-sm text-blue-900">
        <div className="font-bold">Draft link tersimpan</div>
        <div className="break-all text-xs">ID: {draft.spreadsheet_id}</div>
        <div className="text-xs">{connection?.spreadsheet_id===draft.spreadsheet_id ? "Sama dengan link yang terakhir diverifikasi." : "Belum terverifikasi; tidak digunakan untuk submission."}</div>
      </div> : null}
      {connection ? <div className="mt-3 rounded-2xl bg-teal-50 p-3 text-sm text-teal-900">
        <div className="font-bold">Akses Editor terverifikasi saat pengecekan terakhir</div>
        <div className="break-words">{connection.spreadsheet_title}</div>
        <div className="break-all text-xs">ID: {connection.spreadsheet_id}</div>
        <div>Tab Form Responses: {connection.tab_exists ? "Ada" : "Belum ada"}</div>
        <div className="text-xs">Status: {nutritionRoute?.active&&nutritionRoute.spreadsheetId===inputId?"Routing nutrisi aktif":"Akses terverifikasi; periksa routing nutrisi."}</div>
        <div className="mt-3 space-y-2 rounded-xl border border-teal-200 bg-white p-3">
          <div className="text-sm font-black">Routing Nutrisi &amp; Pembersihan Salinan</div>
          <button type="button" disabled={!canManageRoute || probeLoading} onClick={()=>void manageNutritionRoute("status")} className="w-full rounded-xl bg-slate-900 p-3 text-white font-bold disabled:opacity-40">{routeBusy?"Memproses...":"Periksa status &amp; tab salinan"}</button>
          {nutritionRoute&&nutritionRoute.spreadsheetId===inputId?<div className="space-y-2">
            <div className="font-bold">{nutritionRoute.active?"AKTIF · Nutrisi":"Belum aktif"}</div>
            {nutritionRoute.cleaned?<p className="text-teal-800 font-bold">Salinan berhasil dibersihkan. Form Responses kosong.</p>:null}
            <div className="text-xs break-words">Tab: {(nutritionRoute.tabs||[]).join(" · ")}</div>
            {!nutritionRoute.active?<><p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Reset hanya untuk salinan baru yang belum digunakan. Semua tab lama dihapus dan diganti satu Form Responses kosong. Riwayat versi maupun Apps Script salinan mungkin masih menyimpan data lama; file baru lebih aman.</p>
            <button type="button" disabled={!canManageRoute || probeLoading} onClick={()=>void manageNutritionRoute("reset")} className="w-full rounded-xl bg-rose-700 p-3 text-white font-bold disabled:opacity-40">Bersihkan Salinan Sheet</button>
            <button type="button" disabled={!canManageRoute || probeLoading} onClick={()=>void manageNutritionRoute("activate")} className="w-full rounded-xl bg-teal-700 p-3 text-white font-bold disabled:opacity-40">Aktifkan Routing Nutrisi</button></>:<p className="text-xs">Tujuan terkunci. Reset tidak tersedia setelah aktivasi. Jangan sortir atau ubah tab Form Responses secara manual.</p>}
          </div>:null}
          {routeError?<p role="alert" className="text-xs font-bold text-rose-700">{routeError}</p>:null}
        </div>
        <button type="button" disabled={probeDisabled || routeBusy} onClick={runRoutingProbe} className="mt-3 w-full rounded-2xl bg-teal-700 px-4 py-3 text-sm font-black text-white disabled:opacity-50">{probeLoading ? "Menguji Sheet..." : "Uji Routing Dummy"}</button>
        <p className="mt-2 text-xs">Uji otomatis menulis, membaca, dan menghapus tab sementara. Tidak mengirim data peserta atau mengaktifkan submission asli.</p>
        {probeError ? <p role="alert" className="mt-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{probeError}</p> : null}
        {probeResult && probeResult.spreadsheetId === inputId && String(probeResult.companyId) === String(companyId) ? <div role="status" className="mt-2 rounded-xl bg-white p-3 text-sm">
          <div className="font-black text-teal-800">PASS · Uji Sheet perusahaan</div>
          <div>Company ID: {companyId}</div>
          <div className="break-all">Sheet ID: {probeResult.spreadsheetId}</div>
          <div>Header template, tulis/baca dummy, dan pembersihan: berhasil.</div>
          <div className="mt-1 text-xs text-amber-800">Submission asli masih belum aktif. Uji ini bukan pengujian seluruh jalur submission.</div>
        </div> : null}
      </div> : null}
    </>}
  </section>;
}
