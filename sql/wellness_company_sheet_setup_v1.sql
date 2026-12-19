-- WELLNESS_COMPANY_SHEET_SETUP_V1 — connection metadata only, no submission routing.
BEGIN;
CREATE TABLE IF NOT EXISTS public.wellness_company_sheet_connections (
 company_id bigint PRIMARY KEY REFERENCES public.wellness_companies(id) ON DELETE RESTRICT,
 spreadsheet_id text NOT NULL UNIQUE CHECK(spreadsheet_id ~ '^[A-Za-z0-9_-]{20,150}$'),
 spreadsheet_title text NOT NULL DEFAULT '',
 tab_name text NOT NULL DEFAULT 'Form Responses' CHECK(tab_name='Form Responses'),
 tab_exists boolean NOT NULL DEFAULT false,
 connection_state text NOT NULL DEFAULT 'verified_setup_only' CHECK(connection_state='verified_setup_only'),
 verified_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.wellness_company_sheet_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.wellness_company_sheet_connections FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON TABLE public.wellness_company_sheet_connections TO service_role;
CREATE OR REPLACE FUNCTION public.wellness_save_company_sheet_setup_v1(
 p_company bigint,p_spreadsheet text,p_title text,p_tab_exists boolean,
 p_legacy_company bigint,p_legacy_spreadsheet text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $function$
DECLARE result_row public.wellness_company_sheet_connections%ROWTYPE;
BEGIN
 IF p_company IS NULL OR p_legacy_company IS NULL OR p_legacy_company<=0 OR p_company=p_legacy_company
   OR p_spreadsheet IS NULL OR p_spreadsheet !~ '^[A-Za-z0-9_-]{20,150}$'
   OR p_legacy_spreadsheet IS NULL OR p_legacy_spreadsheet !~ '^[A-Za-z0-9_-]{20,150}$'
   OR p_spreadsheet=p_legacy_spreadsheet OR p_tab_exists IS NULL THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Konfigurasi tidak valid atau milik integrasi legacy yang dilindungi.';
 END IF;
 PERFORM 1 FROM public.wellness_companies WHERE id=p_company AND coalesce(is_active::text,'1') IN ('1','true') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Perusahaan tidak aktif atau tidak ditemukan.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.wellness_companies WHERE id=p_legacy_company) THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Konfigurasi perusahaan legacy belum valid.';
 END IF;
 INSERT INTO public.wellness_company_sheet_connections(company_id,spreadsheet_id,spreadsheet_title,tab_exists,verified_at,updated_at)
 VALUES(p_company,p_spreadsheet,left(coalesce(p_title,''),250),p_tab_exists,now(),now())
 ON CONFLICT(company_id) DO UPDATE SET spreadsheet_id=excluded.spreadsheet_id,spreadsheet_title=excluded.spreadsheet_title,
   tab_exists=excluded.tab_exists,verified_at=now(),updated_at=now()
 RETURNING * INTO result_row;
 RETURN to_jsonb(result_row);
END;
$function$;
REVOKE ALL ON FUNCTION public.wellness_save_company_sheet_setup_v1(bigint,text,text,boolean,bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.wellness_save_company_sheet_setup_v1(bigint,text,text,boolean,bigint,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
SELECT jsonb_build_object(
 'setup_ready',to_regprocedure('public.wellness_save_company_sheet_setup_v1(bigint,text,text,boolean,bigint,text)') IS NOT NULL,
 'anon_execute',has_function_privilege('anon','public.wellness_save_company_sheet_setup_v1(bigint,text,text,boolean,bigint,text)','EXECUTE'),
 'authenticated_execute',has_function_privilege('authenticated','public.wellness_save_company_sheet_setup_v1(bigint,text,text,boolean,bigint,text)','EXECUTE'),
 'service_role_execute',has_function_privilege('service_role','public.wellness_save_company_sheet_setup_v1(bigint,text,text,boolean,bigint,text)','EXECUTE'),
 'anon_connections_read',has_table_privilege('anon','public.wellness_company_sheet_connections','SELECT'),
 'authenticated_connections_read',has_table_privilege('authenticated','public.wellness_company_sheet_connections','SELECT'),
 'connection_count',(SELECT count(*) FROM public.wellness_company_sheet_connections),
 'companies',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY id),'[]'::jsonb) FROM public.wellness_companies)
) AS wellness_company_sheet_setup_status;
