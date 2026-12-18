-- WELLNESS_MULTI_COMPANY_ONBOARDING_V1
-- Install the function ONLY. Running this file creates no company, participant,
-- log, target or assignment and edits no existing data.
BEGIN;
-- Guard the existing schema before registering the function.
DO $guard$
DECLARE missing_columns text;
BEGIN
  SELECT string_agg(r.table_name || '.' || r.column_name, ', ')
    INTO missing_columns
  FROM (VALUES
    ('wellness_companies','id'), ('wellness_companies','name'), ('wellness_companies','is_active'),
    ('wellness_program_parameters','company_id'), ('wellness_program_parameters','parameter_key'),
    ('wellness_program_parameters','label'), ('wellness_program_parameters','frequency'),
    ('wellness_program_parameters','filled_by'), ('wellness_program_parameters','sort_order'),
    ('wellness_program_parameters','is_enabled'), ('wellness_mini_mcu_parameters','company_id'),
    ('wellness_mini_mcu_parameters','parameter_key'), ('wellness_mini_mcu_parameters','label'),
    ('wellness_mini_mcu_parameters','unit'), ('wellness_mini_mcu_parameters','sort_order'),
    ('wellness_mini_mcu_parameters','is_enabled')
  ) AS r(table_name, column_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = r.table_name AND c.column_name = r.column_name
  );
  IF missing_columns IS NOT NULL THEN
    RAISE EXCEPTION 'SAFE STOP: missing columns: %', missing_columns;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND
      ((table_name = 'wellness_companies' AND column_name = 'is_active')
       OR (table_name IN ('wellness_program_parameters','wellness_mini_mcu_parameters') AND column_name = 'is_enabled'))
      AND data_type NOT IN ('smallint','integer','bigint','numeric')
  ) THEN
    RAISE EXCEPTION 'SAFE STOP: is_active/is_enabled schema differs from audited integer definitions';
  END IF;
END;
$guard$;
CREATE OR REPLACE FUNCTION public.wellness_create_company_onboarding_v1(
  p_name text, p_main_parameters jsonb, p_mini_parameters jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '[[:space:]]+', ' ', 'g');
  v_id bigint;
BEGIN
  IF char_length(v_name) < 2 OR char_length(v_name) > 160 OR v_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid company name';
  END IF;
  IF jsonb_typeof(p_main_parameters) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_mini_parameters) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid defaults';
  END IF;
  IF jsonb_array_length(p_main_parameters) = 0 OR jsonb_array_length(p_main_parameters) > 100
     OR jsonb_array_length(p_mini_parameters) = 0 OR jsonb_array_length(p_mini_parameters) > 100 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid defaults count';
  END IF;
  -- Serialize this onboarding function for identical normalized names.
  PERFORM pg_advisory_xact_lock(hashtextextended('wellness-company-onboarding:' || lower(v_name), 0));
  IF EXISTS (
    SELECT 1 FROM public.wellness_companies c
    WHERE lower(regexp_replace(btrim(c.name), '[[:space:]]+', ' ', 'g')) = lower(v_name)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Company already exists';
  END IF;
  INSERT INTO public.wellness_companies(name, is_active)
  VALUES(v_name, 1) RETURNING id INTO v_id;

  -- Only canonical parameter definitions supplied by the server; all enabled for
  -- a new company. Existing companies, personal data and settings untouched.
  INSERT INTO public.wellness_program_parameters
    (company_id, parameter_key, label, frequency, filled_by, sort_order, is_enabled)
  SELECT v_id, p.parameter_key, p.label, p.frequency, p.filled_by, p.sort_order, 1
  FROM jsonb_to_recordset(p_main_parameters) AS p(
    parameter_key text, label text, frequency text, filled_by text, sort_order integer
  );
  INSERT INTO public.wellness_mini_mcu_parameters
    (company_id, parameter_key, label, unit, sort_order, is_enabled)
  SELECT v_id, p.parameter_key, p.label, p.unit, p.sort_order, 1
  FROM jsonb_to_recordset(p_mini_parameters) AS p(
    parameter_key text, label text, unit text, sort_order integer
  );

  RETURN jsonb_build_object('id', v_id, 'name', v_name);
END;
$function$;
REVOKE ALL ON FUNCTION public.wellness_create_company_onboarding_v1(text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wellness_create_company_onboarding_v1(text,jsonb,jsonb) TO service_role;
COMMIT;
-- Refresh PostgREST schema cache (no changes to data).
NOTIFY pgrst, 'reload schema';

-- READ-ONLY schema evidence: does the live database still enforce global KODE uniqueness?
-- No constraint or index is modified. Return this result to the private chat.
SELECT jsonb_build_object(
  'function_ready', to_regprocedure('public.wellness_create_company_onboarding_v1(text,jsonb,jsonb)') IS NOT NULL,
  'anon_execute', has_function_privilege('anon', 'public.wellness_create_company_onboarding_v1(text,jsonb,jsonb)', 'EXECUTE'),
  'authenticated_execute', has_function_privilege('authenticated', 'public.wellness_create_company_onboarding_v1(text,jsonb,jsonb)', 'EXECUTE'),
  'service_role_execute', has_function_privilege('service_role', 'public.wellness_create_company_onboarding_v1(text,jsonb,jsonb)', 'EXECUTE'),
  'participant_unique_indexes', coalesce((
    SELECT jsonb_agg(jsonb_build_object('name', indexname, 'definition', indexdef) ORDER BY indexname)
    FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'wellness_participants'
      AND indexdef ILIKE '%UNIQUE%'
  ), '[]'::jsonb)
) AS wellness_onboarding_schema_status;
