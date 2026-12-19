-- WELLNESS_COMPANY_CATALOG_RPC_V4
-- Install one SELECT-only RPC. No INSERT/UPDATE/DELETE of existing records,
-- no changes to existing RLS policies, no Google credential or spreadsheet writes.
BEGIN;
CREATE OR REPLACE FUNCTION public.wellness_read_company_catalog_v4(p_company_id bigint)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'marker', 'WELLNESS_COMPANY_CATALOG_RPC_V4',
    'rows', COALESCE(
      jsonb_agg(jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'is_active', c.is_active,
        'code', to_jsonb(c)->>'code',
        'slug', to_jsonb(c)->>'slug',
        'registration_mode', COALESCE(p.mode,'import_only'),
        'registration_domains', COALESCE(p.domains, ARRAY[]::text[])
      ) ORDER BY c.name, c.id), '[]'::jsonb)
  )
  FROM public.wellness_companies c
  LEFT JOIN public.wellness_company_registration_policies p ON p.company_id=c.id
  WHERE p_company_id IS NULL OR c.id=p_company_id
$function$;
-- VOLATILE deliberately requires a fresh POST query; body is SELECT-only.
REVOKE ALL ON FUNCTION public.wellness_read_company_catalog_v4(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wellness_read_company_catalog_v4(bigint) TO service_role;

-- Smoke-test this specific production master as the actual service role.
-- The runtime function itself is generic and contains no hardcoded company IDs.
-- Mismatch rolls the installation back, rather than enabling a wrong database.
SET LOCAL ROLE service_role;
DO $verify$
DECLARE catalog jsonb; expected record;
BEGIN
  catalog := public.wellness_read_company_catalog_v4(NULL);
  IF catalog->>'marker' IS DISTINCT FROM 'WELLNESS_COMPANY_CATALOG_RPC_V4'
     OR jsonb_typeof(catalog->'rows') IS DISTINCT FROM 'array'
  THEN RAISE EXCEPTION 'SAFE STOP: unexpected catalog response'; END IF;
  FOR expected IN SELECT * FROM (VALUES
    (1,'pt harmon test'),(2,'pt guntner indonesia'),(3,'pt inharmony mahendra djaya')
  ) AS x(id,name) LOOP
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(catalog->'rows') r
      WHERE r->>'id'=expected.id::text
      AND lower(regexp_replace(btrim(r->>'name'),'[[:space:]]+',' ','g'))=expected.name
      AND r->>'is_active'='1')
    THEN RAISE EXCEPTION 'SAFE STOP: expected active company ID % unavailable to service_role; check Production Supabase project',expected.id;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.wellness_read_company_catalog_v4(3)->'rows') r WHERE r->>'id'='3' AND r->>'is_active'='1')
  THEN RAISE EXCEPTION 'SAFE STOP: scoped lookup of company ID 3 failed'; END IF;
END
$verify$;
RESET ROLE;
DO $permission$
BEGIN
  IF has_function_privilege('anon','public.wellness_read_company_catalog_v4(bigint)','EXECUTE')
     OR has_function_privilege('authenticated','public.wellness_read_company_catalog_v4(bigint)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.wellness_read_company_catalog_v4(bigint)','EXECUTE')
  THEN RAISE EXCEPTION 'SAFE STOP: incorrect RPC permissions'; END IF;
END
$permission$;
COMMIT;
NOTIFY pgrst, 'reload schema';
-- Read-only result. EXPECT SQL_CATALOG_PASS and IDs 1, 2, 3, all active.
SELECT 'SQL_CATALOG_PASS' AS status,
       r->>'id' AS id, r->>'name' AS name, r->>'is_active' AS is_active,
       r->>'registration_mode' AS registration_mode
FROM jsonb_array_elements(public.wellness_read_company_catalog_v4(NULL)->'rows') r
ORDER BY (r->>'id')::bigint;
