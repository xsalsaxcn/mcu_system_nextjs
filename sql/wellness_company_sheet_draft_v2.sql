-- WELLNESS_COMPANY_SHEET_DRAFT_V2
-- Draft-only configuration. No Google access, submission, evidence or routing writes.
BEGIN;
DO $guard$
BEGIN
 IF to_regclass('public.wellness_company_sheet_connections') IS NULL
    OR to_regprocedure('public.wellness_save_company_sheet_setup_v1(bigint,text,text,boolean,bigint,text)') IS NULL THEN
   RAISE EXCEPTION 'SAFE STOP: install wellness_company_sheet_setup_v1.sql first.';
 END IF;
END;
$guard$;
CREATE TABLE IF NOT EXISTS public.wellness_company_sheet_drafts (
 company_id bigint PRIMARY KEY REFERENCES public.wellness_companies(id) ON DELETE RESTRICT,
 spreadsheet_id text NOT NULL UNIQUE CHECK(spreadsheet_id ~ '^[A-Za-z0-9_-]{20,150}$'),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.wellness_company_sheet_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.wellness_company_sheet_drafts FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.wellness_company_sheet_drafts TO service_role;

CREATE OR REPLACE FUNCTION public.wellness_save_company_sheet_draft_v2(
 p_company bigint,p_spreadsheet text,p_legacy_company bigint,p_legacy_spreadsheet text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $fn$
DECLARE target_name text; saved public.wellness_company_sheet_drafts%ROWTYPE;
BEGIN
 IF p_company IS NULL OR p_company<=0 OR p_spreadsheet IS NULL
   OR p_spreadsheet !~ '^[A-Za-z0-9_-]{20,150}$'
   OR p_company=p_legacy_company OR p_spreadsheet=p_legacy_spreadsheet THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Link tidak valid atau integrasi legacy dilindungi.';
 END IF;
 -- Allow inactive company drafts because they do not authorize or route data.
 SELECT name INTO target_name FROM public.wellness_companies WHERE id=p_company FOR UPDATE;
 IF NOT FOUND OR lower(regexp_replace(btrim(target_name),'[[:space:]]+',' ','g'))='pt guntner indonesia' THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Perusahaan tidak ditemukan atau integrasi Guntner dilindungi.';
 END IF;
 IF EXISTS(SELECT 1 FROM public.wellness_company_sheet_connections WHERE spreadsheet_id=p_spreadsheet AND company_id<>p_company) THEN
   RAISE EXCEPTION USING ERRCODE='23505',MESSAGE='Sheet sudah terhubung ke perusahaan lain.';
 END IF;
 INSERT INTO public.wellness_company_sheet_drafts(company_id,spreadsheet_id,updated_at)
 VALUES(p_company,p_spreadsheet,now())
 ON CONFLICT(company_id) DO UPDATE SET spreadsheet_id=excluded.spreadsheet_id,updated_at=now()
 RETURNING * INTO saved;
 RETURN to_jsonb(saved);
END;
$fn$;
REVOKE ALL ON FUNCTION public.wellness_save_company_sheet_draft_v2(bigint,text,bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.wellness_save_company_sheet_draft_v2(bigint,text,bigint,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;

-- READ ONLY: status registry and non-sensitive company names/active flags.
SELECT jsonb_build_object(
 'draft_ready', to_regprocedure('public.wellness_save_company_sheet_draft_v2(bigint,text,bigint,text)') IS NOT NULL,
 'service_role_execute',has_function_privilege('service_role','public.wellness_save_company_sheet_draft_v2(bigint,text,bigint,text)','EXECUTE'),
 'anon_execute',has_function_privilege('anon','public.wellness_save_company_sheet_draft_v2(bigint,text,bigint,text)','EXECUTE'),
 'authenticated_execute',has_function_privilege('authenticated','public.wellness_save_company_sheet_draft_v2(bigint,text,bigint,text)','EXECUTE'),
 'anon_read',has_table_privilege('anon','public.wellness_company_sheet_drafts','SELECT'),
 'authenticated_read',has_table_privilege('authenticated','public.wellness_company_sheet_drafts','SELECT'),
 'companies',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'is_active',c.is_active,'registration_mode',coalesce(p.mode,'import_only')) ORDER BY c.id),'[]'::jsonb) FROM public.wellness_companies c LEFT JOIN public.wellness_company_registration_policies p ON p.company_id=c.id)
) AS wellness_sheet_draft_status;
