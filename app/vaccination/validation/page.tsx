"use client";

// V547_VALIDATION_MOVE_SESSION_ZERO_STOCK_AND_INLINE_FEEDBACK
// V531_VALIDATION_BULK_ACTION_COLLAPSIBLE_DONE
// V530_VALIDATION_SERVICE_STATE_ISOLATION
// V520_SERVICE_SPECIFIC_QUEUE_MODE
// V518_RECORD_ONLY_VALIDATION_WORKFLOW
// V148_VALIDATION_DETAIL_AND_STICKER_PRINT
// V148_5_LOCATION_DATE_SEARCH_AND_EXACT_ADMINISTERED_LABEL
// V148_6_RECOVER_PRINT_AND_SESSION_LOCATIONS

import { useEffect, useMemo, useRef, useState } from "react";

type ProductDetail = {
  item_id?: number | null;
  moved_to_clinic?: boolean;
  clinic_move_note?: string;
  record_id?: number | null;
  vaccine_id?: number | null;
  lot_id?: number | null;
  vaccine_name?: string;
  lot_number?: string;
  dose_number?: number;
  administered_at?: string | null;
  administered_by?: string;
  note?: string;
  status?: string;
  service_mode?: string;
  sale_mode?: string;
  package_dose_count?: number;
  sales_price_snapshot?: number | null;
  price?: number | null;
  payment_surcharge_percent?: number | null;
  payment_surcharge_amount?: number | null;
  payment_total?: number | null;
  payment_method?: string;
  payment_note?: string;
};

type Row = {
  id: number;
  row_key?: string;
  session_id?: number | string;
  queue_number?: string;
  employee_id?: string;
  payment_method?: string;
  company_name?: string;
  internal_queue_enabled?: boolean;
  patient_name?: string;
  doctor_name?: string;
  product_name?: string;
  lot_number?: string;
  note?: string;
  print_status?: string;
  validation_status?: string;
  validation_service_mode?: string;
  validated_at?: string | null;
  validated_by?: string;
  queue_status?: string;
  location?: string;
  session_date?: string | null;
  session_name?: string;
  products?: ProductDetail[];
  record_ids?: number[];
  move_only?: boolean;
  raw?: any;
};

type SessionOption = {
  session_id: number;
  session_name: string;
  company_name?: string;
  location?: string;
  session_date?: string | null;
  existing_flow_config?: { registration?: boolean; queue?: boolean; queue_healthday?: boolean; queue_bazar?: boolean; doctor?: boolean } | null;
  status?: string;
};

function clean(value: any) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function paymentMethodLabelV625(value: any) {
  const method = clean(value).toUpperCase();
  return method === "PREPAID_PREVIOUS_EVENT" ? "Sudah Lunas - Suntikan Lanjutan" : (clean(value) || "-");
}

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

function fmtDate(value: any) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return clean(value);
  return date.toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" });
}

function dateKey(value: any) {
  const raw = clean(value);
  if (!raw) return "";
  const direct = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (direct) return direct[1];
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return "";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function recordIds(row: Row) {
  const fromRow = Array.isArray(row.record_ids) ? row.record_ids : [];
  const fromProducts = Array.isArray(row.products)
    ? row.products.map((item) => Number(item.record_id)).filter((id) => Number.isFinite(id) && id > 0)
    : [];
  return Array.from(new Set([...fromRow, ...fromProducts].map(Number).filter((id) => Number.isFinite(id) && id > 0)));
}

function isBazarItemRow(row: Row) {
  return Number(row.session_id) !== 177 && clean(row.validation_service_mode).toUpperCase() === "BAZAR" && !row.move_only &&
    (row.products || []).some((item) => Number(item.item_id || 0) > 0 && clean(item.service_mode).toUpperCase() === "BAZAR");
}

function waitingBazarItems(row: Row) {
  return (row.products || []).filter((item) => Number(item.item_id || 0) > 0 &&
    clean(item.service_mode).toUpperCase() === "BAZAR" &&
    clean(item.status).toUpperCase() === "WAITING" && !item.moved_to_clinic);
}

function itemStatusLabel(item: ProductDetail) {
  if (item.moved_to_clinic || clean(item.status).toUpperCase() === "MOVED_TO_CLINIC") return "Pindah Klinik (belum disuntik)";
  if (["ADMINISTERED", "DONE", "FINISHED"].includes(clean(item.status).toUpperCase())) return "Sudah disuntik";
  return "Belum disuntik";
}

function rowStateKey(row: Row) {
  return clean(row.row_key) || `${row.id}:${clean(row.validation_service_mode).toUpperCase() || "LEGACY"}`;
}


function csvCell(value: any) {
  const text = String(value ?? "").replace(/\r?\n/g, " ").trim();
  return `"${text.replace(/"/g, '""')}"`;
}

// V618 payment reporting uses original item snapshots, NEVER current master prices.
function snapshotNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function exportMoney(value: number | null) {
  return value === null ? "" : String(Math.round(value * 100) / 100);
}

function moveInfo(row: Row) {
  const rawNote = clean(row.raw?.status_note);
  const note = /pindah\s+lokasi\s+layanan/i.test(rawNote) ? rawNote : clean(row.note);
  const matched = note.match(/pindah\s+lokasi\s+layanan\s+dari\s+(.+?)\s+ke\s+(.+?)(?:\s*[·-]\s*registrasi\s+baru\s*#(\d+))?$/i);
  return {
    moved: Boolean(matched || /pindah\s+lokasi\s+layanan/i.test(note)),
    source: matched?.[1] || "",
    target: matched?.[2] || "",
    targetRegistration: matched?.[3] || "",
    note,
  };
}

function paymentSnapshot(row: Row) {
  if (clean(row.validation_service_mode).toUpperCase() !== "BAZAR") {
    return { base: null, charge: null, total: null, rate: null, evidence: "Bukan transaksi Bazar", source: "" };
  }
  const items = (row.products || []).filter((item) => clean(item.service_mode).toUpperCase() === "BAZAR");
  const sum = (accessor: (item: ProductDetail) => number | null): number | null => {
    if (!items.length) return null;
    let sumValue = 0;
    for (const item of items) {
      const amount = accessor(item);
      if (amount === null) return null; // missing snapshot must NOT become Rp0
      sumValue += amount;
    }
    return Math.round(sumValue * 100) / 100;
  };
  const base = sum((item) => snapshotNumber(item.price));
  const charge = sum((item) => snapshotNumber(item.payment_surcharge_amount));
  const total = sum((item) => snapshotNumber(item.payment_total));
  const creditItems = items.filter((item) => clean(item.payment_method || row.payment_method).toUpperCase() === "CREDIT_CARD");
  const rate = creditItems.length ? snapshotNumber(creditItems[0]?.payment_surcharge_percent) : 0;
  const note = items.map((item) => clean(item.payment_note)).join(" ") + " " + clean(row.raw?.payment_note);
  const evidence = /pembayaran\s+tervalidasi/i.test(note)
    ? "TERVALIDASI (CATATAN SISTEM)"
    : clean(row.payment_method || items[0]?.payment_method) ? "METODE TERCATAT - PERLU VERIFIKASI" : "BELUM ADA METODE";
  return { base, charge, total, rate, evidence, source: !items.length ? "SNAPSHOT ITEM TIDAK TERSEDIA" : base === null || charge === null || total === null ? "SNAPSHOT ITEM TIDAK LENGKAP" : "SNAPSHOT ITEM" };
}

function exportValidationRows(rows: Row[], label: string) {
  if (!rows.length) return false;
  const header = [
    "Status", "No. Antrean Vendor", "Nama Peserta", "NIK Karyawan / BINUSIAN ID", "Nomor HP",
    "Perusahaan", "Session", "Lokasi", "Tanggal Session", "Layanan", "Produk / Lot",
    "Payment Method", "Petugas Validasi", "Waktu Selesai", "Catatan",
    "Harga Dasar (Rp)", "Charge CC (Rp)", "Charge CC (%)", "Total Pembayaran (Rp)",
    "Status Pembayaran", "Sumber Nominal", "Lokasi Asal", "Lokasi Tujuan", "ID Registrasi Tujuan",
    "Perhitungan Nominal", "ID Registrasi", "Kunci Layanan",
  ];
  // V6361: satu baris Excel/CSV untuk satu item produk; identitas peserta diulang per item.
  // Semua export (semua/menunggu/selesai) memakai fungsi ini.
  const body = rows.flatMap((row) => {
    const allItems = Array.isArray(row.products) ? row.products : [];
    const items: Array<ProductDetail | null> = allItems.length ? allItems : [null];
    const moved = moveInfo(row);
    const money = paymentSnapshot(row);
    const isMovedSource = moved.moved && Boolean(moved.targetRegistration);
    return items.map((item, itemIndex) => {
      const serviceMode = clean(item?.service_mode || row.validation_service_mode);
      const productLabel = item
        ? `${clean(item.vaccine_name) || "Vaksin"} / Lot ${clean(item.lot_number) || "-"} / Dosis ${Number(item.dose_number || 1)} / ${itemStatusLabel(item)}`
        : clean(row.product_name);
      const isBazarItem = Boolean(item) && clean(row.validation_service_mode).toUpperCase() === "BAZAR"
        && serviceMode.toUpperCase() === "BAZAR";
      // Snapshot nominal item, bukan total registrasi yang digandakan ke setiap produk.
      // Nilai kosong tetap kosong; jangan mengasumsikan nol untuk snapshot yang hilang.
      const perItemBase = isBazarItem ? snapshotNumber(item?.price) : items.length === 1 ? money.base : null;
      const perItemCharge = isBazarItem ? snapshotNumber(item?.payment_surcharge_amount) : items.length === 1 ? money.charge : null;
      const perItemTotal = isBazarItem ? snapshotNumber(item?.payment_total) : items.length === 1 ? money.total : null;
      const perItemRate = isBazarItem ? snapshotNumber(item?.payment_surcharge_percent) : items.length === 1 ? money.rate : null;
      const snapshotSource = isBazarItem
        ? (perItemBase === null || perItemCharge === null || perItemTotal === null
          ? "SNAPSHOT ITEM TIDAK LENGKAP" : "SNAPSHOT ITEM PER PRODUK")
        : items.length === 1 ? money.source : "";
      const costFlag = perItemTotal === null ? "NOMINAL TIDAK TERSEDIA / BUKAN BAZAR"
        : isMovedSource ? "JANGAN JUMLAHKAN - PINDAH KE REGISTRASI TUJUAN"
        : moved.moved ? "PINDAH KE KLINIK - CEK PEMBAYARAN"
        : "NOMINAL PER ITEM; CEK STATUS PEMBAYARAN";
      const key = item ? `${rowStateKey(row)}:ITEM:${Number(item.item_id || 0) || itemIndex + 1}` : rowStateKey(row);
      return [
        moved.moved ? "PINDAH LOKASI" : clean(row.validation_status || row.queue_status || "PENDING"),
        clean(row.queue_number), clean(row.patient_name), clean(row.employee_id),
        clean(row.raw?.phone).replace(/[^0-9+()\s-]/g, ""),
        clean(row.company_name), clean(row.session_name), clean(row.location), dateKey(row.session_date),
        serviceMode, productLabel, paymentMethodLabelV625(item?.payment_method || row.payment_method),
        clean(row.validated_by), fmtDate(row.validated_at), clean(row.note),
        exportMoney(perItemBase), exportMoney(perItemCharge), perItemRate === null ? "" : exportMoney(perItemRate), exportMoney(perItemTotal),
        money.evidence, snapshotSource, moved.source, moved.target, moved.targetRegistration,
        costFlag, String(row.id), key,
      ].map(csvCell).join(",");
    });
  });
  const csv = `\uFEFF${[header.map(csvCell).join(","), ...body].join("\r\n")}`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `validasi-vaksin-${label}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return true;
}

function stickerUrlFor(row: Row) {
  const ids = recordIds(row);
  if (!ids.length) return "";
  return ids.length === 1
    ? `/vaccination/sticker/${ids[0]}`
    : `/vaccination/sticker/bulk?ids=${encodeURIComponent(ids.join(","))}`;
}

// V6322B_VALIDATION_SESSION_MEMORY_AND_GUARDED_AUTO_REFRESH
// Preferences are saved per browser tab; no patient or medical data is persisted locally.
const V6322B_SESSION_KEY = "inharmony_vaccination_validation_session_v6322b";
const V6322B_POLL_INTERVAL_MS = 15000;
export default function VaccinationValidationPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [movedHistoryRows, setMovedHistoryRows] = useState<Row[]>([]);
  const [moveCandidateRows, setMoveCandidateRows] = useState<Row[]>([]);
  const [cancelledHistoryRows, setCancelledHistoryRows] = useState<Row[]>([]);
  const [sessionLocations, setSessionLocations] = useState<string[]>([]);
  const [sessionOptions, setSessionOptions] = useState<SessionOption[]>([]);
  const [companyFilter, setCompanyFilter] = useState("all");
  const [sessionFilter, setSessionFilter] = useState("all");
  // V584: client-side Session option search only. No changes to saved Session selection.
  const [sessionSearchField, setSessionSearchField] = useState("all");
  const [sessionSearchQuery, setSessionSearchQuery] = useState("");
  const [contextLocked, setContextLocked] = useState(false);
  const [cancelRowId, setCancelRowId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState("");
  const [locationFilter, setLocationFilter] = useState("all");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [actor, setActor] = useState("Tim Validasi");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [selectedRows, setSelectedRows] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [movedOpen, setMovedOpen] = useState(false);
  const [cancelledOpen, setCancelledOpen] = useState(false);
  const [editingStageRow, setEditingStageRow] = useState<Row | null>(null);
  const [editingStageValue, setEditingStageValue] = useState("PENDING_VALIDATION");
  const [editingStageNote, setEditingStageNote] = useState("");
  const [moveRow, setMoveRow] = useState<Row | null>(null);
  const [moveTarget, setMoveTarget] = useState("");
  const [moveVendorQueue, setMoveVendorQueue] = useState("");
  const [moveBusy, setMoveBusy] = useState(false);
  const [moveFeedback, setMoveFeedback] = useState("");
  const [itemActionRow, setItemActionRow] = useState<Row | null>(null);
  const [itemActionSelected, setItemActionSelected] = useState<number[]>([]);
  const [itemActionNote, setItemActionNote] = useState("Vaksin lanjutan direncanakan disuntik di Klinik.");
  const [itemActionBusy, setItemActionBusy] = useState(false);
  // V624: independent edit-stage workflow, never route Bazar into legacy Done reversal.
  const [stageCorrectionRow, setStageCorrectionRow] = useState<Row | null>(null);
  const [stageCorrectionMode, setStageCorrectionMode] = useState<"MARK_PENDING_ONLY" | "CORRECT_NOT_INJECTED">("MARK_PENDING_ONLY");
  const [stageCorrectionIds, setStageCorrectionIds] = useState<number[]>([]);
  const [stageCorrectionNote, setStageCorrectionNote] = useState("");
  const [stageCorrectionConfirmed, setStageCorrectionConfirmed] = useState(false);
  const [stageCorrectionBusy, setStageCorrectionBusy] = useState(false);
  const [v6322bSessionReady, setV6322bSessionReady] = useState(false);
  const [v6322bLastSynced, setV6322bLastSynced] = useState("");
  const [v6322bSyncFailed, setV6322bSyncFailed] = useState(false);
  const v6322bRequestSeq = useRef(0);
  const v6322bLatestSession = useRef(sessionFilter);
  const v6322bSilentInFlight = useRef(false);
  const v6322bMutationInFlight = useRef(0);
  const v6322bUnsafeToPoll = useRef(false);
  v6322bLatestSession.current = sessionFilter;
  // Never refresh over active item work, modal forms, or bulk selections.
  v6322bUnsafeToPoll.current = loading || bulkBusy || moveBusy || itemActionBusy || stageCorrectionBusy ||
    Boolean(cancelRowId || editingStageRow || moveRow || itemActionRow || stageCorrectionRow || selectedRows.length);

  async function loadRows(silent = false) {
    if (silent && v6322bSilentInFlight.current) return;
    const requestSeq = ++v6322bRequestSeq.current;
    const requestedSession = sessionFilter;
    if (silent) v6322bSilentInFlight.current = true;
    else {
      setLoading(true);
      setMessage("Memuat data validasi...");
    }
    try {
      const params = new URLSearchParams();
      if (requestedSession !== "all") params.set("session_id", requestedSession);
      const res = await fetch(`/api/vaccination/validation${params.toString() ? `?${params.toString()}` : ""}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`Gagal membaca validasi (HTTP ${res.status}).`);
      const json = await res.json();
      if (!json.ok) throw new Error(json.message || "Gagal memuat validasi.");
      // Ignore out-of-order requests and responses from an old Session.
      if (requestSeq !== v6322bRequestSeq.current || requestedSession !== v6322bLatestSession.current) return;
      // A background response must never overwrite an ongoing clinical action.
      if (silent && (v6322bUnsafeToPoll.current || v6322bMutationInFlight.current > 0)) return;
      setRows(json.rows || []);
      setMovedHistoryRows(Array.isArray(json.moved_rows) ? json.moved_rows : []);
      setMoveCandidateRows(Array.isArray(json.move_candidates) ? json.move_candidates : []);
      setCancelledHistoryRows(Array.isArray(json.cancelled_rows) ? json.cancelled_rows : []);
      setSessionOptions(Array.isArray(json.sessions) ? json.sessions : []);
      setSessionLocations(
        Array.from(
          new Set(
            (Array.isArray(json.session_locations) ? json.session_locations : [])
              .map((session: any) => clean(session?.location))
              .filter((location: string) => location && location !== "-")
          )
        ) as string[]
      );
      setV6322bLastSynced(new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
      setV6322bSyncFailed(false);
      if (!silent) setMessage(`Data validasi dimuat: ${(json.rows || []).length} layanan.`);
    } catch (error: any) {
      if (requestSeq === v6322bRequestSeq.current && requestedSession === v6322bLatestSession.current) {
        if (silent) setV6322bSyncFailed(true);
        else setMessage(error?.message || "Gagal memuat validasi.");
      }
    } finally {
      if (silent) v6322bSilentInFlight.current = false;
      else if (requestSeq === v6322bRequestSeq.current) setLoading(false);
    }
  }

  // Restore only the selected Session ID, never medical records, on page reload.
  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(V6322B_SESSION_KEY) || "";
      if (/^[1-9][0-9]*$/.test(saved)) setSessionFilter(saved);
    } catch { /* No storage permission: use manual selector as before. */ }
    setV6322bSessionReady(true);
  }, []);

  useEffect(() => {
    if (!v6322bSessionReady) return;
    try {
      if (sessionFilter === "all") window.sessionStorage.removeItem(V6322B_SESSION_KEY);
      else window.sessionStorage.setItem(V6322B_SESSION_KEY, sessionFilter);
    } catch { /* Preference persistence is optional. */ }
  }, [sessionFilter, v6322bSessionReady]);

  useEffect(() => {
    if (!v6322bSessionReady) return;
    void loadRows();
  }, [sessionFilter, v6322bSessionReady]);

  useEffect(() => {
    if (!v6322bSessionReady || sessionFilter === "all") return;
    const refreshWhenSafe = () => {
      if (document.visibilityState !== "visible" || v6322bUnsafeToPoll.current ||
          v6322bMutationInFlight.current > 0 || v6322bSilentInFlight.current) return;
      const focused = document.activeElement;
      // Do not interrupt active typing (search, notes or form fields).
      if (focused instanceof HTMLTextAreaElement ||
          (focused instanceof HTMLInputElement && !["checkbox", "radio", "button"].includes(focused.type)) ||
          (focused instanceof HTMLElement && focused.isContentEditable)) return;
      void loadRows(true);
    };
    const intervalId = window.setInterval(refreshWhenSafe, V6322B_POLL_INTERVAL_MS);
    window.addEventListener("focus", refreshWhenSafe);
    document.addEventListener("visibilitychange", refreshWhenSafe);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshWhenSafe);
      document.removeEventListener("visibilitychange", refreshWhenSafe);
    };
  }, [sessionFilter, v6322bSessionReady]);

  const companyOptions = useMemo<string[]>(() =>
    Array.from(
      new Set<string>(
        sessionOptions.map((item) => clean(item.company_name)).filter((value): value is string => Boolean(value)),
      ),
    ).sort((a, b) => a.localeCompare(b, "id")),
  [sessionOptions]);

  const visibleSessionOptions = useMemo(() => {
    const query = clean(sessionSearchQuery).toLocaleLowerCase("id-ID");
    return sessionOptions
      .filter((item) => companyFilter === "all" || clean(item.company_name) === companyFilter)
      .filter((item) => {
        if (!query) return true;
        // The active selection remains in the select even if it does not match
        // the keyword, so typing never silently changes the locked Session.
        if (String(item.session_id) === String(sessionFilter)) return true;
        const fields: Record<string, string> = {
          session_name: clean(item.session_name),
          location: clean(item.location),
          session_date: clean(item.session_date),
          session_id: String(item.session_id),
        };
        const searchable = sessionSearchField === "all"
          ? Object.values(fields)
          : [fields[sessionSearchField] || ""];
        return searchable.some((value) => value.toLocaleLowerCase("id-ID").includes(query));
      })
      .sort((a, b) => `${b.session_date || ""}${b.session_id}`.localeCompare(`${a.session_date || ""}${a.session_id}`));
  }, [companyFilter, sessionOptions, sessionFilter, sessionSearchField, sessionSearchQuery]);

  const selectedSession = useMemo(() =>
    sessionOptions.find((item) => String(item.session_id) === String(sessionFilter)) || null,
  [sessionFilter, sessionOptions]);
  const selectedFlow = selectedSession?.existing_flow_config || null;
  const selectedLegacyQueue = selectedFlow?.queue !== false;
  const selectedHealthdayQueue = selectedFlow?.queue_healthday === undefined
    ? selectedLegacyQueue
    : selectedFlow?.queue_healthday !== false;
  const selectedBazarQueue = selectedFlow?.queue_bazar === undefined
    ? selectedLegacyQueue
    : selectedFlow?.queue_bazar !== false;
  const recordOnlyMode = Boolean(selectedSession) && (!selectedHealthdayQueue || !selectedBazarQueue);

  const locations = useMemo(() => {
    return Array.from(
      new Set([
        ...sessionLocations,
        ...rows.map((row) => clean(row.location)).filter((value) => value && value !== "-"),
      ])
    ).sort((a, b) => a.localeCompare(b));
  }, [rows, sessionLocations]);

  const filteredGroups = useMemo(() => {
    const keyword = filter.toLowerCase().trim();

    const matches = (row: Row) => {
      const productText = (row.products || [])
        .map((item) => [item.vaccine_name, item.lot_number, item.dose_number, item.administered_by].filter(Boolean).join(" "))
        .join(" ");
      const haystack = [
        row.patient_name,
        row.doctor_name,
        row.queue_number,
        row.employee_id,
        row.payment_method,
        row.company_name,
        row.product_name,
        row.lot_number,
        row.note,
        row.print_status,
        row.validation_status,
        row.location,
        row.session_name,
        productText,
      ].map((value) => clean(value).toLowerCase()).join(" ");

      const companyOk = companyFilter === "all" || clean(row.company_name) === companyFilter;
      const sessionOk = sessionFilter === "all" || String(row.session_id || "") === sessionFilter;
      const locationOk = locationFilter === "all" || clean(row.location) === locationFilter;
      const serviceOk = serviceFilter === "all" || clean(row.validation_service_mode).toUpperCase() === serviceFilter;
      const effectiveDate = dateKey(row.session_date || row.products?.[0]?.administered_at);
      const fromOk = !dateFrom || (effectiveDate && effectiveDate >= dateFrom);
      const toOk = !dateTo || (effectiveDate && effectiveDate <= dateTo);
      const searchOk = !keyword || haystack.includes(keyword);

      return companyOk && sessionOk && locationOk && serviceOk && fromOk && toOk && searchOk;
    };
    return {
      shown: rows.filter(matches),
      moved: movedHistoryRows.filter(matches),
      moveCandidates: moveCandidateRows.filter(matches),
      cancelled: cancelledHistoryRows.filter(matches),
    };
  }, [companyFilter, dateFrom, dateTo, filter, locationFilter, rows, movedHistoryRows, moveCandidateRows, cancelledHistoryRows, serviceFilter, sessionFilter]);
  const shown = filteredGroups.shown;
  const movedShown = filteredGroups.moved;
  const moveCandidatesShown = filteredGroups.moveCandidates;
  const cancelledShown = filteredGroups.cancelled;
  const allValidationShown = useMemo(() => {
    const unique = new Map<string, Row>();
    for (const row of [...shown, ...moveCandidatesShown, ...movedShown, ...cancelledShown]) unique.set(rowStateKey(row), row);
    return Array.from(unique.values());
  }, [shown, moveCandidatesShown, movedShown, cancelledShown]);

  const pendingShown = useMemo(() => shown.filter((row) => clean(row.validation_status).toUpperCase() !== "DONE"), [shown]);
  const doneShown = useMemo(() => shown.filter((row) => clean(row.validation_status).toUpperCase() === "DONE"), [shown]);

  function runExport(targetRows: Row[], label: string) {
    if (!exportValidationRows(targetRows, label)) setMessage("Tidak ada data sesuai filter untuk diekspor.");
  }

  async function update(row: Row, action: string, note?: string) {
    if (isBazarItemRow(row) && ["DONE", "SELESAI", "VALIDATED", "BATAL", "CANCELLED", "MOVE_TO_CLINIC", "PENDING_VALIDATION"].includes(action)) {
      setMessage("Untuk transaksi Bazar gunakan Kelola Tindakan per item. Tidak ada perubahan data.");
      return;
    }
    // V6347: this is a clinical attestation, never a payment/queue completion.
    const isExternalHealthdayDone = action === "DONE" &&
      clean(row.validation_service_mode).toUpperCase() === "HEALTHDAY" && row.internal_queue_enabled === false;
    if (isExternalHealthdayDone && !window.confirm(
      `KONFIRMASI SUNTIKAN HEALTHDAY\n\n${row.patient_name || "Peserta"}\n${(row.products || []).filter((item) => clean(item.service_mode).toUpperCase() === "HEALTHDAY").map((item) => `${item.vaccine_name || "Vaksin"} · Lot ${item.lot_number || "-"}`).join("\n")}\n\nVaksin benar-benar sudah diberikan? Ini akan mencatat record klinis dan pemakaian stok HEALTHDAY saja, bukan pembayaran Bazar.`
    )) return;
    v6322bMutationInFlight.current += 1;
    setMessage("Mengubah status...");
    try {
      const res = await fetch("/api/vaccination/validation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ id: row.id, action, actor, note, service_mode: row.validation_service_mode,
          confirmation: isExternalHealthdayDone ? "ADMINISTERED_CONFIRMED" : undefined }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.message || "Gagal update status.");
      await loadRows();
    } catch (error: any) {
      setMessage(error?.message || "Gagal update status.");
    } finally {
      v6322bMutationInFlight.current = Math.max(0, v6322bMutationInFlight.current - 1);
    }
  }

  function openItemActions(row: Row) {
    setItemActionRow(row);
    setItemActionSelected([]);
    setItemActionNote("Vaksin lanjutan direncanakan disuntik di Klinik.");
    setMessage("");
  }

  async function submitItemAction(operation: "DONE_SELECTED" | "DONE_ALL" | "MOVE_CLINIC_SELECTED") {
    if (!itemActionRow || itemActionBusy) return;
    const eligible = waitingBazarItems(itemActionRow);
    const ids = operation === "DONE_ALL"
      ? eligible.map((item) => Number(item.item_id))
      : itemActionSelected.filter((id) => eligible.some((item) => Number(item.item_id) === id));
    if (!ids.length) { setMessage("Tidak ada item WAITING yang dapat diproses."); return; }
    if (operation === "MOVE_CLINIC_SELECTED" && clean(itemActionNote).length < 5) {
      setMessage("Alasan pindah Klinik wajib diisi."); return;
    }
    const label = eligible.filter((item) => ids.includes(Number(item.item_id)))
      .map((item) => `${item.vaccine_name || "Vaksin"} — dosis ${item.dose_number || 1}`).join("; ");
    const done = operation !== "MOVE_CLINIC_SELECTED";
    if (!window.confirm(done
      ? `KONFIRMASI SUNTIKAN: benar-benar sudah diberikan saat ini?\n\n${label}\n\nSemua item terpilih diproses sekaligus; jangan pilih dosis mendatang.`
      : `Pindahkan HANYA item berikut ke Klinik, tanpa catatan suntikan atau pengurangan stok?\n\n${label}`)) return;
    setItemActionBusy(true);
    setMessage(done ? "Memvalidasi Lot dan stok terpilih..." : "Mencatat pindah Klinik per item...");
    try {
      const res = await fetchWithTimeout("/api/vaccination/validation", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({
          id: itemActionRow.id, service_mode: "BAZAR", actor, item_ids: ids,
          action: done ? "V623_BAZAR_DONE_SELECTED" : "V623_BAZAR_MOVE_CLINIC_SELECTED",
          confirmation: done ? "ADMINISTERED_CONFIRMED" : "",
          note: done ? "Tindakan sudah dikonfirmasi oleh petugas" : clean(itemActionNote),
        }),
      }, 35000);
      const output = await res.json().catch(() => ({}));
      if (!res.ok || !output.ok) throw new Error(output.message || "Aksi per item gagal.");
      setItemActionRow(null);
      setItemActionSelected([]);
      await loadRows();
      setMessage(output.message || "Tindakan per item berhasil.");
    } catch (error: any) {
      await loadRows();
      setItemActionRow(null);
      setMessage(error?.name === "AbortError"
        ? "Request timeout. Cek ulang status item & movement sebelum mencoba lagi, agar tidak double."
        : (error?.message || "Gagal memproses item."));
    } finally { setItemActionBusy(false); }
  }

  function correctionEligibleItems(row: Row, mode: "MARK_PENDING_ONLY" | "CORRECT_NOT_INJECTED") {
    return (row.products || []).filter((item) => {
      if (clean(item.service_mode).toUpperCase() !== "BAZAR" || Number(item.item_id || 0) < 1 || item.moved_to_clinic) return false;
      const status = clean(item.status).toUpperCase();
      return mode === "MARK_PENDING_ONLY"
        ? status === "WAITING" && !Number(item.record_id || 0) && !item.administered_at
        : status === "ADMINISTERED" && Number(item.record_id || 0) > 0 && Boolean(item.administered_at);
    });
  }

  function openStageCorrection(row: Row) {
    const mode = correctionEligibleItems(row, "MARK_PENDING_ONLY").length
      ? "MARK_PENDING_ONLY" : "CORRECT_NOT_INJECTED";
    setStageCorrectionRow(row);
    setStageCorrectionMode(mode);
    setStageCorrectionIds([]);
    setStageCorrectionNote("");
    setStageCorrectionConfirmed(false);
    setMessage("");
  }

  async function submitStageCorrection() {
    if (!stageCorrectionRow || stageCorrectionBusy) return;
    const eligible = correctionEligibleItems(stageCorrectionRow, stageCorrectionMode);
    const ids = stageCorrectionIds.filter((id) => eligible.some((item) => Number(item.item_id) === id));
    if (!ids.length) { setMessage("Pilih item Bazar yang ingin dikoreksi."); return; }
    if (clean(stageCorrectionNote).length < 15) { setMessage("Tuliskan alasan koreksi minimal 15 karakter."); return; }
    if (stageCorrectionMode === "CORRECT_NOT_INJECTED" && !stageCorrectionConfirmed) {
      setMessage("Konfirmasi bahwa vaksin BELUM diberikan secara fisik wajib dicentang."); return;
    }
    const labels = eligible.filter((item) => ids.includes(Number(item.item_id)))
      .map((item) => `${item.vaccine_name || "Vaksin"} · dosis ${item.dose_number || 1}`).join("; ");
    if (!window.confirm(stageCorrectionMode === "CORRECT_NOT_INJECTED"
      ? `KOREKSI RECORD KLINIS — TIDAK DAPAT DIANGGAP BUKAN SUNTIKAN TANPA VERIFIKASI PETUGAS MEDIS.\n\nYakin vaksin berikut BELUM disuntik?\n${labels}\n\nRecord asli akan VOIDED dengan jejak audit; pemakaian stok item terpilih dikembalikan. Pembayaran tetap.`
      : `Pastikan item berikut belum disuntik dan hanya akan dijadwalkan.\n${labels}\n\nTidak ada perubahan stok atau pembayaran.`)) return;
    setStageCorrectionBusy(true);
    setMessage("Memvalidasi koreksi stage per item...");
    try {
      const res = await fetchWithTimeout("/api/vaccination/validation", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ id: stageCorrectionRow.id, service_mode: "BAZAR", actor,
          action: "V624_BAZAR_STAGE_CORRECTION", stage_action: stageCorrectionMode,
          item_ids: ids, note: clean(stageCorrectionNote),
          clinically_confirmed_not_injected: stageCorrectionMode === "CORRECT_NOT_INJECTED" && stageCorrectionConfirmed }),
      }, 35000);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "Koreksi stage ditolak.");
      setStageCorrectionRow(null);
      setStageCorrectionIds([]);
      await loadRows();
      setMessage(data.message || "Status diperbarui.");
    } catch (error: any) {
      await loadRows();
      setStageCorrectionRow(null);
      setMessage(error?.name === "AbortError"
        ? "Timeout; cek ulang item/Inventory sebelum mencoba lagi. Jangan melakukan reversal dua kali."
        : (error?.message || "Koreksi gagal."));
    } finally { setStageCorrectionBusy(false); }
  }

  function openStageEdit(row: Row) {
    setEditingStageRow(row);
    setEditingStageValue(clean(row.validation_status).toUpperCase() === "DONE" ? "DONE" : "PENDING_VALIDATION");
    setEditingStageNote("");
  }

  async function saveStageEdit() {
    if (!editingStageRow) return;
    const target = editingStageValue;
    if (target === "CANCELLED" && !clean(editingStageNote)) {
      setMessage("Alasan Cancel wajib diisi.");
      return;
    }
    const action = target === "DONE" ? "DONE" : target === "CANCELLED" ? "BATAL" : "PENDING_VALIDATION";
    await update(editingStageRow, action, editingStageNote);
    setEditingStageRow(null);
    setEditingStageNote("");
  }

  function openMove(row: Row) {
    setMoveRow(row);
    setMoveTarget("");
    setMoveVendorQueue("");
    setMoveFeedback("");
    setMessage("");
  }

  function targetQueueEnabled(session: SessionOption | null, serviceMode: string) {
    if (!session) return true;
    const flow = session.existing_flow_config || {};
    const legacy = flow?.queue !== false;
    return serviceMode === "BAZAR"
      ? (flow?.queue_bazar === undefined ? legacy : flow?.queue_bazar !== false)
      : (flow?.queue_healthday === undefined ? legacy : flow?.queue_healthday !== false);
  }

  async function submitMove() {
    if (!moveRow || moveBusy) return;
    if (!moveTarget) {
      setMoveFeedback("Pilih tujuan pindah lokasi terlebih dahulu.");
      return;
    }
    const serviceMode = clean(moveRow.validation_service_mode).toUpperCase() === "BAZAR" ? "BAZAR" : "HEALTHDAY";
    setMoveBusy(true);
    setMoveFeedback("Memeriksa Session tujuan...");
    setMessage("");
    try {
      if (moveTarget === "CLINIC") {
        const note = `Pindah lokasi layanan dari ${clean(moveRow.location) || clean(moveRow.session_name) || "Session lama"} ke Vaksin di Klinik`;
        const res = await fetchWithTimeout("/api/vaccination/validation", {
          method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
          body: JSON.stringify({ id: moveRow.id, action: "MOVE_TO_CLINIC", actor, note, service_mode: serviceMode }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.ok) throw new Error(json.message || "Gagal memindahkan layanan ke Klinik.");
        setMoveRow(null);
        setMoveFeedback("");
        await loadRows();
        setMessage(note);
        return;
      }

      const targetSession = sessionOptions.find((item) => String(item.session_id) === String(moveTarget)) || null;
      if (!targetSession) throw new Error("Session tujuan tidak ditemukan.");
      if (clean(targetSession.company_name) && clean(moveRow.company_name) && clean(targetSession.company_name) !== clean(moveRow.company_name)) {
        throw new Error("Session tujuan harus berada pada perusahaan yang sama.");
      }
      if (!targetQueueEnabled(targetSession, serviceMode) && !clean(moveVendorQueue)) {
        throw new Error(`Nomor Antrean Vendor ${serviceMode === "BAZAR" ? "Bazar" : "Healthday"} wajib diisi untuk Session tujuan ini.`);
      }

      const optionsRes = await fetchWithTimeout(`/api/vaccination/validation?action=move-options&session_id=${encodeURIComponent(String(targetSession.session_id))}&service_mode=${encodeURIComponent(serviceMode)}`, { cache: "no-store" });
      const optionsJson = await optionsRes.json().catch(() => ({}));
      if (!optionsRes.ok || !optionsJson.ok) throw new Error(optionsJson.message || "Gagal membaca katalog/lot Session tujuan.");
      const targetOptions = Array.isArray(optionsJson.options) ? optionsJson.options : [];
      const sourceProducts = (moveRow.products || []).filter((item) => Number(item.vaccine_id || 0) > 0);
      if (!sourceProducts.length) throw new Error("Produk peserta tidak memiliki Vaccine ID yang dapat dipindahkan.");

      const zeroStockProducts: string[] = [];
      const targetItems = sourceProducts.map((item) => {
        const candidates = targetOptions.filter((option: any) => Number(option.vaccine_id || 0) === Number(item.vaccine_id || 0));
        const exact = candidates.find((option: any) => clean(option.lot_number).toLowerCase() === clean(item.lot_number).toLowerCase());
        const selected = exact || candidates.sort((a: any, b: any) => Number(b.remaining || 0) - Number(a.remaining || 0))[0];
        if (!selected) {
          throw new Error(`${item.vaccine_name || "Produk"} belum memiliki katalog/Lot ${serviceMode === "BAZAR" ? "Bazar" : "Healthday"} di Session tujuan.`);
        }
        if (Number(selected.remaining || 0) <= 0) zeroStockProducts.push(item.vaccine_name || "Produk");
        return {
          vaccineId: Number(item.vaccine_id),
          lotId: Number(selected.lot_id),
          doseNumber: Math.max(1, Number(item.dose_number || 1)),
          serviceMode,
          saleMode: clean(item.sale_mode).toUpperCase() === "PACKAGE" ? "PACKAGE" : "NON_PACKAGE",
          packageDoseCount: Math.max(1, Number(item.package_dose_count || 1)),
          salesPriceSnapshot: item.sales_price_snapshot ?? null,
          paymentMethod: clean(item.payment_method || moveRow.payment_method),
          paymentNote: clean(item.payment_note),
        };
      });

      if (zeroStockProducts.length) {
        setMoveFeedback(`Stok Session tujuan saat ini 0 untuk ${Array.from(new Set(zeroStockProducts)).join(", ")}. Peserta tetap dipindahkan ke daftar Session tujuan; stok baru wajib tersedia saat vaksinasi/Done.`);
      } else {
        setMoveFeedback("Katalog/Lot Session tujuan valid. Memindahkan peserta...");
      }

      if (clean(moveRow.validation_status).toUpperCase() === "DONE") {
        const reopenRes = await fetchWithTimeout("/api/vaccination/validation", {
          method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
          body: JSON.stringify({ id: moveRow.id, action: "PENDING_VALIDATION", actor, note: "Persiapan pindah lokasi", service_mode: serviceMode }),
        });
        const reopenJson = await reopenRes.json().catch(() => ({}));
        if (!reopenRes.ok || !reopenJson.ok) throw new Error(reopenJson.message || "Gagal mengembalikan stok sebelum pindah lokasi.");
      }

      const raw: any = moveRow.raw || {};
      const moveRes = await fetchWithTimeout("/api/vaccination/register", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({
          validationMove: true,
          moveFromRegistrationId: moveRow.id,
          sessionId: Number(targetSession.session_id),
          participantName: moveRow.patient_name,
          participantId: raw.participant_id || null,
          historyPersonId: raw.history_person_id || null,
          parentHistoryPersonId: raw.parent_history_person_id || null,
          familyRole: raw.family_role || "PARENT",
          employeeId: moveRow.employee_id || raw.employee_id || "",
          nik: raw.nik || "",
          email: raw.email || "",
          phone: raw.phone || "",
          department: raw.department || "",
          companyName: targetSession.company_name || moveRow.company_name || "",
          serviceMode,
          externalQueueNumber: clean(moveVendorQueue),
          paymentMethod: clean(moveRow.payment_method),
          items: targetItems,
        }),
      }, 25000);
      const moveJson = await moveRes.json().catch(() => ({}));
      if (!moveRes.ok || !moveJson.ok) throw new Error(moveJson.message || "Pindah lokasi gagal.");
      const oldLocation = clean(moveRow.location) || clean(moveRow.session_name) || "Session lama";
      const newLocation = clean(targetSession.location) || clean(targetSession.session_name) || `Session ${targetSession.session_id}`;
      setMoveRow(null);
      setMoveFeedback("");
      await loadRows();
      setMessage(`Pindah Lokasi Layanan dari ${oldLocation} ke ${newLocation} berhasil.`);
    } catch (error: any) {
      const text = error?.name === "AbortError"
        ? "Proses pindah lokasi timeout. Tidak ada konfirmasi perubahan; refresh dan cek daftar Session tujuan sebelum mencoba lagi."
        : (error?.message || "Pindah lokasi gagal.");
      setMoveFeedback(`Gagal: ${text}`);
      setMessage(text);
      await loadRows();
    } finally {
      setMoveBusy(false);
    }
  }

  function toggleSelected(row: Row) {
    const key = rowStateKey(row);
    setSelectedRows((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  }

  function toggleAllPending() {
    const keys = pendingShown.filter((row) => !isBazarItemRow(row)).map(rowStateKey);
    const allSelected = keys.length > 0 && keys.every((key) => selectedRows.includes(key));
    setSelectedRows(allSelected ? selectedRows.filter((key) => !keys.includes(key)) : Array.from(new Set([...selectedRows, ...keys])));
  }

  async function bulkUpdate(action: "DONE" | "BATAL") {
    const targets = pendingShown.filter((row) => selectedRows.includes(rowStateKey(row)));
    if (targets.some(isBazarItemRow)) {
      setMessage("Bulk Done/Cancel Bazar tidak diizinkan. Gunakan Kelola Tindakan per item agar stok & riwayat aman.");
      return;
    }
    if (!targets.length) {
      setMessage("Pilih minimal satu peserta terlebih dahulu.");
      return;
    }
    if (action === "DONE" && targets.some((row) =>
      clean(row.validation_service_mode).toUpperCase() === "HEALTHDAY" &&
      clean(row.raw?.patient_service_status).toUpperCase() === "COMBINATION")) {
      setMessage("DONE massal untuk Healthday + Bazar tidak diizinkan. Konfirmasi suntikan tiap peserta dari tombol Done pada baris Healthday.");
      return;
    }
    let note = "";
    if (action === "BATAL") {
      note = clean(window.prompt(`Alasan cancel untuk ${targets.length} peserta:`) || "");
      if (!note) return;
    }
    if (!window.confirm(`${action === "DONE" ? "Tandai Done" : "Cancel"} ${targets.length} peserta terpilih?`)) return;
    setBulkBusy(true);
    setMessage(`Memproses ${targets.length} peserta...`);
    try {
      for (const row of targets) {
        const res = await fetch("/api/vaccination/validation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({ id: row.id, action, actor, note, service_mode: row.validation_service_mode }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.ok) throw new Error(`${row.patient_name || "Peserta"}: ${json.message || "Gagal update status."}`);
      }
      setSelectedRows([]);
      await loadRows();
      setMessage(`${targets.length} peserta berhasil diperbarui.`);
    } catch (error: any) {
      setMessage(error?.message || "Bulk action gagal.");
      await loadRows();
    } finally {
      setBulkBusy(false);
    }
  }

  async function handlePrint(row: Row) {
    if (isBazarItemRow(row) && waitingBazarItems(row).length && recordIds(row).length === 0) {
      setMessage("Label untuk item belum disuntik tidak dapat membuat record ADMINISTERED. Selesaikan atau pindahkan tindakan per item dahulu.");
      return;
    }
    // Popup dibuka sinkron dari click agar Chrome tidak memblokir setelah request async.
    const printWindow = window.open("about:blank", "_blank", "width=520,height=720");
    if (!printWindow) {
      setMessage("Popup print diblokir browser. Izinkan popup lalu coba lagi.");
      return;
    }

    printWindow.document.open();
    printWindow.document.write(
      "<!doctype html><html><head><meta charset='utf-8'><title>Menyiapkan Label</title></head><body style='font-family:Arial,sans-serif;padding:18px'><b>Menyiapkan label vaksin...</b></body></html>"
    );
    printWindow.document.close();

    try {
      let ids = recordIds(row);
      let url = stickerUrlFor(row);

      // Legacy/test data bisa sudah PENDING_VALIDATION tetapi belum punya vaccination_records.
      // Buat record label dari registration_items TANPA mengurangi stok lagi.
      if (!url) {
        setMessage(`Membuat record label untuk ${row.patient_name || "peserta"}...`);
        const res = await fetch("/api/vaccination/validation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({ id: row.id, action: "ENSURE_LABEL_RECORDS", actor }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.message || "Gagal menyiapkan record label.");

        ids = Array.isArray(json.record_ids)
          ? json.record_ids.map(Number).filter((id: number) => Number.isFinite(id) && id > 0)
          : [];
        url = clean(json.stickerUrl);

        if (!url && ids.length) {
          url = ids.length === 1
            ? `/vaccination/sticker/${ids[0]}`
            : `/vaccination/sticker/bulk?ids=${encodeURIComponent(ids.join(","))}`;
        }
      }

      if (!url) throw new Error("URL sticker belum tersedia setelah record label disiapkan.");

      // Hasil akhir tetap route Sticker V146 yang SAMA dengan Administered.
      printWindow.location.replace(url);
      printWindow.focus();
      setMessage(`${ids.length || recordIds(row).length} label dibuka dengan layout Administered.`);
      await update(row, "PRINTED");
    } catch (error: any) {
      if (!printWindow.closed) printWindow.close();
      setMessage(error?.message || "Gagal menyiapkan label vaksin.");
    }
  }

  async function saveStatus(row: Row) {
    if (isBazarItemRow(row)) { setMessage("Gunakan Kelola Tindakan Bazar per item."); return; }
    const key = rowStateKey(row);
    const status = draft[key] || "";
    if (!status) {
      setMessage("Pilih status dulu: Selesai atau Batal.");
      return;
    }
    if (status === "BATAL" && !clean(notes[key])) {
      setMessage("Note wajib diisi jika status Batal.");
      return;
    }
    await update(row, status, notes[key]);
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-8">
      <section className="mx-auto max-w-7xl rounded-[28px] border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div>
            <h1 className="text-3xl font-black tracking-tight text-slate-950">Tim Validasi</h1>
            <p className="mt-2 text-sm font-semibold text-slate-500">
              {recordOnlyMode
                ? "Validasi peserta yang menggunakan nomor antrean vendor. Perbarui status peserta melalui aksi yang tersedia."
                : "Peserta yang sudah selesai tindakan dokter dan menunggu print label/final validasi."}
            </p>
          </div>
          <a href="/vaccination" className="rounded-2xl border border-slate-200 bg-white px-5 py-3 text-sm font-black text-slate-800">☰ Menu Vaksinasi</a>
        </div>

        <div className="mt-6 rounded-2xl border border-cyan-100 bg-cyan-50/50 p-4">
          <div className="mb-3 grid gap-2 md:grid-cols-[190px_minmax(200px,1fr)_auto] md:items-center">
            <select
              aria-label="Pilih field pencarian Session"
              className="min-w-0 rounded-xl border border-cyan-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-800"
              disabled={contextLocked}
              value={sessionSearchField}
              onChange={(e) => setSessionSearchField(e.target.value)}
            >
              <option value="all">Semua field Session</option>
              <option value="session_name">Nama Session</option>
              <option value="location">Lokasi</option>
              <option value="session_date">Tanggal Session</option>
              <option value="session_id">ID Session</option>
            </select>
            <input
              type="search"
              aria-label="Cari Session berdasarkan field yang dipilih"
              className="min-w-0 rounded-xl border border-cyan-200 bg-white px-3 py-2.5 text-sm font-semibold outline-none focus:border-blue-500"
              placeholder="Ketik untuk menyaring pilihan Session..."
              disabled={contextLocked}
              value={sessionSearchQuery}
              onChange={(e) => setSessionSearchQuery(e.target.value)}
            />
            <span className="text-xs font-bold text-slate-600">{visibleSessionOptions.length} pilihan Session</span>
          </div>
          <div className="grid gap-3 lg:grid-cols-[220px_minmax(280px,1fr)_auto]">
            <select
              className="rounded-xl border bg-white px-3 py-3 text-sm font-black"
              value={companyFilter}
              disabled={contextLocked}
              onChange={(e) => { setCompanyFilter(e.target.value); setSessionFilter("all"); }}
            >
              <option value="all">Semua Perusahaan</option>
              {companyOptions.map((company) => <option key={company} value={company}>{company}</option>)}
            </select>
            <select
              className="rounded-xl border bg-white px-3 py-3 text-sm font-black"
              value={sessionFilter}
              disabled={contextLocked}
              onChange={(e) => setSessionFilter(e.target.value)}
            >
              <option value="all">Semua Session</option>
              {visibleSessionOptions.length === 0 && sessionSearchQuery.trim() ? <option disabled value="__no_match">Tidak ada Session cocok</option> : null}
              {visibleSessionOptions.map((session) => (
                <option key={session.session_id} value={session.session_id}>
                  {session.session_name}{session.location ? ` · ${session.location}` : ""}{session.session_date ? ` · ${session.session_date}` : ""}
                </option>
              ))}
            </select>
            <label className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-black ${contextLocked ? "border-amber-200 bg-amber-50 text-amber-800" : "bg-white text-slate-700"}`}>
              <input type="checkbox" checked={contextLocked} onChange={(e) => setContextLocked(e.target.checked)} />
              Kunci Pilihan
            </label>
          </div>
          <div className="mt-2 text-xs font-bold text-slate-600">
            {selectedSession
              ? `${recordOnlyMode ? "Pencatatan / Antrean Vendor" : "Antrean Internal"} · ${selectedSession.session_name}`
              : "Pilih Session untuk mengunci meja validasi pada satu event."}
          </div>
          <div className="mt-1 text-xs font-semibold text-slate-500">
            {sessionFilter === "all" ? "Pilih satu Session agar data dapat diperbarui otomatis." :
              `Auto-update setiap 15 detik ketika aman${v6322bLastSynced ? ` · Sinkron ${v6322bLastSynced}` : ""}${v6322bSyncFailed ? " · Sinkronisasi terakhir gagal, akan dicoba ulang" : ""}.`}
          </div>
        </div>

        <div className="mt-6 grid gap-3 lg:grid-cols-7">
          <input className="rounded-2xl border border-slate-200 px-4 py-3 font-bold outline-none lg:col-span-2" placeholder="Cari pasien / dokter / produk / lot / lokasi" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <select className="rounded-2xl border border-slate-200 px-4 py-3 font-bold outline-none" value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)}>
            <option value="all">Semua Lokasi</option>
            {locations.map((location) => <option key={location} value={location}>{location}</option>)}
          </select>
          <select className="rounded-2xl border border-slate-200 px-4 py-3 font-bold outline-none" value={serviceFilter} onChange={(e) => setServiceFilter(e.target.value)}>
            <option value="all">Healthday + Bazar</option>
            <option value="HEALTHDAY">Healthday</option>
            <option value="BAZAR">Bazar</option>
          </select>
          <input type="date" className="rounded-2xl border border-slate-200 px-4 py-3 font-bold outline-none" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} title="Tanggal mulai" />
          <input type="date" className="rounded-2xl border border-slate-200 px-4 py-3 font-bold outline-none" value={dateTo} onChange={(e) => setDateTo(e.target.value)} title="Tanggal akhir" />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => void loadRows()} className="rounded-2xl bg-blue-600 px-4 py-3 text-sm font-black text-white">{loading ? "Memuat..." : "Refresh"}</button>
            <button type="button" onClick={() => runExport(allValidationShown, "semua-validasi")} className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-black text-emerald-700">Export Semua Validasi</button>
          </div>
        </div>

        <div className="mt-3 grid gap-3 md:grid-cols-[1fr_auto]">
          <input className="rounded-2xl border border-slate-200 px-4 py-3 font-bold outline-none" placeholder="Nama petugas validasi" value={actor} onChange={(e) => setActor(e.target.value)} />
          <div className="rounded-2xl bg-slate-100 px-4 py-3 text-sm font-black text-slate-700">
            Menunggu {pendingShown.length} · Selesai {doneShown.length} · Total {shown.length}
          </div>
        </div>

        {message ? <div className="mt-4 rounded-2xl bg-blue-50 p-4 text-sm font-bold text-blue-700">{message}</div> : null}
      </section>

      {moveCandidatesShown.length ? (
        <section className="mx-auto mt-6 max-w-7xl overflow-hidden rounded-[28px] border border-amber-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-amber-50 px-5 py-4">
            <div><div className="font-black text-amber-950">Bazar terbayar — belum masuk Validasi</div>
              <div className="mt-1 text-xs font-semibold text-amber-900">Belum disuntik dan belum memiliki catatan pindah. Untuk kasus yang dikonfirmasi pindah ke Klinik, gunakan tombol Pindah Lokasi. Tidak tersedia tombol Done.</div>
            </div>
            <div className="rounded-full border border-amber-200 bg-white px-3 py-1 text-xs font-black text-amber-800">{moveCandidatesShown.length} transaksi</div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] border-collapse text-left text-sm">
              <thead className="bg-amber-50/40 text-xs font-black uppercase tracking-wide text-slate-600"><tr>
                <th className="px-4 py-3">Antrean Bazar</th><th className="px-4 py-3">Peserta</th><th className="px-4 py-3">Produk belum disuntik</th><th className="px-4 py-3">Pembayaran</th><th className="px-4 py-3">Tindakan</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {moveCandidatesShown.map((row) => (
                  <tr key={`move-only-${rowStateKey(row)}`} className="align-top">
                    <td className="px-4 py-4 font-black">{row.queue_number || "-"}</td>
                    <td className="px-4 py-4"><div className="font-black">{row.patient_name || "-"}</div><div className="text-xs text-slate-500">BAZAR · {row.employee_id || "-"}</div></td>
                    <td className="px-4 py-4"><div className="space-y-1">{(row.products || []).map((item, index) => <div key={`pending-move-${rowStateKey(row)}-${index}`} className="rounded bg-slate-50 px-2 py-1 text-xs font-bold">{item.vaccine_name} · Lot {item.lot_number || "-"} · Dosis {item.dose_number || 1}</div>)}</div></td>
                    <td className="px-4 py-4"><div className="font-bold">{paymentMethodLabelV625(row.payment_method)}</div><div className="text-xs text-slate-500">Pembayaran tervalidasi</div></td>
                    <td className="px-4 py-4"><button type="button" onClick={() => openMove(row)} className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-black text-blue-700">Pindah Lokasi</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {recordOnlyMode ? (
        <>
        <section className="mx-auto mt-6 max-w-7xl overflow-hidden rounded-[28px] border border-cyan-100 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-3 border-b bg-cyan-50 px-5 py-4">
            <div>
              <div className="font-black text-slate-900">Menunggu Validasi</div>
              <div className="mt-1 text-xs font-semibold text-slate-500">Peserta yang masih membutuhkan tindakan dari Tim Validasi.</div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {selectedRows.length ? (
                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-cyan-200 bg-white p-2">
                  <span className="px-2 text-xs font-black text-cyan-800">{selectedRows.length} dipilih</span>
                  <button disabled={bulkBusy} type="button" onClick={() => void bulkUpdate("DONE")} className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-black text-white disabled:opacity-50">Done</button>
                  <button disabled={bulkBusy} type="button" onClick={() => void bulkUpdate("BATAL")} className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-black text-rose-700 disabled:opacity-50">Cancel</button>
                  <button disabled={bulkBusy} type="button" onClick={() => setSelectedRows([])} className="rounded-xl border px-3 py-2 text-xs font-black text-slate-600 disabled:opacity-50">Clear</button>
                </div>
              ) : null}
              <button type="button" onClick={() => runExport(pendingShown, "menunggu")} className="rounded-xl border border-cyan-200 bg-white px-3 py-2 text-xs font-black text-cyan-700">Export Menunggu</button>
              <div className="rounded-full border bg-white px-3 py-1 text-xs font-black text-cyan-700">{pendingShown.length} peserta</div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] border-collapse text-left text-sm">
              <thead className="bg-slate-50 text-xs font-black uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="w-12 px-4 py-3"><input aria-label="Pilih semua peserta" type="checkbox" checked={pendingShown.filter((row) => !isBazarItemRow(row)).length > 0 && pendingShown.filter((row) => !isBazarItemRow(row)).every((row) => selectedRows.includes(rowStateKey(row)))} onChange={toggleAllPending} /></th>
                  <th className="px-4 py-3">No. Antrean Vendor</th>
                  <th className="px-4 py-3">Peserta</th>
                  <th className="px-4 py-3">NIK Karyawan / BINUSIAN ID</th>
                  <th className="px-4 py-3">Layanan / Produk</th>
                  <th className="px-4 py-3">Payment Method</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {pendingShown.map((row) => (
                  <tr key={rowStateKey(row)} className="align-top hover:bg-slate-50">
                    <td className="px-4 py-4"><input aria-label={`Pilih ${row.patient_name || "peserta"}`} type="checkbox" disabled={isBazarItemRow(row)} checked={selectedRows.includes(rowStateKey(row))} onChange={() => toggleSelected(row)} /></td>
                    <td className="px-4 py-4"><span className="rounded-xl bg-cyan-50 px-3 py-2 font-black text-cyan-800">{row.queue_number || "-"}</span></td>
                    <td className="px-4 py-4"><div className="font-black">{row.patient_name || "-"}</div><div className="mt-1 text-[11px] font-black text-slate-500">{clean(row.validation_service_mode).toUpperCase() || "-"}</div><div className="mt-1 text-xs text-slate-500">{row.company_name || "-"}</div></td>
                    <td className="px-4 py-4 font-bold">{row.employee_id || "-"}</td>
                    <td className="px-4 py-4">
                      <div className="space-y-1">{(row.products || []).map((item, index) => <div key={`${row.id}-${index}`} className="rounded-lg bg-slate-50 px-2 py-1 text-xs font-bold">{item.vaccine_name || "Vaksin"} · Lot {item.lot_number || "-"} · Dosis {item.dose_number || 1} · {itemStatusLabel(item)}</div>)}</div>
                    </td>
                    <td className="px-4 py-4 font-bold">{paymentMethodLabelV625(row.payment_method)}</td>
                    <td className="px-4 py-4"><span className="rounded-full bg-cyan-50 px-3 py-1 text-xs font-black text-cyan-700">{row.validation_status || row.queue_status || "PENDING"}</span></td>
                    <td className="px-4 py-4">
                      {isBazarItemRow(row) ? (
                        <div className="flex min-w-[180px] flex-wrap gap-2">
                          <button type="button" onClick={() => openItemActions(row)} className="rounded-xl bg-cyan-700 px-3 py-2 text-xs font-black text-white">Kelola Tindakan</button>
                          <button type="button" onClick={() => openStageCorrection(row)} className="rounded-xl border bg-white px-3 py-2 text-xs font-black text-slate-700">Edit Stage</button>
                        </div>
                      ) : (<>
                      <div className="flex min-w-[250px] flex-wrap gap-2">
                        <button type="button" onClick={() => void update(row, "DONE")} className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-black text-white">Done</button>
                        <button type="button" onClick={() => openStageEdit(row)} className="rounded-xl border bg-white px-3 py-2 text-xs font-black text-slate-700">Edit Stage</button>
                        <button type="button" onClick={() => openMove(row)} className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-black text-blue-700">Pindah Lokasi</button>
                        <button type="button" onClick={() => setCancelRowId(cancelRowId === rowStateKey(row) ? null : rowStateKey(row))} className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-black text-rose-700">Cancel</button>
                      </div>
                      {cancelRowId === rowStateKey(row) ? (
                        <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3">
                          <textarea className="min-h-20 w-full rounded-xl border border-rose-200 bg-white px-3 py-2 text-sm font-semibold" placeholder="Alasan cancel wajib diisi" value={notes[rowStateKey(row)] || ""} onChange={(e) => setNotes((prev) => ({ ...prev, [rowStateKey(row)]: e.target.value }))} />
                          <div className="mt-2 flex justify-end gap-2">
                            <button type="button" onClick={() => setCancelRowId(null)} className="rounded-lg border bg-white px-3 py-2 text-xs font-black">Tutup</button>
                            <button type="button" onClick={() => { if (!clean(notes[rowStateKey(row)])) { setMessage("Alasan Cancel wajib diisi."); return; } void update(row, "BATAL", notes[rowStateKey(row)]); setCancelRowId(null); }} className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-black text-white">Simpan Cancel</button>
                          </div>
                        </div>
                      ) : null}
                      </>)}
                    </td>
                  </tr>
                ))}
                {!pendingShown.length ? <tr><td colSpan={8} className="p-8 text-center font-bold text-slate-500">Belum ada peserta menunggu validasi pada Session ini.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mx-auto mt-6 max-w-7xl overflow-hidden rounded-[28px] border border-emerald-100 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-3 bg-emerald-50 px-5 py-4">
            <button type="button" onClick={() => setDoneOpen((value) => !value)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
              <span className="text-lg font-black text-emerald-700">{doneOpen ? "▾" : "▸"}</span>
              <span><span className="block font-black text-slate-900">Sudah Selesai</span><span className="mt-1 block text-xs font-semibold text-slate-500">{doneOpen ? "Klik untuk menutup riwayat selesai." : "Klik untuk melihat riwayat peserta yang sudah selesai."}</span></span>
            </button>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => runExport(doneShown, "selesai")} className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-black text-emerald-700">Export Selesai</button>
              <div className="rounded-full border bg-white px-3 py-1 text-xs font-black text-emerald-700">{doneShown.length} peserta</div>
            </div>
          </div>
          {doneOpen ? <div className="overflow-x-auto border-t">
            <table className="w-full min-w-[1180px] border-collapse text-left text-sm">
              <thead className="bg-slate-50 text-xs font-black uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">No. Antrean Vendor</th>
                  <th className="px-4 py-3">Peserta</th>
                  <th className="px-4 py-3">NIK Karyawan / BINUSIAN ID</th>
                  <th className="px-4 py-3">Layanan / Produk</th>
                  <th className="px-4 py-3">Payment Method</th>
                  <th className="px-4 py-3">Selesai</th>
                  <th className="px-4 py-3">Petugas</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {doneShown.map((row) => (
                  <tr key={`done-${rowStateKey(row)}`} className="align-top hover:bg-slate-50">
                    <td className="px-4 py-4"><span className="rounded-xl bg-slate-100 px-3 py-2 font-black text-slate-700">{row.queue_number || "-"}</span></td>
                    <td className="px-4 py-4"><div className="font-black">{row.patient_name || "-"}</div><div className="mt-1 text-[11px] font-black text-slate-500">{clean(row.validation_service_mode).toUpperCase() || "-"}</div><div className="mt-1 text-xs text-slate-500">{row.company_name || "-"}</div></td>
                    <td className="px-4 py-4 font-bold">{row.employee_id || "-"}</td>
                    <td className="px-4 py-4"><div className="space-y-1">{(row.products || []).map((item, index) => <div key={`done-${rowStateKey(row)}-${index}`} className="rounded-lg bg-slate-50 px-2 py-1 text-xs font-bold">{item.vaccine_name || "Vaksin"} · Lot {item.lot_number || "-"} · Dosis {item.dose_number || 1} · {itemStatusLabel(item)}</div>)}</div></td>
                    <td className="px-4 py-4 font-bold">{paymentMethodLabelV625(row.payment_method)}</td>
                    <td className="px-4 py-4"><div className="font-bold">{fmtDate(row.validated_at) || "-"}</div></td>
                    <td className="px-4 py-4 font-bold">{row.validated_by || "-"}</td>
                    <td className="px-4 py-4"><span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-black text-emerald-700">Selesai</span></td>
                    <td className="px-4 py-4">
                      {isBazarItemRow(row) ? (
                        <div className="flex min-w-[190px] flex-wrap gap-2">
                          <button type="button" onClick={() => openItemActions(row)} className="rounded-xl bg-cyan-700 px-3 py-2 text-xs font-black text-white">Detail Tindakan</button>
                          <button type="button" onClick={() => openStageCorrection(row)} className="rounded-xl border bg-white px-3 py-2 text-xs font-black text-slate-700">Edit Stage</button>
                        </div>
                      ) : (<>
                      <div className="flex min-w-[210px] flex-wrap gap-2">
                        <button type="button" onClick={() => openStageEdit(row)} className="rounded-xl border bg-white px-3 py-2 text-xs font-black text-slate-700">Edit Stage</button>
                        <button type="button" onClick={() => openMove(row)} className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-black text-blue-700">Pindah Lokasi</button>
                        <button type="button" onClick={() => setCancelRowId(cancelRowId === rowStateKey(row) ? null : rowStateKey(row))} className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-black text-rose-700">Cancel</button>
                      </div>
                      {cancelRowId === rowStateKey(row) ? (
                        <div className="mt-2 rounded-2xl border border-rose-200 bg-rose-50 p-3">
                          <textarea className="min-h-20 w-full rounded-xl border border-rose-200 bg-white px-3 py-2 text-sm font-bold outline-none" placeholder="Alasan cancel wajib diisi. Jika stok sudah terpotong, stok akan dikembalikan." value={notes[rowStateKey(row)] || ""} onChange={(e) => setNotes((prev) => ({ ...prev, [rowStateKey(row)]: e.target.value }))} />
                          <div className="mt-2 flex justify-end gap-2"><button type="button" onClick={() => setCancelRowId(null)} className="rounded-lg border bg-white px-3 py-2 text-xs font-black">Tutup</button><button type="button" onClick={() => { if (!clean(notes[rowStateKey(row)])) { setMessage("Alasan Cancel wajib diisi."); return; } void update(row, "BATAL", notes[rowStateKey(row)]); setCancelRowId(null); }} className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-black text-white">Simpan Cancel</button></div>
                        </div>
                      ) : null}
                      </>)}
                    </td>
                  </tr>
                ))}
                {!doneShown.length ? <tr><td colSpan={9} className="px-4 py-8 text-center font-bold text-slate-400">Belum ada peserta selesai sesuai filter.</td></tr> : null}
              </tbody>
            </table>
          </div> : null}
        </section>

        <section className="mx-auto mt-6 max-w-7xl overflow-hidden rounded-[28px] border border-blue-100 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-3 bg-blue-50 px-5 py-4">
            <button type="button" onClick={() => setMovedOpen((value) => !value)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
              <span className="text-lg font-black text-blue-700">{movedOpen ? "▾" : "▸"}</span>
              <span><span className="block font-black text-slate-900">Peserta Pindah Lokasi</span><span className="mt-1 block text-xs font-semibold text-slate-500">{movedOpen ? "Klik untuk menutup riwayat pindah lokasi." : "Klik untuk melihat peserta yang dipindahkan ke Session/lokasi lain atau Klinik."}</span></span>
            </button>
            <div className="rounded-full border bg-white px-3 py-1 text-xs font-black text-blue-700">{movedShown.length} peserta</div>
          </div>
          {movedOpen ? <div className="overflow-x-auto border-t">
            <table className="w-full min-w-[1100px] border-collapse text-left text-sm">
              <thead className="bg-slate-50 text-xs font-black uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Peserta</th><th className="px-4 py-3">NIK / BINUSIAN ID</th><th className="px-4 py-3">Layanan / Produk</th><th className="px-4 py-3">Lokasi Asal</th><th className="px-4 py-3">Riwayat Pindah</th><th className="px-4 py-3">Aksi</th></tr></thead>
              <tbody className="divide-y">
                {movedShown.map((row) => <tr key={`moved-${rowStateKey(row)}`} className="align-top hover:bg-slate-50">
                  <td className="px-4 py-4"><div className="font-black">{row.patient_name || "-"}</div><div className="mt-1 text-xs font-bold text-slate-500">{clean(row.validation_service_mode).toUpperCase() || "-"}</div></td>
                  <td className="px-4 py-4 font-bold">{row.employee_id || "-"}</td>
                  <td className="px-4 py-4"><div className="space-y-1">{(row.products || []).map((item, index) => <div key={`moved-item-${rowStateKey(row)}-${index}`} className="rounded-lg bg-slate-50 px-2 py-1 text-xs font-bold">{item.vaccine_name || "Vaksin"} · Lot {item.lot_number || "-"} · Dosis {item.dose_number || 1} · {itemStatusLabel(item)}</div>)}</div></td>
                  <td className="px-4 py-4"><div className="font-bold">{row.location || "-"}</div><div className="mt-1 text-xs text-slate-500">{row.session_name || "-"}</div></td>
                  <td className="px-4 py-4"><div className="max-w-[360px] rounded-xl bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800">{row.note || "Riwayat pindah lokasi"}</div></td>
                  <td className="px-4 py-4"><button type="button" onClick={() => openStageEdit(row)} className="rounded-xl border bg-white px-3 py-2 text-xs font-black text-slate-700">Edit Stage</button></td>
                </tr>)}
                {!movedShown.length ? <tr><td colSpan={6} className="px-4 py-8 text-center font-bold text-slate-400">Belum ada peserta pindah lokasi pada Session/filter ini.</td></tr> : null}
              </tbody>
            </table>
          </div> : null}
        </section>

        <section className="mx-auto mt-6 max-w-7xl overflow-hidden rounded-[28px] border border-rose-100 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-3 bg-rose-50 px-5 py-4">
            <button type="button" onClick={() => setCancelledOpen((value) => !value)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
              <span className="text-lg font-black text-rose-700">{cancelledOpen ? "▾" : "▸"}</span>
              <span><span className="block font-black text-slate-900">Peserta Cancel</span><span className="mt-1 block text-xs font-semibold text-slate-500">{cancelledOpen ? "Klik untuk menutup riwayat cancel." : "Klik untuk melihat peserta yang dibatalkan beserta alasannya."}</span></span>
            </button>
            <div className="rounded-full border bg-white px-3 py-1 text-xs font-black text-rose-700">{cancelledShown.length} peserta</div>
          </div>
          {cancelledOpen ? <div className="overflow-x-auto border-t">
            <table className="w-full min-w-[1050px] border-collapse text-left text-sm">
              <thead className="bg-slate-50 text-xs font-black uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Peserta</th><th className="px-4 py-3">NIK / BINUSIAN ID</th><th className="px-4 py-3">Layanan / Produk</th><th className="px-4 py-3">Payment</th><th className="px-4 py-3">Alasan Cancel</th><th className="px-4 py-3">Aksi</th></tr></thead>
              <tbody className="divide-y">
                {cancelledShown.map((row) => <tr key={`cancel-${rowStateKey(row)}`} className="align-top hover:bg-slate-50">
                  <td className="px-4 py-4"><div className="font-black">{row.patient_name || "-"}</div><div className="mt-1 text-xs font-bold text-slate-500">{clean(row.validation_service_mode).toUpperCase() || "-"}</div></td>
                  <td className="px-4 py-4 font-bold">{row.employee_id || "-"}</td>
                  <td className="px-4 py-4"><div className="space-y-1">{(row.products || []).map((item, index) => <div key={`cancel-item-${rowStateKey(row)}-${index}`} className="rounded-lg bg-slate-50 px-2 py-1 text-xs font-bold">{item.vaccine_name || "Vaksin"} · Lot {item.lot_number || "-"} · Dosis {item.dose_number || 1} · {itemStatusLabel(item)}</div>)}</div></td>
                  <td className="px-4 py-4 font-bold">{paymentMethodLabelV625(row.payment_method)}</td>
                  <td className="px-4 py-4"><div className="max-w-[360px] rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">{row.note || "-"}</div></td>
                  <td className="px-4 py-4"><button type="button" onClick={() => openStageEdit(row)} className="rounded-xl border bg-white px-3 py-2 text-xs font-black text-slate-700">Edit Stage</button></td>
                </tr>)}
                {!cancelledShown.length ? <tr><td colSpan={6} className="px-4 py-8 text-center font-bold text-slate-400">Belum ada peserta Cancel pada Session/filter ini.</td></tr> : null}
              </tbody>
            </table>
          </div> : null}
        </section>
        </>
      ) : (
      <section className="mx-auto mt-6 max-w-7xl overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1180px] border-collapse text-left">
            <thead className="bg-slate-50 text-xs font-black uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-4">Dokter</th>
                <th className="px-5 py-4">Pasien</th>
                <th className="px-5 py-4">Layanan / Produk</th>
                <th className="px-5 py-4">Note</th>
                <th className="px-5 py-4">Print</th>
                <th className="px-5 py-4">Status</th>
                <th className="px-5 py-4">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {pendingShown.length === 0 ? (
                <tr>
                  <td className="px-5 py-8 text-center text-sm font-bold text-slate-500" colSpan={7}>Belum ada data pending validasi.</td>
                </tr>
              ) : pendingShown.map((row) => {
                const products = Array.isArray(row.products) ? row.products : [];
                const labelCount = recordIds(row).length;
                const canPrepareLabel = labelCount > 0 || products.length > 0;
                return (
                  <tr key={rowStateKey(row)} className="border-t border-slate-100 align-top">
                    <td className="px-5 py-4">
                      <div className="font-black text-slate-900">{row.doctor_name || "-"}</div>
                      <div className="mt-1 text-xs font-bold text-slate-500">#{row.id}</div>
                    </td>
                    <td className="px-5 py-4">
                      <div className="font-black text-slate-900">{row.patient_name || "-"}</div>
                      <div className="mt-1 text-sm font-bold text-slate-500">{row.queue_number || "-"}</div>
                      <div className="mt-2 text-xs font-bold text-slate-500">{row.location || "-"}{row.session_date ? ` · ${dateKey(row.session_date)}` : ""}</div>
                    </td>
                    <td className="px-5 py-4">
                      {products.length ? (
                        <div className="space-y-2">
                          {products.map((item, index) => (
                            <div key={`${item.record_id || index}-${item.vaccine_name || "vaksin"}`} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                              <div className="font-black text-slate-900">{index + 1}. {item.vaccine_name || "Vaksin"}</div>
                              <div className="mt-1 text-xs font-bold text-slate-600">
                                Lot {item.lot_number || "-"} · Dose {item.dose_number || 1}
                                {item.administered_at ? ` · ${fmtDate(item.administered_at)}` : ""}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div>
                          <div className="font-black text-slate-900">{row.product_name || "Vaksin"}</div>
                          <div className="mt-1 text-sm font-bold text-slate-500">{row.lot_number || "-"}</div>
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-4"><div className="max-w-xs text-sm font-semibold text-slate-600">{row.note || "-"}</div></td>
                    <td className="px-5 py-4"><span className="rounded-full bg-orange-50 px-3 py-1 text-xs font-black text-orange-700">{row.print_status || "NOT_PRINTED"}</span></td>
                    <td className="px-5 py-4"><span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-black text-blue-700">{row.validation_status || row.queue_status || "PENDING"}</span></td>
                    <td className="px-5 py-4">
                      <div className="flex min-w-[280px] flex-col gap-2">
                        <button type="button" onClick={() => handlePrint(row)} disabled={!canPrepareLabel} className="rounded-2xl bg-slate-900 px-4 py-3 text-sm font-black text-white disabled:cursor-not-allowed disabled:bg-slate-300">
                          {!canPrepareLabel
                            ? "Data Label Belum Ada"
                            : !labelCount
                              ? "Buat & Print Label"
                              : labelCount > 1
                                ? `Print ${labelCount} Label`
                                : "Print Label"}
                        </button>
                        <select className="rounded-2xl border border-slate-200 px-4 py-3 text-sm font-black" value={draft[rowStateKey(row)] || ""} onChange={(e) => setDraft((prev) => ({ ...prev, [rowStateKey(row)]: e.target.value }))}>
                          <option value="">Ubah Status</option>
                          <option value="SELESAI">Selesai</option>
                          <option value="BATAL">Batal</option>
                        </select>
                        {draft[rowStateKey(row)] === "BATAL" ? (
                          <textarea className="min-h-20 rounded-2xl border border-rose-200 px-4 py-3 text-sm font-bold outline-none" placeholder="Note wajib jika batal" value={notes[rowStateKey(row)] || ""} onChange={(e) => setNotes((prev) => ({ ...prev, [rowStateKey(row)]: e.target.value }))} />
                        ) : null}
                        <button type="button" onClick={() => saveStatus(row)} className="rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-black text-white">Simpan Status</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      )}
      {itemActionRow ? (
        <div className="fixed inset-0 z-[10060] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Kelola tindakan vaksin Bazar">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl">
            <div className="text-xs font-black uppercase text-cyan-700">V623 · Validasi Bazar per item</div>
            <div className="mt-1 text-xl font-black">{itemActionRow.patient_name || "Peserta"} · {itemActionRow.queue_number || "-"}</div>
            <div className="mt-2 rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-950">
              Centang hanya dosis yang benar-benar akan diproses. Paket beberapa dosis BUKAN bukti beberapa suntikan sudah diberikan.
              Transaksi pembayaran tetap satu. Tindakan yang sudah memiliki record tidak bisa dicatat ulang.
            </div>
            <div className="mt-4 space-y-2">
              {(itemActionRow.products || []).filter((item) => clean(item.service_mode).toUpperCase() === "BAZAR").map((item) => {
                const itemId = Number(item.item_id || 0);
                const eligible = waitingBazarItems(itemActionRow).some((candidate) => Number(candidate.item_id) === itemId);
                return (
                  <label key={`v623-${itemId}`} className={`flex items-start gap-3 rounded-2xl border p-3 ${eligible ? "border-slate-200" : "border-slate-100 bg-slate-50"}`}>
                    <input type="checkbox" className="mt-1" disabled={!eligible || itemActionBusy} checked={eligible && itemActionSelected.includes(itemId)} onChange={(e) => setItemActionSelected((prior) => e.target.checked ? [...prior, itemId] : prior.filter((id) => id !== itemId))} />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block font-black">{item.vaccine_name || "Vaksin"}</span>
                      <span className="block text-xs font-semibold text-slate-500">Item #{itemId} · Dosis {item.dose_number || 1} · Lot {item.lot_number || "-"}</span>
                      <span className={`block pt-1 text-xs font-black ${eligible ? "text-amber-700" : "text-slate-600"}`}>{itemStatusLabel(item)}{item.moved_to_clinic && item.clinic_move_note ? ` · ${item.clinic_move_note}` : ""}</span>
                      {Number(item.package_dose_count || 1) > 1 ? <span className="block pt-1 text-xs text-violet-700">Paket {item.package_dose_count} dosis dibeli; item ini mewakili dosis {item.dose_number || 1}, bukan otomatis semua dosis.</span> : null}
                    </span>
                  </label>
                );
              })}
            </div>
            <label className="mt-4 block text-xs font-black text-slate-600">Alasan / rencana untuk Pindah Klinik
              <textarea className="mt-1 min-h-20 w-full rounded-xl border p-3 text-sm font-semibold" value={itemActionNote} disabled={itemActionBusy} onChange={(e) => setItemActionNote(e.target.value)} placeholder="Tuliskan rencana suntik lanjutan di Klinik" />
            </label>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" disabled={itemActionBusy} onClick={() => setItemActionRow(null)} className="rounded-xl border px-3 py-2 text-xs font-black">Tutup</button>
              <button type="button" disabled={itemActionBusy || !itemActionSelected.length} onClick={() => void submitItemAction("MOVE_CLINIC_SELECTED")} className="rounded-xl border border-blue-400 bg-blue-50 px-3 py-2 text-xs font-black text-blue-800 disabled:opacity-40">Pindah Klinik Terpilih</button>
              <button type="button" disabled={itemActionBusy || !itemActionSelected.length} onClick={() => void submitItemAction("DONE_SELECTED")} className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-black text-white disabled:opacity-40">Done Terpilih</button>
              <button type="button" disabled={itemActionBusy || waitingBazarItems(itemActionRow).length === 0} onClick={() => void submitItemAction("DONE_ALL")} className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-black text-white disabled:opacity-40">Done All (item WAITING)</button>
            </div>
            {itemActionBusy ? <div className="mt-3 text-xs font-black text-slate-600">Memproses transaksi atomik; jangan klik berulang.</div> : null}
          </div>
        </div>
      ) : null}

      {stageCorrectionRow ? (
        <div className="fixed inset-0 z-[10070] flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-label="Edit Stage Bazar per item">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl">
            <div className="text-xs font-black uppercase text-blue-700">V624 · Edit Stage Bazar per produk/dosis</div>
            <div className="mt-1 text-xl font-black">{stageCorrectionRow.patient_name || "Peserta"} · {stageCorrectionRow.queue_number || "-"}</div>
            <div className="mt-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm font-semibold text-blue-900">
              Pembayaran Bazar tetap tercatat. Status bayar dan status penyuntikan berbeda.
              Jangan menandai vaksin belum disuntik bila pemberian vaksin benar-benar telah terjadi.
            </div>
            <label className="mt-4 grid gap-1 text-xs font-black text-slate-600">Jenis koreksi
              <select className="rounded-xl border p-3 text-sm font-bold text-slate-900" value={stageCorrectionMode}
                disabled={stageCorrectionBusy}
                onChange={(e) => { setStageCorrectionMode(e.target.value as "MARK_PENDING_ONLY" | "CORRECT_NOT_INJECTED"); setStageCorrectionIds([]); setStageCorrectionConfirmed(false); }}>
                <option value="MARK_PENDING_ONLY">Sudah bayar — belum suntik (belum ada record suntikan)</option>
                <option value="CORRECT_NOT_INJECTED">Koreksi salah Done — seharusnya belum suntik (khusus Admin/Supervisor)</option>
              </select>
            </label>
            <div className="mt-3 space-y-2">
              {correctionEligibleItems(stageCorrectionRow, stageCorrectionMode).map((item) => {
                const id = Number(item.item_id || 0);
                return <label key={`v624-correct-${id}`} className="flex items-center gap-3 rounded-xl border p-3 text-sm">
                  <input type="checkbox" disabled={stageCorrectionBusy} checked={stageCorrectionIds.includes(id)}
                    onChange={(e) => setStageCorrectionIds((prev) => e.target.checked ? [...prev, id] : prev.filter((x) => x !== id))}/>
                  <span className="min-w-0 flex-1"><span className="block font-black">{item.vaccine_name || "Vaksin"}</span>
                    <span className="block text-xs text-slate-500">Item #{id} · Dosis {item.dose_number || 1} · Lot {item.lot_number || "-"} · {itemStatusLabel(item)}</span></span>
                </label>;
              })}
              {!correctionEligibleItems(stageCorrectionRow, stageCorrectionMode).length
                ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900">Tidak ada item yang memenuhi syarat koreksi ini. Perlu audit manual, jangan mengubah stok/record secara paksa.</div>
                : null}
            </div>
            <label className="mt-4 block text-xs font-black text-slate-600">Alasan & hasil verifikasi (wajib, minimal 15 karakter)
              <textarea className="mt-1 min-h-24 w-full rounded-xl border p-3 text-sm font-semibold" value={stageCorrectionNote}
                disabled={stageCorrectionBusy} onChange={(e) => setStageCorrectionNote(e.target.value)}
                placeholder="Contoh: pembayaran sudah lunas; dokter mengonfirmasi vaksin belum disuntik dan dijadwalkan ulang."/>
            </label>
            {stageCorrectionMode === "CORRECT_NOT_INJECTED" ? (
              <label className="mt-3 flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm font-bold text-rose-950">
                <input type="checkbox" className="mt-1" disabled={stageCorrectionBusy} checked={stageCorrectionConfirmed}
                  onChange={(e) => setStageCorrectionConfirmed(e.target.checked)}/>
                <span>Saya sudah memverifikasi bersama petugas medis bahwa item terpilih BENAR-BENAR BELUM disuntik. Record akan VOIDED dengan audit dan pemakaian stok item tersebut dikoreksi. Vaksin lain dan pembayaran tetap.</span>
              </label>
            ) : <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-semibold">Hanya menyelaraskan stage menjadi menunggu; tidak membuat/membatalkan record atau mengubah stok.</div>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={stageCorrectionBusy} onClick={() => setStageCorrectionRow(null)} className="rounded-xl border px-4 py-2.5 text-sm font-black">Tutup</button>
              <button type="button" disabled={stageCorrectionBusy || !stageCorrectionIds.length || clean(stageCorrectionNote).length < 15 || (stageCorrectionMode === "CORRECT_NOT_INJECTED" && !stageCorrectionConfirmed)}
                onClick={() => void submitStageCorrection()} className="rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-black text-white disabled:opacity-40">Simpan Koreksi Terpilih</button>
            </div>
          </div>
        </div>
      ) : null}

      {editingStageRow ? (
        <div className="fixed inset-0 z-[10040] flex items-center justify-center bg-black/45 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setEditingStageRow(null); }}>
          <div className="w-full max-w-lg rounded-3xl bg-white shadow-2xl">
            <div className="border-b px-5 py-4"><div className="text-xs font-black uppercase text-blue-700">Edit Stage Validasi</div><div className="mt-1 text-xl font-black">{editingStageRow.patient_name || "Peserta"}</div><div className="mt-1 text-xs font-semibold text-slate-500">Tetap di Tim Validasi — tidak kembali ke Registrasi.</div></div>
            <div className="space-y-4 p-5">
              <label className="grid gap-1 text-xs font-black uppercase text-slate-500">Stage<select className="rounded-xl border px-3 py-3 text-sm font-bold normal-case text-slate-900" value={editingStageValue} onChange={(e) => setEditingStageValue(e.target.value)}><option value="PENDING_VALIDATION">Menunggu Validasi</option><option value="DONE">Selesai</option><option value="CANCELLED">Cancel</option></select></label>
              {(editingStageValue === "CANCELLED" || clean(editingStageRow.validation_status).toUpperCase() === "DONE") ? <label className="grid gap-1 text-xs font-black uppercase text-slate-500">Catatan<textarea className="min-h-24 rounded-xl border px-3 py-3 text-sm font-semibold normal-case text-slate-900" placeholder="Alasan / koreksi stage" value={editingStageNote} onChange={(e) => setEditingStageNote(e.target.value)} /></label> : null}
              {clean(editingStageRow.validation_status).toUpperCase() === "DONE" && editingStageValue !== "DONE" ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900">Jika record Done ini berasal dari flow stok otomatis, stok vaksin akan dikembalikan sebelum stage diubah.</div> : null}
              <div className="flex justify-end gap-2"><button type="button" onClick={() => setEditingStageRow(null)} className="rounded-xl border px-4 py-2.5 text-sm font-black">Batal</button><button type="button" onClick={() => void saveStageEdit()} className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-black text-white">Simpan Stage</button></div>
            </div>
          </div>
        </div>
      ) : null}

      {moveRow ? (
        <div className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/45 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !moveBusy) setMoveRow(null); }}>
          <div className="w-full max-w-2xl rounded-3xl bg-white shadow-2xl">
            <div className="border-b px-5 py-4"><div className="text-xs font-black uppercase text-blue-700">Pindah Lokasi Suntik</div><div className="mt-1 text-xl font-black">{moveRow.patient_name || "Peserta"}</div><div className="mt-1 text-sm font-semibold text-slate-500">Pasien sudah terdaftar layanan {moveRow.product_name || "Vaksin"} di {clean(moveRow.validation_service_mode).toUpperCase() === "BAZAR" ? "Bazar" : "Healthday"} · {moveRow.location || moveRow.session_name || "-"}</div>{clean(moveRow.validation_service_mode).toUpperCase() === "BAZAR" ? <div className="mt-1 text-sm font-bold text-violet-700">{(moveRow.products || []).some((item) => clean(item.sale_mode).toUpperCase() === "PACKAGE") ? "Paket" : "Non Paket"} · Payment {paymentMethodLabelV625(moveRow.payment_method)}</div> : null}</div>
            <div className="space-y-4 p-5">
              <label className="grid gap-1 text-xs font-black uppercase text-slate-500">Tujuan<select className="rounded-xl border px-3 py-3 text-sm font-bold normal-case text-slate-900" value={moveTarget} onChange={(e) => { setMoveTarget(e.target.value); setMoveVendorQueue(""); setMoveFeedback(""); }}><option value="">Pilih Session / Lokasi</option><option value="CLINIC">Vaksin di Klinik</option>{sessionOptions.filter((item) => String(item.session_id) !== String(moveRow.session_id) && (!clean(item.company_name) || !clean(moveRow.company_name) || clean(item.company_name) === clean(moveRow.company_name))).map((item) => <option key={item.session_id} value={String(item.session_id)}>{item.session_date ? `${item.session_date} · ` : ""}{item.location || item.session_name}</option>)}</select></label>
              {moveTarget && moveTarget !== "CLINIC" && !targetQueueEnabled(sessionOptions.find((item) => String(item.session_id) === String(moveTarget)) || null, clean(moveRow.validation_service_mode).toUpperCase()) ? <label className="grid gap-1 text-xs font-black uppercase text-slate-500">Nomor Antrean Vendor Tujuan<input className="rounded-xl border px-3 py-3 text-sm font-bold normal-case text-slate-900" placeholder="Wajib untuk Session record-only/vendor" value={moveVendorQueue} onChange={(e) => setMoveVendorQueue(e.target.value)} /></label> : null}
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm font-semibold text-blue-900">Pindah lokasi memakai katalog/Lot milik Session tujuan dan tidak memakai Lot sumber silang. Stok tidak dipotong saat pindah; bila stok tujuan masih 0, peserta tetap masuk daftar Session tujuan tetapi tidak boleh diselesaikan sebagai vaksinasi sampai stok tersedia.</div>
              {moveFeedback ? <div className={`rounded-xl border p-3 text-sm font-bold ${moveFeedback.startsWith("Gagal:") ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>{moveFeedback}</div> : null}
              <div className="flex justify-end gap-2"><button type="button" disabled={moveBusy} onClick={() => setMoveRow(null)} className="rounded-xl border px-4 py-2.5 text-sm font-black disabled:opacity-50">Batal</button><button type="button" disabled={moveBusy} onClick={() => void submitMove()} className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-black text-white disabled:opacity-50">{moveBusy ? "Memproses..." : "Pindah Lokasi"}</button></div>
            </div>
          </div>
        </div>
      ) : null}

    </main>
  );
}
