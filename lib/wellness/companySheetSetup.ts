// WELLNESS_COMPANY_SHEET_SETUP_V1
// Server-only metadata checks. Deliberately no data reads/writes or runtime routing.

import crypto from "crypto";

const SHEET_ID = /^[A-Za-z0-9_-]{20,150}$/;
const ACCOUNT_EMAIL = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.gserviceaccount\.com$/;
const SHEET_SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const DRIVE_METADATA_SCOPE = "https://www.googleapis.com/auth/drive.metadata.readonly";

export function parseCompanySpreadsheetLink(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.hostname !== "docs.google.com" || url.port || url.username || url.password) return null;
    const match = /^\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,150})(?:\/edit(?:\/)?|\/)?$/.exec(url.pathname);
    return match?.[1] || null;
  } catch { return null; }
}
function safeId(value: string) {
  return SHEET_ID.test(value) ? value : parseCompanySpreadsheetLink(value);
}
export function sheetSetupConfig() {
  const accountEmail = (process.env.WELLNESS_SHEETS_SERVICE_ACCOUNT_EMAIL || "").trim();
  const privateKey = (process.env.WELLNESS_SHEETS_SERVICE_ACCOUNT_PRIVATE_KEY || "").replace(/\\n/g,"\n").trim();
  const legacyCompanyText = (process.env.WELLNESS_LEGACY_COMPANY_ID || "").trim();
  const legacyCompanyId = /^[1-9]\d*$/.test(legacyCompanyText) && Number.isSafeInteger(Number(legacyCompanyText)) ? Number(legacyCompanyText) : null;
  const legacySpreadsheetId = safeId((process.env.WELLNESS_LEGACY_SPREADSHEET_ID || "").trim());
  return { accountEmail, privateKey, legacyCompanyId, legacySpreadsheetId,
    ready: ACCOUNT_EMAIL.test(accountEmail) && Boolean(privateKey) && Boolean(legacyCompanyId) && Boolean(legacySpreadsheetId) };
}
// Only non-secret fields may be returned to the admin page.
export function isProtectedLegacyCompany(name: unknown) {
  return String(name ?? "").trim().replace(/\s+/g," ").toLowerCase() === "pt guntner indonesia";
}
export function publicSheetSetupConfig() {
  const config = sheetSetupConfig();
  const missing: string[] = [];
  if (!ACCOUNT_EMAIL.test(config.accountEmail)) missing.push("WELLNESS_SHEETS_SERVICE_ACCOUNT_EMAIL");
  if (!config.privateKey) missing.push("WELLNESS_SHEETS_SERVICE_ACCOUNT_PRIVATE_KEY");
  if (!config.legacyCompanyId) missing.push("WELLNESS_LEGACY_COMPANY_ID");
  if (!config.legacySpreadsheetId) missing.push("WELLNESS_LEGACY_SPREADSHEET_ID");
  return { ready: config.ready, missing, accountEmail: ACCOUNT_EMAIL.test(config.accountEmail) ? config.accountEmail : "", legacyCompanyId: config.legacyCompanyId };
}

export class SheetSetupError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

const b64url = (data: string | Buffer) => Buffer.from(data).toString("base64url");
export async function accessToken(config: ReturnType<typeof sheetSetupConfig>) {
  const now = Math.floor(Date.now() / 1000);
  const assertionBody = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + b64url(JSON.stringify({
    iss: config.accountEmail, scope: SHEET_SCOPE + " " + DRIVE_METADATA_SCOPE,
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 600,
  }));
  let signature: string;
  try { signature = b64url(crypto.sign("RSA-SHA256", Buffer.from(assertionBody), config.privateKey)); }
  catch { throw new SheetSetupError("Private key service account tidak valid. Periksa environment server.", 503); }
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},
    body: new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:assertionBody + "." + signature}),
    redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000),
  });
  const json=await response.json().catch(()=>({}));
  if (!response.ok || typeof json.access_token !== "string") throw new SheetSetupError("Autentikasi Google service account gagal. Periksa key dan status Google Cloud.",503);
  return json.access_token as string;
}
export async function googleGet(url: string, token: string) {
  const response=await fetch(url,{method:"GET",headers:{Authorization:"Bearer "+token},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
  const json=await response.json().catch(()=>({}));
  if (!response.ok) {
    if (response.status===403 || response.status===404) throw new SheetSetupError("Google menolak akses. Pastikan Sheet dibagikan ke service account sebagai Editor, dan Sheets API serta Drive API aktif.",400);
    if (response.status===429) throw new SheetSetupError("Kuota Google sedang penuh. Coba lagi nanti.",429);
    throw new SheetSetupError("Gagal memeriksa akses Google. Coba lagi nanti.",503);
  }
  return json;
}
export async function verifyCompanySheet(companyId: number, url: unknown) {
  const config=sheetSetupConfig();
  if (!config.ready || !config.legacySpreadsheetId || !config.legacyCompanyId) throw new SheetSetupError("Konfigurasi service account dan pengaman Sheet legacy belum lengkap di server.",503);
  const id=parseCompanySpreadsheetLink(url);
  if (!id) throw new SheetSetupError("Masukkan link Google Sheets yang valid (docs.google.com/spreadsheets/d/...).");
  if (companyId===config.legacyCompanyId || id===config.legacySpreadsheetId) throw new SheetSetupError("Integrasi legacy dilindungi. Link Sheet Guntner tidak dapat dipakai ulang.");
  const token=await accessToken(config);
  // Drive capabilities is a metadata check, no health data or row content is fetched.
  const drive=await googleGet("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(id)+"?supportsAllDrives=true&fields=id,mimeType,trashed,capabilities(canEdit)",token);
  if(drive.id!==id || drive.mimeType!=="application/vnd.google-apps.spreadsheet" || drive.trashed===true || drive.capabilities?.canEdit!==true)
    throw new SheetSetupError("File bukan Google Sheets aktif atau service account belum memiliki akses Editor.");
  const sheet=await googleGet("https://sheets.googleapis.com/v4/spreadsheets/"+encodeURIComponent(id)+"?fields=spreadsheetId,properties(title),sheets(properties(title))",token);
  if(sheet.spreadsheetId!==id || !Array.isArray(sheet.sheets)) throw new SheetSetupError("Metadata spreadsheet belum terkonfirmasi.",503);
  return { id,title:String(sheet.properties?.title || "").slice(0,250),tabExists:sheet.sheets.some((item:any)=>item?.properties?.title==="Form Responses"),legacyCompanyId:config.legacyCompanyId,legacySpreadsheetId:config.legacySpreadsheetId };
}

// WELLNESS_COMPANY_SHEET_ROUTING_PROBE_V1
// Isolated synthetic write/read/delete: never writes Form Responses or enables live routing.
export async function probeVerifiedCompanySheet(companyId: number, id: string) {
  const config = sheetSetupConfig();
  if (!config.ready || !Number.isSafeInteger(companyId) || companyId <= 0 || !SHEET_ID.test(id) ||
      companyId === config.legacyCompanyId || id === config.legacySpreadsheetId) {
    throw new SheetSetupError("Tujuan uji tidak valid atau dilindungi (legacy).", 400);
  }
  const token = await accessToken(config);
  const base = "https://sheets.googleapis.com/v4/spreadsheets/" + encodeURIComponent(id);
  const meta = async () => {
    const result = await googleGet(base + "?fields=spreadsheetId,properties(title),sheets(properties(sheetId,title,gridProperties(columnCount)))", token);
    if (result.spreadsheetId !== id || !Array.isArray(result.sheets)) throw new SheetSetupError("Identitas Sheet belum terkonfirmasi.", 503);
    return result;
  };
  const batch = async (requests: unknown[]) => {
    const r = await fetch(base + ":batchUpdate", {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ requests }), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new SheetSetupError("Google menolak operasi tab dummy. Periksa akses Editor dan kuota.", 503);
    const payload = await r.json();
    if (payload.spreadsheetId !== id) throw new SheetSetupError("Identitas hasil operasi tidak sesuai.", 503);
  };
  const sheet = await meta();
  const responses = sheet.sheets.find((x: any) => x.properties?.title === "Form Responses");
  if (!responses || !Number.isInteger(responses.properties?.gridProperties?.columnCount))
    throw new SheetSetupError("Tab Form Responses tidak ditemukan atau format belum valid.");
  const headerResult = await googleGet(base + "/values/" + encodeURIComponent("'Form Responses'!1:1") + "?valueRenderOption=UNFORMATTED_VALUE", token);
  const headers: string[] = (Array.isArray(headerResult.values?.[0]) ? headerResult.values[0] : []).map((v: unknown) => String(v ?? "").trim());
  const required = ["Submission ID", "Participant ID", "Company", "Log Date", "Log Type", "Marker", "Nama Peserta"];
  const missing = required.filter(h => headers.filter(v => v === h).length !== 1);
  if (missing.length) throw new SheetSetupError("Header template tidak ditemukan atau duplikat: " + missing.join(", ") + ".");
  const nonce = crypto.randomUUID();
  const title = "__HARMONIA_ROUTE_TEST_" + nonce.replace(/-/g, "");
  const sheetId = crypto.randomInt(100000, 2147483647);
  if (sheet.sheets.some((x: any) => x.properties?.sheetId === sheetId || x.properties?.title === title))
    throw new SheetSetupError("ID uji sudah ada. Coba lagi.", 409);
  const row = ["HARMONIA_ROUTE_DUMMY", String(companyId), nonce];
  let readback = false;
  try {
    await batch([
      { addSheet: { properties: { sheetId, title, gridProperties: { rowCount: 3, columnCount: 3 } } } },
      { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows: [{ values: row.map(v => ({ userEnteredValue: { stringValue: v } })) }], fields: "userEnteredValue" } },
    ]);
    const data = await googleGet(base + "/values/" + encodeURIComponent("'" + title + "'!A1:C1") + "?valueRenderOption=UNFORMATTED_VALUE", token);
    if (JSON.stringify(data.values?.[0]) !== JSON.stringify(row)) throw new SheetSetupError("Data dummy tidak cocok. Uji dibatalkan.", 503);
    readback = true;
  } finally {
    // Retry-free cleanup of only the exact temporary tab just allocated by this request.
    try {
      const current = await meta();
      const own = current.sheets.find((x: any) => x.properties?.sheetId === sheetId && x.properties?.title === title);
      if (own) {
        await batch([{ deleteSheet: { sheetId } }]);
        const after = await meta();
        if (after.sheets.some((x: any) => x.properties?.sheetId === sheetId || x.properties?.title === title))
          throw new Error("Cleanup not confirmed");
      } else if (current.sheets.some((x: any) => x.properties?.sheetId === sheetId || x.properties?.title === title)) {
        throw new Error("Temporary tab identity changed");
      }
    } catch {
      throw new SheetSetupError("Pembersihan tab dummy belum terkonfirmasi. Periksa dan hapus hanya tab " + title + " jika masih ada.", 503);
    }
  }
  if (!readback) throw new SheetSetupError("Readback dummy belum terkonfirmasi.", 503);
  return { companyId, spreadsheetId: id, headerCheck: true, readback: true, cleanup: true, liveRouting: false, checkedAt: new Date().toISOString() };
}
