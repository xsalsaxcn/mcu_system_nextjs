import { NextRequest } from "next/server";
import { fail, ok, requireUser, supabaseAdmin, toInt } from "../_utils";
import { canVaccinationAccess } from "@/lib/vaccination/access";

// VACCINATION_REGISTER_PRODUCT_OPTIONS_V153_1
// V497_R2_SERVICE_STOCK_OPTIONS_SAFE
// V506_BAZAR_REGISTRATION_EXACT_SERVICE_STOCK

function normalizeServiceMode(value: any) {
  return String(value || "").trim().toUpperCase() === "BAZAR" ? "BAZAR" : "HEALTHDAY";
}

async function loadServiceStockRemaining(supabase: any, sessionId: number) {
  const allocationsResult = await supabase
    .from("vaccination_session_stock_allocations")
    .select("lot_id,service_mode,allocated_qty,active")
    .eq("session_id", sessionId)
    .eq("active", true)
    .limit(10000);

  if (allocationsResult.error) {
    const code = String(allocationsResult.error?.code || "");
    const message = String(allocationsResult.error?.message || "").toLowerCase();
    if (code === "42P01" || message.includes("vaccination_session_stock_allocations")) {
      return { enabled: false, map: new Map<string, any>() };
    }
    throw new Error(allocationsResult.error.message);
  }

  const allocations = allocationsResult.data || [];
  if (!allocations.length) return { enabled: false, map: new Map<string, any>() };

  const lotIds = Array.from(
    new Set(allocations.map((row: any) => Number(row.lot_id)).filter(Boolean)),
  );

  const usedMap = new Map<string, number>();
  if (lotIds.length) {
    const usedResult = await supabase
      .from("vaccination_registration_items")
      // V606: registration_items already has session_id. Query it directly,
      // just like the working V605 Healthday stock-summary reader. PostgREST's
      // registration embedded !inner can fail (or hide valid rows) on a legacy
      // relationship; never make the eligibility list depend on that embed.
      .select("lot_id,service_mode,status")
      .eq("session_id", sessionId)
      .in("lot_id", lotIds)
      .in("status", ["ADMINISTERED", "DONE", "FINISHED"])
      .eq("active", true)
      .limit(20000);

    if (usedResult.error) throw new Error(usedResult.error.message);

    for (const row of usedResult.data || []) {
      const lotId = Number((row as any).lot_id || 0);
      if (!lotId) continue;
      const mode = normalizeServiceMode((row as any).service_mode);
      const key = `${lotId}:${mode}`;
      usedMap.set(key, (usedMap.get(key) || 0) + 1);
    }
  }

  const map = new Map<string, any>();
  for (const row of allocations) {
    const lotId = Number((row as any).lot_id || 0);
    if (!lotId) continue;
    const mode = normalizeServiceMode((row as any).service_mode);
    const key = `${lotId}:${mode}`;
    const allocated = Number((row as any).allocated_qty || 0);
    const used = usedMap.get(key) || 0;
    map.set(key, {
      allocated,
      used,
      remaining: Math.max(0, allocated - used),
    });
  }

  return { enabled: true, map };
}


async function loadAssignedVaccineIds(
  supabase: any,
  sessionId: number,
  serviceMode: "HEALTHDAY" | "BAZAR",
) {
  const result = await supabase
    .from("vaccination_session_product_assignments")
    .select("vaccine_id,service_mode,active")
    .eq("session_id", sessionId)
    .eq("service_mode", serviceMode)
    .eq("active", true)
    .limit(10000);

  if (result.error) {
    const code = String(result.error?.code || "");
    const message = String(result.error?.message || "").toLowerCase();
    if (
      code === "42P01" ||
      message.includes("vaccination_session_product_assignments")
    ) {
      return { enabled: false, ids: new Set<number>() };
    }
    throw new Error(result.error.message);
  }

  const ids = new Set<number>();
  for (const row of result.data || []) {
    const vaccineId = Number((row as any).vaccine_id || 0);
    if (vaccineId) ids.add(vaccineId);
  }
  return { enabled: true, ids };
}
// V577_ADMIN_BAZAR_MATCH_PUBLIC_STOCK:
// The Admin Bazar endpoint MUST use the identical allocation + lot + movement
// + administered-record remaining calculation as the deployed public Bazar.
// Keep Healthday calculation, registration posting, and public portal untouched.
function cleanValue(value: any) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

async function loadBazarCanonicalStockRemaining(supabase: any, sessionId: number) {
  const allocationsResult = await supabase
    .from("vaccination_session_stock_allocations")
    .select("lot_id,service_mode,allocated_qty,active")
    .eq("session_id", sessionId)
    .eq("service_mode", "BAZAR")
    .eq("active", true)
    .limit(10000);
  if (allocationsResult.error) throw new Error(allocationsResult.error.message);

  const allocations = allocationsResult.data || [];
  const lotIds = Array.from(
    new Set<number>(
      allocations
        .map((row: any) => Number(row.lot_id || 0))
        .filter((id: number) => id > 0),
    ),
  );
  if (!lotIds.length) return { enabled: false, map: new Map<number, number>() };

  // V570_R1_SELFBOOKING_STOCK_CANONICAL_CAP:
  // allocation tetap menentukan jatah layanan Bazar, tetapi stok publik tidak
  // boleh melebihi stok Lot canonical yang sama dengan Inventory.
  const [itemsResult, lotsResult, movementsResult] = await Promise.all([
    supabase
      .from("vaccination_registration_items")
      .select("lot_id,service_mode,status,active,registration:vaccination_registrations!inner(session_id)")
      .in("lot_id", lotIds)
      .eq("active", true)
      .in("status", ["ADMINISTERED", "DONE", "FINISHED"])
      .eq("registration.session_id", sessionId)
      .limit(20000),
    supabase
      .from("vaccination_vaccine_lots")
      .select("id,stock_initial,stock_added,stock_used,active")
      .in("id", lotIds)
      .eq("active", true)
      .limit(10000),
    supabase
      .from("vaccination_inventory_movements")
      .select("lot_id,movement_type,qty")
      .in("lot_id", lotIds)
      .limit(20000),
  ]);

  if (itemsResult.error) throw new Error(itemsResult.error.message);
  if (lotsResult.error) throw new Error(lotsResult.error.message);
  if (movementsResult.error) throw new Error(movementsResult.error.message);

  const totalUsed = new Map<number, number>();
  const bazarUsed = new Map<number, number>();
  const trackedLots = new Set<number>();

  for (const row of itemsResult.data || []) {
    const lotId = Number((row as any).lot_id || 0);
    if (!lotId) continue;
    trackedLots.add(lotId);
    totalUsed.set(lotId, (totalUsed.get(lotId) || 0) + 1);
    if (cleanValue((row as any).service_mode).toUpperCase() === "BAZAR") {
      bazarUsed.set(lotId, (bazarUsed.get(lotId) || 0) + 1);
    }
  }

  const inboundTypes = new Set([
    "STOCK_IN",
    "IN",
    "ADD",
    "ADDED",
    "RESTOCK",
    "RETURN_STOCK",
    "STOCK_RETURN",
    "RETURN_IN",
    "ADJUSTMENT_IN",
    "STOCK_TRANSFER_IN",
  ]);
  const adjustmentOutTypes = new Set([
    "STOCK_OUT_ADJUSTMENT",
    "ADJUSTMENT_OUT",
    "MANUAL_STOCK_OUT",
    "STOCK_REDUCTION",
    "STOCK_TRANSFER_OUT",
  ]);
  const inboundByLot = new Map<number, number>();
  const adjustmentOutByLot = new Map<number, number>();

  for (const row of movementsResult.data || []) {
    const lotId = Number((row as any).lot_id || 0);
    if (!lotId) continue;
    const type = cleanValue((row as any).movement_type).toUpperCase();
    const qty = Math.abs(Number((row as any).qty || 0));
    if (inboundTypes.has(type)) {
      inboundByLot.set(lotId, (inboundByLot.get(lotId) || 0) + qty);
    }
    if (adjustmentOutTypes.has(type)) {
      adjustmentOutByLot.set(
        lotId,
        (adjustmentOutByLot.get(lotId) || 0) + qty,
      );
    }
  }

  const lotRemaining = new Map<number, number>();
  for (const row of lotsResult.data || []) {
    const lotId = Number((row as any).id || 0);
    if (!lotId) continue;
    const initial = Number((row as any).stock_initial || 0);
    const added = Math.max(
      Number((row as any).stock_added || 0),
      inboundByLot.get(lotId) || 0,
    );
    const used = trackedLots.has(lotId)
      ? totalUsed.get(lotId) || 0
      : Math.max(0, Number((row as any).stock_used || 0));
    const adjustmentOut = adjustmentOutByLot.get(lotId) || 0;
    lotRemaining.set(
      lotId,
      Math.max(0, initial + added - used - adjustmentOut),
    );
  }

  const allocatedByLot = new Map<number, number>();
  for (const row of allocations) {
    const lotId = Number((row as any).lot_id || 0);
    if (!lotId) continue;
    allocatedByLot.set(
      lotId,
      (allocatedByLot.get(lotId) || 0) +
        Math.max(0, Number((row as any).allocated_qty || 0)),
    );
  }

  const map = new Map<number, number>();
  for (const [lotId, allocated] of allocatedByLot.entries()) {
    const allocationRemaining = Math.max(
      0,
      allocated - (bazarUsed.get(lotId) || 0),
    );
    const canonicalRemaining = lotRemaining.get(lotId);

    // Never show/sell more than the canonical Lot can physically/systemically hold.
    map.set(
      lotId,
      canonicalRemaining === undefined
        ? allocationRemaining
        : Math.min(allocationRemaining, canonicalRemaining),
    );
  }

  return { enabled: allocations.length > 0, map };
}

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = requireUser(req);
  if (!user) return fail("Unauthorized", 401);
  if (!canVaccinationAccess(user, "register")) {
    return fail("Akses Registrasi Vaksinasi ditolak untuk role ini.", 403);
  }

  const sessionId = toInt(req.nextUrl.searchParams.get("session_id"), 0);
  if (!sessionId) return fail("session_id wajib diisi.");

  const supabase = supabaseAdmin();

  const sessionResult = await supabase
    .from("vaccination_sessions")
    .select("id,session_name,default_vaccine_id,default_lot_id,existing_queue_profile")
    .eq("id", sessionId)
    .single();

  if (sessionResult.error) return fail(sessionResult.error.message, 500);

  const salesOffersResult = await supabase
    .from("vaccination_vaccine_sales_options")
    .select("id,vaccine_id,sale_mode,package_dose_count,price,label,active")
    .eq("active", true)
    .order("vaccine_id", { ascending: true })
    .order("sale_mode", { ascending: true });
  if (salesOffersResult.error) return fail(salesOffersResult.error.message, 500);
  const salesOffersByVaccine = new Map<number, any[]>();
  for (const offer of salesOffersResult.data || []) {
    const vaccineId = Number((offer as any).vaccine_id || 0);
    if (!vaccineId) continue;
    if (!salesOffersByVaccine.has(vaccineId)) salesOffersByVaccine.set(vaccineId, []);
    salesOffersByVaccine.get(vaccineId)!.push(offer);
  }

  const optionsResult = await supabase
    .from("vaccination_session_vaccines")
    .select(`
      id,
      session_id,
      vaccine_id,
      lot_id,
      dose_number,
      active,
      vaccine:vaccination_vaccines(id,name,brand,price,price_category),
      lot:vaccination_vaccine_lots(id,lot_number,expiry_date,stock_initial,stock_added,stock_used)
    `)
    .eq("session_id", sessionId)
    .eq("active", true)
    .order("id", { ascending: true });

  if (optionsResult.error) return fail(optionsResult.error.message, 500);

  let options: any[] = optionsResult.data || [];

  // Compatibility for old sessions that only store one default vaccine/lot.
  if (!options.length) {
    const vaccineId = toInt(sessionResult.data?.default_vaccine_id, 0);
    const lotId = toInt(sessionResult.data?.default_lot_id, 0);

    if (vaccineId) {
      const [vaccineResult, lotResult] = await Promise.all([
        supabase
          .from("vaccination_vaccines")
          .select("id,name,brand,price,price_category")
          .eq("id", vaccineId)
          .maybeSingle(),
        lotId
          ? supabase
              .from("vaccination_vaccine_lots")
              .select(
                "id,lot_number,expiry_date,stock_initial,stock_added,stock_used",
              )
              .eq("id", lotId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);

      if (vaccineResult.error) return fail(vaccineResult.error.message, 500);
      if (lotResult.error) return fail(lotResult.error.message, 500);

      options = [
        {
          id: `default-${sessionId}-${vaccineId}-${lotId || 0}`,
          session_id: sessionId,
          vaccine_id: vaccineId,
          lot_id: lotId || null,
          dose_number: 1,
          active: true,
          vaccine: vaccineResult.data || null,
          lot: lotResult.data || null,
        },
      ];
    }
  }

  let healthdayOptions = options;

  let bazarOptions: any[] = [];
  const healthdayBazarEnabled =
    String(sessionResult.data?.existing_queue_profile || "LEGACY")
      .trim()
      .toUpperCase() === "HEALTHDAY_BAZAR";

  let serviceStock: { enabled: boolean; map: Map<string, any> };
  let bazarAssignments: { enabled: boolean; ids: Set<number> };
  try {
    [serviceStock, bazarAssignments] = await Promise.all([
      loadServiceStockRemaining(supabase, sessionId),
      loadAssignedVaccineIds(supabase, sessionId, "BAZAR"),
    ]);
  } catch (error: any) {
    return fail(error?.message || "Gagal membaca stok/assignment Healthday-Bazar.", 500);
  }

  // V607: canonical Healthday source = ACTIVE same-Session HEALTHDAY allocation
  // and its exact active, SESSION-owned Lot. Do not gate an allocated Lot on
  // the cloned session_vaccines catalog or a separate recovered-cap Map.
  // Keep Bazar's independent source/reader unchanged.
  const healthdayOptionDiagnostics = {
    activeAllocations: 0,
    eligibleAllocatedLots: 0,
    ownedActiveLots: 0,
    availableOptions: 0,
    skippedOwnershipOrProduct: 0,
    skippedDepletedOrReserved: 0,
    // V6356: aggregated, non-personal diagnostics. Exact Session 181 only.
    v6356MedanExactGate: "NOT_RUN",
    v6356MedanAllocated: null as number | null,
    v6356MedanFinalized: null as number | null,
    v6356MedanPhysicalRemaining: null as number | null,
    // V6356R: independent read-only diagnostics for Formening 23 / lot 251.
    v6356FormeningExactGate: "NOT_RUN",
    v6356FormeningAllocated: null as number | null,
    v6356FormeningFinalized: null as number | null,
    v6356FormeningPhysicalRemaining: null as number | null,
  };

  if (serviceStock.enabled) {
    const allocatedResult = await supabase
      .from("vaccination_session_stock_allocations")
      .select("session_id,vaccine_id,lot_id,allocated_qty,service_mode,active")
      .eq("session_id", sessionId)
      .eq("service_mode", "HEALTHDAY")
      .eq("active", true)
      .limit(10000);
    if (allocatedResult.error) return fail(allocatedResult.error.message, 500);

    // V609: Read remaining directly from the SAME active allocation rows.
    // V608 database audit (Session 179) proved 6 positive allocation balances,
    // while the older secondary serviceStock map marked every one as zero.
    // Do not use that independently constructed Map to gate Healthday choices.
    const allocatedRows: any[] = allocatedResult.data || [];
    const activeLotIds = Array.from(new Set<number>(
      allocatedRows.map((row: any) => Number(row?.lot_id || 0))
        .filter((id: number) => Number.isInteger(id) && id > 0),
    ));
    const finalizedByKey = new Map<string, number>();
    const bazarReservedByLot = new Map<number, number>();
    if (activeLotIds.length) {
      // Mirrors the V608 verified SQL: same Session, active items, finalized
      // status, normalized service mode and exact Lot identity. Fetch statuses
      // without an SQL case-sensitive filter to match UPPER(TRIM(status)).
      const [itemsResult, bazarAllocatedResult] = await Promise.all([
        supabase.from("vaccination_registration_items")
          .select("lot_id,service_mode,status,active")
          .eq("session_id", sessionId)
          .eq("active", true)
          .in("lot_id", activeLotIds)
          .limit(20000),
        supabase.from("vaccination_session_stock_allocations")
          .select("lot_id,allocated_qty")
          .eq("session_id", sessionId)
          .eq("service_mode", "BAZAR")
          .eq("active", true)
          .in("lot_id", activeLotIds)
          .limit(10000),
      ]);
      if (itemsResult.error) return fail(itemsResult.error.message, 500);
      if (bazarAllocatedResult.error) return fail(bazarAllocatedResult.error.message, 500);
      // Fail closed if pagination would make the finalized-item count partial.
      if ((itemsResult.data || []).length >= 20000 ||
          (bazarAllocatedResult.data || []).length >= 10000) {
        return fail("Data stok Session terlalu banyak untuk pemeriksaan aman; hubungi admin.", 409);
      }
      const finalStatuses = new Set(["ADMINISTERED", "DONE", "FINISHED"]);
      for (const item of itemsResult.data || []) {
        const status = String((item as any).status || "").trim().toUpperCase();
        if (!finalStatuses.has(status)) continue;
        const lotId = Number((item as any).lot_id || 0);
        const mode = normalizeServiceMode((item as any).service_mode);
        const key = `${lotId}:${mode}`;
        finalizedByKey.set(key, (finalizedByKey.get(key) || 0) + 1);
      }
      for (const row of bazarAllocatedResult.data || []) {
        const lotId = Number((row as any).lot_id || 0);
        if (!lotId) continue;
        // Conservative: duplicate Bazar rows are summed as reservations.
        bazarReservedByLot.set(lotId,
          (bazarReservedByLot.get(lotId) || 0) +
          Math.max(0, Number((row as any).allocated_qty || 0)));
      }
      for (const [lotId, reserved] of bazarReservedByLot.entries()) {
        bazarReservedByLot.set(lotId,
          Math.max(0, reserved - (finalizedByKey.get(`${lotId}:BAZAR`) || 0)));
      }
    }
    const healthdayRemainingByLot = new Map<number, number>();
    const eligible = allocatedRows.filter((row: any) => {
      const lotId = Number(row?.lot_id || 0);
      const vaccineId = Number(row?.vaccine_id || 0);
      if (!lotId || !vaccineId) return false;
      const allocated = Math.max(0, Number(row?.allocated_qty || 0));
      const used = finalizedByKey.get(`${lotId}:HEALTHDAY`) || 0;
      const remaining = Math.max(0, allocated - used);
      // A duplicate allocation row must never increase available stock.
      healthdayRemainingByLot.set(lotId,
        Math.max(healthdayRemainingByLot.get(lotId) || 0, remaining));
      return remaining > 0;
    });
    healthdayOptionDiagnostics.activeAllocations = allocatedRows.length;
    healthdayOptionDiagnostics.eligibleAllocatedLots = eligible.length;
    const eligibleLotIds = Array.from(new Set<number>(eligible.map((row: any) => Number(row.lot_id))));
    const eligibleVaccineIds = Array.from(new Set<number>(eligible.map((row: any) => Number(row.vaccine_id))));

    healthdayOptions = [];
    if (eligibleLotIds.length && eligibleVaccineIds.length) {
      const [lotsResult, vaccineResult, movementsResult] = await Promise.all([
        supabase.from("vaccination_vaccine_lots")
          .select("id,vaccine_id,lot_number,expiry_date,stock_initial,stock_added,stock_used,stock_scope,stock_session_id,active")
          .in("id", eligibleLotIds).eq("active", true).limit(10000),
        supabase.from("vaccination_vaccines")
          .select("id,name,brand,price,price_category,active")
          .in("id", eligibleVaccineIds).eq("active", true).limit(10000),
        supabase.from("vaccination_inventory_movements")
          .select("lot_id,movement_type,qty")
          .in("lot_id", eligibleLotIds).limit(20000),
      ]);
      if (lotsResult.error) return fail(lotsResult.error.message, 500);
      if (vaccineResult.error) return fail(vaccineResult.error.message, 500);
      if (movementsResult.error) return fail(movementsResult.error.message, 500);

      const lotMap = new Map<number, any>((lotsResult.data || []).map((r: any) => [Number(r.id), r]));
      const vaccineMap = new Map<number, any>((vaccineResult.data || []).map((r: any) => [Number(r.id), r]));
      const inboundTypes = new Set(["STOCK_IN", "IN", "ADD", "ADDED", "RESTOCK", "RETURN_STOCK", "STOCK_RETURN", "RETURN_IN", "ADJUSTMENT_IN", "STOCK_TRANSFER_IN"]);
      const outboundTypes = new Set(["STOCK_OUT_ADJUSTMENT", "ADJUSTMENT_OUT", "MANUAL_STOCK_OUT", "STOCK_REDUCTION", "STOCK_TRANSFER_OUT"]);
      const movements = new Map<number, { inbound: number; outbound: number }>();
      for (const row of movementsResult.data || []) {
        const lotId = Number((row as any).lot_id || 0);
        if (!lotId) continue;
        const type = String((row as any).movement_type || "").trim().toUpperCase();
        const qty = Math.abs(Number((row as any).qty || 0));
        const bucket = movements.get(lotId) || { inbound: 0, outbound: 0 };
        if (inboundTypes.has(type)) bucket.inbound += qty;
        if (outboundTypes.has(type)) bucket.outbound += qty;
        movements.set(lotId, bucket);
      }

      const seen = new Set<string>();
      for (const allocated of eligible) {
        const lotId = Number(allocated.lot_id || 0);
        const vaccineId = Number(allocated.vaccine_id || 0);
        const lot = lotMap.get(lotId);
        const vaccine = vaccineMap.get(vaccineId);
        // Strict owner and identity checks protect other Sessions and Bazar.
        if (!lot || !vaccine || Number(lot.vaccine_id) !== vaccineId ||
            String(lot.stock_scope || "").trim().toUpperCase() !== "SESSION" ||
            Number(lot.stock_session_id || 0) !== sessionId) {
          healthdayOptionDiagnostics.skippedOwnershipOrProduct += 1;
          continue;
        }
        // Never expose a BAZAR-labelled product in the Healthday picker even
        // if a legacy misclassified allocation happens to point to its Lot.
        if (/(^|[^A-Z])BAZAR([^A-Z]|$)/i.test(String(vaccine.name || ""))) {
          healthdayOptionDiagnostics.skippedOwnershipOrProduct += 1;
          continue;
        }
        healthdayOptionDiagnostics.ownedActiveLots += 1;
        const movement = movements.get(lotId) || { inbound: 0, outbound: 0 };
        const physicalRemaining = Math.max(0,
          Number(lot.stock_initial || 0) +
          Math.max(Number(lot.stock_added || 0), movement.inbound) -
          Number(lot.stock_used || 0) - movement.outbound,
        );
        const allocatedRemaining = healthdayRemainingByLot.get(lotId) || 0;
        // Bazar's active reservation is read directly, and separately,
        // from its own allocations. Never sell/show reserved physical doses.
        const bazarReserved = bazarReservedByLot.get(lotId) || 0;
        const remaining = Math.max(0, Math.min(allocatedRemaining, physicalRemaining - bazarReserved));
        if (remaining <= 0) {
          healthdayOptionDiagnostics.skippedDepletedOrReserved += 1;
          continue;
        }
        const key = `${vaccineId}:${lotId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        healthdayOptions.push({
          id: `healthday-owned-${sessionId}-${vaccineId}-${lotId}`,
          session_id: sessionId, vaccine_id: vaccineId, lot_id: lotId,
          dose_number: 1, active: true, vaccine, lot,
          service_mode: "HEALTHDAY",
          option_source: "ACTIVE_SESSION_HEALTHDAY_ALLOCATION",
          sales_options: salesOffersByVaccine.get(vaccineId) || [],
          service_stock_allocated: Number(allocated.allocated_qty || 0),
          service_stock_used: finalizedByKey.get(`${lotId}:HEALTHDAY`) || 0,
          service_stock_remaining: remaining,
        });
      }
      healthdayOptions.sort((a: any, b: any) =>
        `${a.vaccine?.name || ""} ${a.lot?.lot_number || ""}`.localeCompare(
          `${b.vaccine?.name || ""} ${b.lot?.lot_number || ""}`, "id"));
    }
  } else {
    // Legacy Sessions without any stock-allocation rows retain their old
    // behavior. No new allocation or implied stock is created.
    healthdayOptions = options.map((option: any) => ({
      ...option,
      service_mode: "HEALTHDAY",
      sales_options: salesOffersByVaccine.get(Number(option?.vaccine_id || 0)) || [],
      service_stock_allocated: null,
      service_stock_used: null,
      service_stock_remaining: null,
    }));
  }
  // V6356 MEDAN181 ONLY: safe exact-lot recheck for a previously registered
  // Healthday benefit. Read-only. Never invent allocation, reassign a Lot,
  // alter a clinical record, or waive physical-stock/owner safeguards.
  // Historical SQL audit: Session 181 / Influvac 22 / Lot N28 ID 250.
  if (sessionId === 181 && serviceStock.enabled &&
      !healthdayOptions.some((item: any) =>
        Number(item.vaccine_id) === 22 && Number(item.lot_id) === 250)) {
    const exactVaccineId = 22;
    const exactLotId = 250;
    const [recheckAlloc, recheckLot, recheckVaccine, recheckItems,
      recheckMovements, recheckBazar] = await Promise.all([
      supabase.from("vaccination_session_stock_allocations")
        .select("lot_id,vaccine_id,allocated_qty,service_mode,active")
        .eq("session_id", sessionId).eq("lot_id", exactLotId)
        .eq("vaccine_id", exactVaccineId).eq("service_mode", "HEALTHDAY")
        .eq("active", true).limit(100),
      supabase.from("vaccination_vaccine_lots")
        .select("id,vaccine_id,lot_number,expiry_date,stock_initial,stock_added,stock_used,stock_scope,stock_session_id,active")
        .eq("id", exactLotId).eq("active", true).maybeSingle(),
      supabase.from("vaccination_vaccines")
        .select("id,name,brand,price,price_category,active")
        .eq("id", exactVaccineId).eq("active", true).maybeSingle(),
      supabase.from("vaccination_registration_items")
        .select("id,lot_id,service_mode,status,active")
        .eq("session_id", sessionId).eq("lot_id", exactLotId)
        .eq("active", true).limit(20000),
      supabase.from("vaccination_inventory_movements")
        .select("lot_id,movement_type,qty")
        .eq("lot_id", exactLotId).limit(20000),
      supabase.from("vaccination_session_stock_allocations")
        .select("lot_id,allocated_qty,service_mode,active")
        .eq("session_id", sessionId).eq("lot_id", exactLotId)
        .eq("service_mode", "BAZAR").eq("active", true).limit(100),
    ]);
    const anyError = [recheckAlloc, recheckLot, recheckVaccine,
      recheckItems, recheckMovements, recheckBazar]
      .find((result: any) => result.error)?.error;
    if (anyError) return fail(`V6356: pemeriksaan lot Medan gagal: ${anyError.message}`, 500);

    const lot: any = recheckLot.data;
    const vaccine: any = recheckVaccine.data;
    const allocations: any[] = recheckAlloc.data || [];
    const items: any[] = recheckItems.data || [];
    const movements: any[] = recheckMovements.data || [];
    const bazarAllocations: any[] = recheckBazar.data || [];
    const allocated = Math.max(0, ...allocations.map((row: any) =>
      Math.max(0, Number(row.allocated_qty || 0))));
    // A DONE/FINISHED item is conservatively treated as used; do not create
    // free stock by excluding a possibly completed clinical item.
    const final = new Set(["ADMINISTERED", "DONE", "FINISHED"]);
    const healthdayUsed = items.filter((row: any) =>
      normalizeServiceMode(row.service_mode) === "HEALTHDAY" &&
      final.has(String(row.status || "").trim().toUpperCase())).length;
    const bazarUsed = items.filter((row: any) =>
      normalizeServiceMode(row.service_mode) === "BAZAR" &&
      final.has(String(row.status || "").trim().toUpperCase())).length;
    healthdayOptionDiagnostics.v6356MedanAllocated = allocated;
    healthdayOptionDiagnostics.v6356MedanFinalized = healthdayUsed;
    healthdayOptionDiagnostics.v6356MedanExactGate = "RECHECK_PENDING";

    // Pagination or duplicate/ambiguous allocation data is not proof of stock.
    if (items.length >= 20000 || movements.length >= 20000 ||
        allocations.length >= 100 || bazarAllocations.length >= 100) {
      healthdayOptionDiagnostics.v6356MedanExactGate = "RECHECK_TOO_MANY_ROWS";
    } else if (!lot || !vaccine || allocations.length !== 1 ||
        Number(lot.vaccine_id) !== exactVaccineId ||
        Number(lot.stock_session_id || 0) !== sessionId ||
        String(lot.stock_scope || "").trim().toUpperCase() !== "SESSION" ||
        /(^|[^A-Z])BAZAR([^A-Z]|$)/i.test(String(vaccine.name || ""))) {
      healthdayOptionDiagnostics.v6356MedanExactGate = "LOT_OR_OWNERSHIP_MISMATCH";
    } else if (allocated <= 0 || allocated - healthdayUsed <= 0) {
      healthdayOptionDiagnostics.v6356MedanExactGate = "NO_UNUSED_HEALTHDAY_QUOTA";
    } else {
      const inbound = new Set(["STOCK_IN", "IN", "ADD", "ADDED", "RESTOCK", "RETURN_STOCK", "STOCK_RETURN", "RETURN_IN", "ADJUSTMENT_IN", "STOCK_TRANSFER_IN"]);
      const outbound = new Set(["STOCK_OUT_ADJUSTMENT", "ADJUSTMENT_OUT", "MANUAL_STOCK_OUT", "STOCK_REDUCTION", "STOCK_TRANSFER_OUT"]);
      let movementIn = 0;
      let movementOut = 0;
      for (const movement of movements) {
        const type = String(movement.movement_type || "").trim().toUpperCase();
        const qty = Math.abs(Number(movement.qty || 0));
        if (!Number.isFinite(qty)) { movementOut = Number.POSITIVE_INFINITY; break; }
        if (inbound.has(type)) movementIn += qty;
        if (outbound.has(type)) movementOut += qty;
      }
      const bazarReserved = Math.max(0,
        bazarAllocations.reduce((sum: number, row: any) =>
          sum + Math.max(0, Number(row.allocated_qty || 0)), 0) - bazarUsed);
      const physicalRemaining = Math.max(0,
        Number(lot.stock_initial || 0) +
        Math.max(Number(lot.stock_added || 0), movementIn) -
        Number(lot.stock_used || 0) - movementOut);
      const remaining = Math.max(0, Math.min(allocated - healthdayUsed,
        physicalRemaining - bazarReserved));
      healthdayOptionDiagnostics.v6356MedanPhysicalRemaining = physicalRemaining;
      if (!Number.isFinite(remaining) || remaining <= 0) {
        healthdayOptionDiagnostics.v6356MedanExactGate = "NO_PHYSICAL_UNRESERVED_STOCK";
      } else {
        healthdayOptions.push({
          id: `healthday-medan181-exact-${exactVaccineId}-${exactLotId}`,
          session_id: sessionId, vaccine_id: exactVaccineId,
          lot_id: exactLotId, dose_number: 1, active: true,
          vaccine, lot, service_mode: "HEALTHDAY",
          option_source: "V6356_EXACT_SESSION_OWNED_LOT_RECHECK",
          sales_options: salesOffersByVaccine.get(exactVaccineId) || [],
          service_stock_allocated: allocated,
          service_stock_used: healthdayUsed,
          service_stock_remaining: remaining,
        });
        healthdayOptionDiagnostics.v6356MedanExactGate = "VERIFIED_RECOVERY";
        healthdayOptionDiagnostics.eligibleAllocatedLots += 1;
        healthdayOptionDiagnostics.ownedActiveLots += 1;
      }
    }
  }
  // V6356R MEDAN181 FORMENING ONLY: safe exact-lot recheck for a previously registered
  // Healthday benefit. Read-only. Never invent allocation, reassign a Lot,
  // alter a clinical record, or waive physical-stock/owner safeguards.
  // Historical SQL audit: Session 181 / FORMENING 23 / Lot E3202409015 ID 251.
  if (sessionId === 181 && serviceStock.enabled &&
      !healthdayOptions.some((item: any) =>
        Number(item.vaccine_id) === 23 && Number(item.lot_id) === 251)) {
    const exactVaccineId = 23;
    const exactLotId = 251;
    const [recheckAlloc, recheckLot, recheckVaccine, recheckItems,
      recheckMovements, recheckBazar] = await Promise.all([
      supabase.from("vaccination_session_stock_allocations")
        .select("lot_id,vaccine_id,allocated_qty,service_mode,active")
        .eq("session_id", sessionId).eq("lot_id", exactLotId)
        .eq("vaccine_id", exactVaccineId).eq("service_mode", "HEALTHDAY")
        .eq("active", true).limit(100),
      supabase.from("vaccination_vaccine_lots")
        .select("id,vaccine_id,lot_number,expiry_date,stock_initial,stock_added,stock_used,stock_scope,stock_session_id,active")
        .eq("id", exactLotId).eq("active", true).maybeSingle(),
      supabase.from("vaccination_vaccines")
        .select("id,name,brand,price,price_category,active")
        .eq("id", exactVaccineId).eq("active", true).maybeSingle(),
      supabase.from("vaccination_registration_items")
        .select("id,lot_id,service_mode,status,active")
        .eq("session_id", sessionId).eq("lot_id", exactLotId)
        .eq("active", true).limit(20000),
      supabase.from("vaccination_inventory_movements")
        .select("lot_id,movement_type,qty")
        .eq("lot_id", exactLotId).limit(20000),
      supabase.from("vaccination_session_stock_allocations")
        .select("lot_id,allocated_qty,service_mode,active")
        .eq("session_id", sessionId).eq("lot_id", exactLotId)
        .eq("service_mode", "BAZAR").eq("active", true).limit(100),
    ]);
    const anyError = [recheckAlloc, recheckLot, recheckVaccine,
      recheckItems, recheckMovements, recheckBazar]
      .find((result: any) => result.error)?.error;
    if (anyError) return fail(`V6356R: pemeriksaan lot Formening Medan gagal: ${anyError.message}`, 500);

    const lot: any = recheckLot.data;
    const vaccine: any = recheckVaccine.data;
    const allocations: any[] = recheckAlloc.data || [];
    const items: any[] = recheckItems.data || [];
    const movements: any[] = recheckMovements.data || [];
    const bazarAllocations: any[] = recheckBazar.data || [];
    const allocated = Math.max(0, ...allocations.map((row: any) =>
      Math.max(0, Number(row.allocated_qty || 0))));
    // A DONE/FINISHED item is conservatively treated as used; do not create
    // free stock by excluding a possibly completed clinical item.
    const final = new Set(["ADMINISTERED", "DONE", "FINISHED"]);
    const healthdayUsed = items.filter((row: any) =>
      normalizeServiceMode(row.service_mode) === "HEALTHDAY" &&
      final.has(String(row.status || "").trim().toUpperCase())).length;
    const bazarUsed = items.filter((row: any) =>
      normalizeServiceMode(row.service_mode) === "BAZAR" &&
      final.has(String(row.status || "").trim().toUpperCase())).length;
    healthdayOptionDiagnostics.v6356FormeningAllocated = allocated;
    healthdayOptionDiagnostics.v6356FormeningFinalized = healthdayUsed;
    healthdayOptionDiagnostics.v6356FormeningExactGate = "RECHECK_PENDING";

    // Pagination or duplicate/ambiguous allocation data is not proof of stock.
    if (items.length >= 20000 || movements.length >= 20000 ||
        allocations.length >= 100 || bazarAllocations.length >= 100) {
      healthdayOptionDiagnostics.v6356FormeningExactGate = "RECHECK_TOO_MANY_ROWS";
    } else if (!lot || !vaccine || allocations.length !== 1 ||
        Number(lot.vaccine_id) !== exactVaccineId ||
        Number(lot.stock_session_id || 0) !== sessionId ||
        String(lot.stock_scope || "").trim().toUpperCase() !== "SESSION" ||
        /(^|[^A-Z])BAZAR([^A-Z]|$)/i.test(String(vaccine.name || ""))) {
      healthdayOptionDiagnostics.v6356FormeningExactGate = "LOT_OR_OWNERSHIP_MISMATCH";
    } else if (allocated <= 0 || allocated - healthdayUsed <= 0) {
      healthdayOptionDiagnostics.v6356FormeningExactGate = "NO_UNUSED_HEALTHDAY_QUOTA";
    } else {
      const inbound = new Set(["STOCK_IN", "IN", "ADD", "ADDED", "RESTOCK", "RETURN_STOCK", "STOCK_RETURN", "RETURN_IN", "ADJUSTMENT_IN", "STOCK_TRANSFER_IN"]);
      const outbound = new Set(["STOCK_OUT_ADJUSTMENT", "ADJUSTMENT_OUT", "MANUAL_STOCK_OUT", "STOCK_REDUCTION", "STOCK_TRANSFER_OUT"]);
      let movementIn = 0;
      let movementOut = 0;
      for (const movement of movements) {
        const type = String(movement.movement_type || "").trim().toUpperCase();
        const qty = Math.abs(Number(movement.qty || 0));
        if (!Number.isFinite(qty)) { movementOut = Number.POSITIVE_INFINITY; break; }
        if (inbound.has(type)) movementIn += qty;
        if (outbound.has(type)) movementOut += qty;
      }
      const bazarReserved = Math.max(0,
        bazarAllocations.reduce((sum: number, row: any) =>
          sum + Math.max(0, Number(row.allocated_qty || 0)), 0) - bazarUsed);
      const physicalRemaining = Math.max(0,
        Number(lot.stock_initial || 0) +
        Math.max(Number(lot.stock_added || 0), movementIn) -
        Number(lot.stock_used || 0) - movementOut);
      const remaining = Math.max(0, Math.min(allocated - healthdayUsed,
        physicalRemaining - bazarReserved));
      healthdayOptionDiagnostics.v6356FormeningPhysicalRemaining = physicalRemaining;
      if (!Number.isFinite(remaining) || remaining <= 0) {
        healthdayOptionDiagnostics.v6356FormeningExactGate = "NO_PHYSICAL_UNRESERVED_STOCK";
      } else {
        healthdayOptions.push({
          id: `healthday-medan181-exact-${exactVaccineId}-${exactLotId}`,
          session_id: sessionId, vaccine_id: exactVaccineId,
          lot_id: exactLotId, dose_number: 1, active: true,
          vaccine, lot, service_mode: "HEALTHDAY",
          option_source: "V6356R_FORMENING_EXACT_SESSION_OWNED_LOT_RECHECK",
          sales_options: salesOffersByVaccine.get(exactVaccineId) || [],
          service_stock_allocated: allocated,
          service_stock_used: healthdayUsed,
          service_stock_remaining: remaining,
        });
        healthdayOptionDiagnostics.v6356FormeningExactGate = "VERIFIED_RECOVERY";
        healthdayOptionDiagnostics.eligibleAllocatedLots += 1;
        healthdayOptionDiagnostics.ownedActiveLots += 1;
      }
    }
  }
  // V6357_SAFE_HEALTHDAY_RECHECK: only recover a missing option when a real,
  // active same-session allocation and matching SESSION-owned lot are proven.
  // This is read-only. No inferred allocation, registration, injection or stock writes.
  const v6357Recovery: {
    attempted: boolean;
    recovered: number;
    allocationRows: number;
    gates: Array<{ vaccineId: number; lotId: number; reason: string }>;
  } = { attempted: false, recovered: 0, allocationRows: 0, gates: [] };

  if (serviceStock.enabled) {
    const recheckAllocations = await supabase
      .from("vaccination_session_stock_allocations")
      .select("session_id,vaccine_id,lot_id,service_mode,allocated_qty,active")
      .eq("session_id", sessionId)
      .eq("service_mode", "HEALTHDAY")
      .eq("active", true)
      .limit(5000);
    if (recheckAllocations.error) return fail(recheckAllocations.error.message, 500);
    const rows: any[] = recheckAllocations.data || [];
    v6357Recovery.allocationRows = rows.length;
    if (rows.length >= 5000) return fail("Alokasi Session terlalu banyak untuk recheck aman.", 409);
    const missingRows = rows.filter((row: any) =>
      !healthdayOptions.some((option: any) =>
        Number(option.vaccine_id) === Number(row.vaccine_id) &&
        Number(option.lot_id) === Number(row.lot_id)));
    if (missingRows.length) {
      v6357Recovery.attempted = true;
      const lotIds = Array.from(new Set<number>(missingRows.map((r: any) => Number(r.lot_id || 0))
        .filter((id: number) => Number.isInteger(id) && id > 0)));
      const vaccineIds = Array.from(new Set<number>(missingRows.map((r: any) => Number(r.vaccine_id || 0))
        .filter((id: number) => Number.isInteger(id) && id > 0)));
      if (lotIds.length && vaccineIds.length) {
        const [lotsResult, vaccinesResult, itemsResult, movementsResult, bazarResult] = await Promise.all([
          supabase.from("vaccination_vaccine_lots")
            .select("id,vaccine_id,lot_number,expiry_date,stock_initial,stock_added,stock_used,stock_scope,stock_session_id,active")
            .in("id", lotIds).eq("active", true).limit(5000),
          supabase.from("vaccination_vaccines")
            .select("id,name,brand,price,price_category,active")
            .in("id", vaccineIds).eq("active", true).limit(5000),
          supabase.from("vaccination_registration_items")
            .select("id,lot_id,service_mode,status,active")
            .eq("session_id", sessionId).in("lot_id", lotIds)
            .eq("active", true).limit(20000),
          supabase.from("vaccination_inventory_movements")
            .select("lot_id,movement_type,qty")
            .in("lot_id", lotIds).limit(20000),
          supabase.from("vaccination_session_stock_allocations")
            .select("lot_id,service_mode,allocated_qty,active")
            .eq("session_id", sessionId).eq("service_mode", "BAZAR")
            .eq("active", true).in("lot_id", lotIds).limit(5000),
        ]);
        const broken = [lotsResult, vaccinesResult, itemsResult, movementsResult, bazarResult]
          .find((result: any) => result.error)?.error;
        if (broken) return fail("Recheck stok vaksin gagal: " + broken.message, 500);
        if ((itemsResult.data || []).length >= 20000 ||
            (movementsResult.data || []).length >= 20000 ||
            (bazarResult.data || []).length >= 5000 ||
            (lotsResult.data || []).length >= 5000 ||
            (vaccinesResult.data || []).length >= 5000) {
          return fail("Recheck stok vaksin melebihi batas baca aman; tidak membuka registrasi.", 409);
        }
        const lots = new Map<number, any>((lotsResult.data || []).map((r: any) => [Number(r.id), r]));
        const vaccines = new Map<number, any>((vaccinesResult.data || []).map((r: any) => [Number(r.id), r]));
        const finalStatuses = new Set(["ADMINISTERED", "DONE", "FINISHED"]);
        const finalByLot = new Map<number, number>();
        const usedByMode = new Map<string, number>();
        for (const item of itemsResult.data || []) {
          const status = String(item.status || "").trim().toUpperCase();
          if (!finalStatuses.has(status)) continue;
          const lotId = Number(item.lot_id || 0);
          const key = `${lotId}:${normalizeServiceMode(item.service_mode)}`;
          finalByLot.set(lotId, (finalByLot.get(lotId) || 0) + 1);
          usedByMode.set(key, (usedByMode.get(key) || 0) + 1);
        }
        const inTypes = new Set(["STOCK_IN", "IN", "ADD", "ADDED", "RESTOCK", "RETURN_STOCK", "STOCK_RETURN", "RETURN_IN", "ADJUSTMENT_IN", "STOCK_TRANSFER_IN"]);
        const outTypes = new Set(["STOCK_OUT_ADJUSTMENT", "ADJUSTMENT_OUT", "MANUAL_STOCK_OUT", "STOCK_REDUCTION", "STOCK_TRANSFER_OUT"]);
        const movementByLot = new Map<number, { inbound: number; outbound: number }>();
        for (const movement of movementsResult.data || []) {
          const id = Number(movement.lot_id || 0);
          const key = String(movement.movement_type || "").trim().toUpperCase();
          const qty = Math.abs(Number(movement.qty || 0));
          const current = movementByLot.get(id) || { inbound: 0, outbound: 0 };
          if (!Number.isFinite(qty)) { current.outbound = Number.POSITIVE_INFINITY; }
          else if (inTypes.has(key)) current.inbound += qty;
          else if (outTypes.has(key)) current.outbound += qty;
          movementByLot.set(id, current);
        }
        const bazarReservedByLot = new Map<number, number>();
        for (const row of bazarResult.data || []) {
          const id = Number(row.lot_id || 0);
          bazarReservedByLot.set(id, (bazarReservedByLot.get(id) || 0) +
            Math.max(0, Number(row.allocated_qty || 0)));
        }
        const duplicateAllocations = new Map<string, number>();
        for (const row of rows) {
          const key = `${Number(row.vaccine_id)}:${Number(row.lot_id)}`;
          duplicateAllocations.set(key, (duplicateAllocations.get(key) || 0) + 1);
        }
        for (const row of missingRows) {
          const vaccineId = Number(row.vaccine_id || 0);
          const lotId = Number(row.lot_id || 0);
          let reason = "VERIFIED_RECOVERY";
          const lot = lots.get(lotId);
          const vaccine = vaccines.get(vaccineId);
          const key = `${vaccineId}:${lotId}`;
          const allocated = Number(row.allocated_qty || 0);
          if (!vaccineId || !lotId || !Number.isFinite(allocated) || allocated <= 0) {
            reason = "INVALID_ALLOCATION";
          } else if (duplicateAllocations.get(key) !== 1) {
            reason = "DUPLICATE_ALLOCATION";
          } else if (!lot || !vaccine || Number(lot.vaccine_id) !== vaccineId ||
              String(lot.stock_scope || "").trim().toUpperCase() !== "SESSION" ||
              Number(lot.stock_session_id || 0) !== sessionId ||
              /(^|[^A-Z])BAZAR([^A-Z]|$)/i.test(String(vaccine.name || ""))) {
            reason = "LOT_OR_SESSION_OWNER_MISMATCH";
          } else {
            const used = usedByMode.get(`${lotId}:HEALTHDAY`) || 0;
            const movement = movementByLot.get(lotId) || { inbound: 0, outbound: 0 };
            const physicalRemaining = Number(lot.stock_initial || 0) +
              Math.max(Number(lot.stock_added || 0), movement.inbound) -
              Math.max(Number(lot.stock_used || 0), finalByLot.get(lotId) || 0) -
              movement.outbound;
            const bazarReserved = Math.max(0, (bazarReservedByLot.get(lotId) || 0) -
              (usedByMode.get(`${lotId}:BAZAR`) || 0));
            const remaining = Math.min(allocated - used, physicalRemaining - bazarReserved);
            if (!Number.isFinite(remaining) || remaining <= 0) reason = "NO_VERIFIED_REMAINING_STOCK";
            if (reason === "VERIFIED_RECOVERY") {
              healthdayOptions.push({
                id: `healthday-verified-${sessionId}-${vaccineId}-${lotId}`,
                session_id: sessionId, vaccine_id: vaccineId, lot_id: lotId,
                dose_number: 1, active: true, vaccine, lot, service_mode: "HEALTHDAY",
                option_source: "V6357_VERIFIED_ACTIVE_ALLOCATION_RECHECK",
                sales_options: salesOffersByVaccine.get(vaccineId) || [],
                service_stock_allocated: allocated,
                service_stock_used: used,
                service_stock_remaining: Math.floor(remaining),
              });
              v6357Recovery.recovered += 1;
            }
          }
          // Aggregated lot IDs only; no patient information or clinical writes.
          if (v6357Recovery.gates.length < 40) {
            v6357Recovery.gates.push({ vaccineId, lotId, reason });
          }
        }
      }
    }
    if (!rows.length && !healthdayOptions.length) {
      v6357Recovery.gates.push({ vaccineId: 0, lotId: 0, reason: "NO_ACTIVE_HEALTHDAY_ALLOCATION" });
    }
  }
  healthdayOptions.sort((a: any, b: any) =>
    `${a.vaccine?.name || ""} ${a.lot?.lot_number || ""}`.localeCompare(
      `${b.vaccine?.name || ""} ${b.lot?.lot_number || ""}`, "id"));

  healthdayOptionDiagnostics.availableOptions = healthdayOptions.length;

  if (healthdayBazarEnabled) {
    // V575_ADMIN_BAZAR_CATALOG_PARITY:
    // Align Admin's Bazar choices with the already-working Self Booking catalog.
    // A product may be Bazar-eligible by explicit assignment, Bazar allocation,
    // its BAZAR name, or the legacy priced fallback when no assignments exist.
    // Never exclude an allocated Bazar product just because an assignment row
    // is missing. Only use Session-owned active Lots; never move stock or IDs.
    // V576_ADMIN_BAZAR_PUBLIC_CATALOG_PARITY
    // V576: query the same Session-owned Lot + joined Vaccine relation used by
    // /api/vaccination/public-bazar, rather than separately materializing all
    // Master vaccines. This avoids mismatched catalog snapshots/references.
    // Same stock computation as Self Booking. Unlike the old V576 cap, this
    // considers stock movements, FINISHED/DONE records, and multiple allocations.
    // Never treat a missing allocation as extra stock.
    let bazarCanonicalStock: { enabled: boolean; map: Map<number, number> };
    try {
      bazarCanonicalStock = await loadBazarCanonicalStockRemaining(supabase, sessionId);
    } catch (error: any) {
      return fail(error?.message || "Gagal membaca stok Bazar yang sama dengan Self Booking.", 500);
    }

    const lotsResult = await supabase
      .from("vaccination_vaccine_lots")
      .select("id,vaccine_id,lot_number,expiry_date,stock_initial,stock_added,stock_used,active,stock_scope,stock_session_id,vaccine:vaccination_vaccines(id,name,brand,price,price_category,active)")
      .eq("stock_scope", "SESSION")
      .eq("stock_session_id", sessionId)
      .eq("active", true)
      .order("expiry_date", { ascending: true, nullsFirst: false })
      .order("id", { ascending: true })
      .limit(10000);

    if (lotsResult.error) return fail(lotsResult.error.message, 500);

    const bazarHasAllocations = bazarCanonicalStock.enabled;
    const seen = new Set<string>();
    bazarOptions = [];

    for (const lot of lotsResult.data || []) {
      const lotId = Number((lot as any)?.id || 0);
      const vaccineId = Number((lot as any)?.vaccine_id || 0);
      const vaccine = Array.isArray((lot as any)?.vaccine)
        ? (lot as any).vaccine[0]
        : (lot as any).vaccine;
      if (!lotId || !vaccineId || !vaccine || vaccine.active === false) continue;

      const basePrice = Number(vaccine.price || 0);
      const offers = (salesOffersByVaccine.get(vaccineId) || []).filter(
        (offer: any) => Number(offer?.price || 0) > 0,
      );
      const hasPrice = basePrice > 0 || offers.length > 0;
      if (!hasPrice) continue;

      const assignedBazar = bazarAssignments.ids.has(vaccineId);
      const allocatedBazar = serviceStock.map.has(`${lotId}:BAZAR`);
      const namedBazar = /(^|[^A-Z])BAZAR([^A-Z]|$)/i.test(String(vaccine.name || "").trim());
      const legacyPricedFallback = bazarAssignments.ids.size === 0 && hasPrice;
      if (!assignedBazar && !allocatedBazar && !namedBazar && !legacyPricedFallback) continue;

      // V577: Public Bazar source-of-truth for display eligibility.
      // Includes movement based inbound/adjustment, administered/FINISHED/DONE,
      // and the minimum of service quota and canonical Lot stock.
      const serviceAllocation = serviceStock.map.get(`${lotId}:BAZAR`);
      const remaining = bazarHasAllocations
        ? Number(bazarCanonicalStock.map.get(lotId) || 0)
        : null;
      if (bazarHasAllocations && Number(remaining || 0) <= 0) continue;

      const uniqueKey = `${vaccineId}:${lotId}`;
      if (seen.has(uniqueKey)) continue;
      seen.add(uniqueKey);

      bazarOptions.push({
        id: `bazar-${sessionId}-${vaccineId}-${lotId}`,
        session_id: sessionId,
        vaccine_id: vaccineId,
        lot_id: lotId,
        dose_number: 1,
        active: true,
        option_source: "BAZAR_SESSION_CATALOG",
        vaccine,
        lot,
        service_mode: "BAZAR",
        sales_options: offers,
        service_stock_allocated: serviceAllocation
          ? Number(serviceAllocation.allocated || 0)
          : null,
        service_stock_used: serviceAllocation
          ? Number(serviceAllocation.used || 0)
          : null,
        service_stock_remaining: remaining,
      });
    }
    // V576 diagnostic counters are returned for operator parity checks only;
    // they do not mutate inventory and don't affect booking submission.
    bazarOptions.sort((a: any, b: any) =>
      `${a.vaccine?.name || ""} ${a.vaccine?.brand || ""}`.localeCompare(
        `${b.vaccine?.name || ""} ${b.vaccine?.brand || ""}`,
        "id",
      ),
    );
  }

  return ok({
    session: sessionResult.data,
    options: healthdayOptions,
    healthdayOptions,
    bazarOptions,
    serviceStockEnabled: serviceStock.enabled,
    healthdayOptionDiagnostics,
    v6357Recovery,
    bazarAssignmentReady: bazarAssignments.enabled,
    bazarCatalogCount: bazarOptions.length,
    bazarCatalogSource: "SESSION_ACTIVE_LOTS_PUBLIC_STOCK_PARITY_V577",
  });
}
