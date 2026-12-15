import { cleanCellValue } from "@/lib/shared/corporatePdf";
// Corporate RO legacy flattened fields: only batches verified against the original workbook.
// Never infer a radiology conclusion from an unverified generic or numbered column.
const VERIFIED_BATCHES: Record<string, string> = {"61": "ai-mcu-corp-v1-f69224c50bb7887c485bcf41e1745face12efcda530b86d2be13d27926887542", "62": "ai-mcu-corp-v1-2a6e8c55f6952e1e9ef47862b23e52ca3eb19949863c807fd67eaa4726a45997", "63": "ai-mcu-corp-v1-a3587fcc12864901deae14c753c3184831c357dec579c83b6f7406e323256172", "64": "ai-mcu-corp-v1-37b15cb111a010084d7ed46b4ff8d0b5cc9106b19eeec75c351c83a3737d28de"};
const normalized = (v: unknown) => cleanCellValue(v).replace(/_?x000d_?/gi, "\n").replace(/\s+/g, " ").trim();
const nameKey = (v: unknown) => cleanCellValue(v).toLowerCase().replace(/[^a-z0-9]+/g, "");
const idKey = (v: unknown) => cleanCellValue(v).replace(/^0+(?=\d)/, "").toLowerCase();
const same = (a: unknown, b: unknown, key: (v: unknown) => string) => Boolean(key(a)) && key(a) === key(b);
export function verifiedCorporateRo(p: any, imported: any, raw: Record<string, unknown>): {result: string; conclusion: string} | null {
  const batch = VERIFIED_BATCHES[String(p.source_id)];
  if (!batch) return null;
  if (Number(imported?.source_id) !== Number(p.source_id) || imported?.dataset_role !== "new" ||
      imported?.upload_batch_id !== batch || Number(imported?.participant_id) !== Number(p.id) ||
      !same(raw.NIK, imported.nik, idKey) || !same(raw.NOMCU, imported.mcu_id, idKey) ||
      !same(raw.NAMA, imported.participant_name, nameKey) || !same(p.nik, imported.nik, idKey) ||
      !same(p.mcu_id, imported.mcu_id, idKey) || !same(p.name, imported.participant_name, nameKey)) {
    throw new Error("Corporate RO: import provenance or participant identity differs; review source.");
  }
  const result = cleanCellValue(raw["RO:Hasil"]);
  const conclusion = cleanCellValue(raw.Kesimpulan);
  if (!result || !conclusion || normalized(result) !== normalized(raw.Hasil) ||
      normalized(conclusion) !== normalized(raw["KESIMPULAN__2"]) || /gdrive:\/\/|https?:\/\//i.test(result + "\n" + conclusion)) {
    throw new Error("Corporate RO: verified clinical aliases missing or conflicting.");
  }
  return {result, conclusion};
}
