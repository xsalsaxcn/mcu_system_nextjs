-- WELLNESS_OPTIONAL_COMPANY_COACH_V1
-- Installs a scoped roster and service-role functions. No existing coach,
-- participant, company, group or assignment rows are modified by installation.
BEGIN;
DO $guard$
DECLARE missing text;
BEGIN
  SELECT string_agg(r.tab || '.' || r.col, ', ') INTO missing
  FROM (VALUES
    ('wellness_companies','id'), ('wellness_companies','is_active'),
    ('wellness_group_units','id'), ('wellness_group_units','company_id'),
    ('wellness_group_units','parent_id'), ('wellness_group_units','unit_type'),
    ('wellness_group_units','name'), ('wellness_group_units','coach_name'),
    ('wellness_group_units','is_active'), ('wellness_group_units','updated_at'),
    ('wellness_coach_users','id'), ('wellness_coach_users','name'),
    ('wellness_coach_users','email'), ('wellness_coach_users','username'),
    ('wellness_coach_users','phone'), ('wellness_coach_users','access_code'),
    ('wellness_coach_users','is_active'), ('wellness_coach_users','updated_at'),
    ('wellness_coach_group_assignments','id'), ('wellness_coach_group_assignments','coach_user_id'),
    ('wellness_coach_group_assignments','wellness_group_unit_id'),
    ('wellness_coach_group_assignments','group_name'), ('wellness_coach_group_assignments','is_active')
  ) r(tab,col)
  WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema='public' AND c.table_name=r.tab AND c.column_name=r.col);
  IF missing IS NOT NULL THEN RAISE EXCEPTION 'SAFE STOP: missing columns: %', missing; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema='public'
      AND ((table_name IN ('wellness_coach_users','wellness_coach_group_assignments') AND column_name='is_active' AND data_type <> 'boolean')
        OR (table_name='wellness_group_units' AND column_name='is_active' AND data_type NOT IN ('smallint','integer','bigint','numeric'))
        OR (table_name IN ('wellness_companies','wellness_coach_users','wellness_group_units','wellness_coach_group_assignments') AND column_name='id' AND data_type NOT IN ('smallint','integer','bigint'))))
  THEN RAISE EXCEPTION 'SAFE STOP: existing Coach/Group types do not match the reviewed source.'; END IF;
END;
$guard$;

CREATE TABLE IF NOT EXISTS public.wellness_company_coach_memberships (
  company_id bigint NOT NULL REFERENCES public.wellness_companies(id),
  coach_user_id bigint NOT NULL REFERENCES public.wellness_coach_users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(company_id, coach_user_id)
);
ALTER TABLE public.wellness_company_coach_memberships ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.wellness_company_coach_memberships FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.wellness_company_coach_memberships TO service_role;

-- Nullable marker for NEW explicitly scoped assignments. Existing rows stay NULL.
ALTER TABLE public.wellness_coach_group_assignments
  ADD COLUMN IF NOT EXISTS onboarding_company_id bigint;

CREATE OR REPLACE FUNCTION public.wellness_company_coach_scope_v1()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
  WITH relations AS (
    SELECT m.company_id, m.coach_user_id FROM public.wellness_company_coach_memberships m
    UNION
    SELECT g.company_id, a.coach_user_id
    FROM public.wellness_coach_group_assignments a
    JOIN public.wellness_group_units g ON g.id = a.wellness_group_unit_id
    WHERE a.is_active IS TRUE AND coalesce(g.is_active::text,'1') IN ('1','true')
      AND g.company_id IS NOT NULL
      AND (a.onboarding_company_id IS NULL OR a.onboarding_company_id = g.company_id)
  ), scoped AS (
    SELECT u.id, u.name, u.email, u.username,
           jsonb_agg(DISTINCT r.company_id ORDER BY r.company_id) company_ids
    FROM relations r
    JOIN public.wellness_coach_users u ON u.id = r.coach_user_id
    JOIN public.wellness_companies c ON c.id = r.company_id
    WHERE u.is_active IS TRUE AND coalesce(c.is_active::text,'1') IN ('1','true')
      AND nullif(btrim(u.name),'') IS NOT NULL
      AND nullif(btrim(u.email),'') IS NOT NULL
      AND nullif(btrim(u.username),'') IS NOT NULL
    GROUP BY u.id, u.name, u.email, u.username
  )
  SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.name, s.id), '[]'::jsonb) FROM scoped s;
$function$;

CREATE OR REPLACE FUNCTION public.wellness_create_company_coach_v1(
  p_company_id bigint, p_name text, p_email text, p_username text, p_access_code text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_name text := regexp_replace(btrim(coalesce(p_name,'')), '[[:space:]]+', ' ', 'g');
  v_email text := lower(btrim(coalesce(p_email,'')));
  v_username text := lower(btrim(coalesce(p_username,'')));
  v_id bigint;
BEGIN
  IF char_length(v_name) NOT BETWEEN 2 AND 160 OR v_name ~ '[[:cntrl:]]'
    OR char_length(v_email) > 254 OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    OR v_username !~ '^[a-z0-9._-]{3,40}$'
    OR p_access_code IS NULL OR p_access_code !~ '^[A-F0-9]{12}$' THEN
    RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Data Coach tidak valid.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.wellness_companies c WHERE c.id=p_company_id AND coalesce(c.is_active::text,'1') IN ('1','true'))
    THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Perusahaan tidak aktif atau tidak ditemukan.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('wellness-coach-email:' || v_email,0));
  PERFORM pg_advisory_xact_lock(hashtextextended('wellness-coach-username:' || v_username,0));
  IF EXISTS (SELECT 1 FROM public.wellness_coach_users u WHERE lower(btrim(u.email))=v_email OR lower(btrim(u.username))=v_username)
    THEN RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='Email atau username Coach sudah digunakan.'; END IF;
  INSERT INTO public.wellness_coach_users(name,email,username,phone,access_code,is_active,updated_at)
    VALUES(v_name,v_email,v_username,NULL,p_access_code,true,now()) RETURNING id INTO v_id;
  INSERT INTO public.wellness_company_coach_memberships(company_id,coach_user_id) VALUES(p_company_id,v_id);
  RETURN jsonb_build_object('id',v_id,'name',v_name,'email',v_email,'username',v_username,'company_ids',jsonb_build_array(p_company_id));
END;
$function$;

-- A single transaction for create/assign. Null Coach means no assignment for a
-- NEW group only; never silently remove the Coach of an existing group.
CREATE OR REPLACE FUNCTION public.wellness_save_kelompok_optional_coach_v1(
  p_company_id bigint, p_name text, p_coach_user_id bigint, p_kelompok_id bigint
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_name text := regexp_replace(btrim(coalesce(p_name,'')), '[[:space:]]+', ' ', 'g');
  v_group public.wellness_group_units%ROWTYPE;
  v_coach public.wellness_coach_users%ROWTYPE;
  v_existing_assignment bigint;
  v_assignment jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.wellness_companies c WHERE c.id=p_company_id AND coalesce(c.is_active::text,'1') IN ('1','true'))
    THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Perusahaan tujuan tidak valid.'; END IF;
  -- Serialize all group changes through this function for the selected company.
  PERFORM pg_advisory_xact_lock(hashtextextended('wellness-company-groups:' || p_company_id::text,0));
  IF p_kelompok_id IS NOT NULL THEN
    IF p_coach_user_id IS NULL THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Pilih Coach untuk kelompok yang sudah ada.'; END IF;
    SELECT * INTO v_group FROM public.wellness_group_units g
      WHERE g.id=p_kelompok_id AND g.company_id=p_company_id AND g.unit_type='kelompok'
        AND coalesce(g.is_active::text,'1') IN ('1','true') FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Kelompok tidak berada di perusahaan yang dipilih.'; END IF;
    v_name := v_group.name;
  ELSE
    IF char_length(v_name) NOT BETWEEN 1 AND 160 OR v_name ~ '[[:cntrl:]]'
      THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Nama kelompok tidak valid.'; END IF;
    IF EXISTS (SELECT 1 FROM public.wellness_group_units g WHERE g.company_id=p_company_id AND g.unit_type='kelompok'
      AND lower(regexp_replace(btrim(g.name),'[[:space:]]+',' ','g'))=lower(v_name))
      THEN RAISE EXCEPTION USING ERRCODE='23505', MESSAGE='Kelompok sudah ada. Gunakan Atur Coach pada kartu kelompok.'; END IF;
  END IF;

  IF p_coach_user_id IS NOT NULL THEN
    SELECT * INTO v_coach FROM public.wellness_coach_users u
      WHERE u.id=p_coach_user_id AND u.is_active IS TRUE AND nullif(btrim(u.name),'') IS NOT NULL
        AND nullif(btrim(u.email),'') IS NOT NULL AND nullif(btrim(u.username),'') IS NOT NULL;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Akun Coach tidak valid.'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.wellness_company_coach_memberships m
      WHERE m.company_id=p_company_id AND m.coach_user_id=p_coach_user_id)
      AND NOT EXISTS (SELECT 1 FROM public.wellness_coach_group_assignments a
        JOIN public.wellness_group_units g ON g.id=a.wellness_group_unit_id
        WHERE a.coach_user_id=p_coach_user_id AND a.is_active IS TRUE AND g.company_id=p_company_id
          AND coalesce(g.is_active::text,'1') IN ('1','true')
          AND (a.onboarding_company_id IS NULL OR a.onboarding_company_id=p_company_id))
      THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Coach bukan bagian dari perusahaan tujuan.'; END IF;
  END IF;

  IF p_kelompok_id IS NULL THEN
    INSERT INTO public.wellness_group_units(company_id,parent_id,unit_type,name,coach_name,is_active)
      VALUES(p_company_id,NULL,'kelompok',v_name,CASE WHEN p_coach_user_id IS NOT NULL THEN v_coach.name ELSE NULL END,1)
      RETURNING * INTO v_group;
  END IF;
  IF p_coach_user_id IS NULL THEN
    RETURN jsonb_build_object('groupUnit',to_jsonb(v_group),'coach',NULL,'assignment',NULL);
  END IF;

  -- Only an explicit assignment action can change an existing group's coach.
  -- Preserve a currently active same-coach assignment (and its legacy semantics).
  SELECT a.id INTO v_existing_assignment FROM public.wellness_coach_group_assignments a
    WHERE a.wellness_group_unit_id=v_group.id AND a.coach_user_id=p_coach_user_id
      AND a.is_active IS TRUE ORDER BY a.id LIMIT 1 FOR UPDATE;
  IF v_existing_assignment IS NULL THEN
    SELECT a.id INTO v_existing_assignment FROM public.wellness_coach_group_assignments a
      WHERE a.wellness_group_unit_id=v_group.id AND a.coach_user_id=p_coach_user_id
      ORDER BY a.id LIMIT 1 FOR UPDATE;
    UPDATE public.wellness_coach_group_assignments SET is_active=false
      WHERE wellness_group_unit_id=v_group.id AND is_active IS TRUE;
    IF v_existing_assignment IS NULL THEN
      INSERT INTO public.wellness_coach_group_assignments(coach_user_id,wellness_group_unit_id,group_name,is_active,onboarding_company_id)
        VALUES(p_coach_user_id,v_group.id,v_group.name,true,p_company_id)
        RETURNING id INTO v_existing_assignment;
    ELSE
      UPDATE public.wellness_coach_group_assignments
        SET group_name=v_group.name,is_active=true,onboarding_company_id=p_company_id
        WHERE id=v_existing_assignment;
    END IF;
  ELSE
    UPDATE public.wellness_coach_group_assignments SET is_active=false
      WHERE wellness_group_unit_id=v_group.id AND is_active IS TRUE AND id<>v_existing_assignment;
  END IF;
  IF v_group.coach_name IS DISTINCT FROM v_coach.name THEN
    UPDATE public.wellness_group_units SET coach_name=v_coach.name,updated_at=now()
      WHERE id=v_group.id AND company_id=p_company_id RETURNING * INTO v_group;
  END IF;
  SELECT jsonb_build_object('id',a.id,'coach_user_id',a.coach_user_id,'wellness_group_unit_id',a.wellness_group_unit_id)
    INTO v_assignment FROM public.wellness_coach_group_assignments a WHERE a.id=v_existing_assignment;
  RETURN jsonb_build_object('groupUnit',to_jsonb(v_group),
    'coach',jsonb_build_object('id',v_coach.id,'name',v_coach.name), 'assignment',v_assignment);
END;
$function$;

REVOKE ALL ON FUNCTION public.wellness_company_coach_scope_v1() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.wellness_create_company_coach_v1(bigint,text,text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.wellness_save_kelompok_optional_coach_v1(bigint,text,bigint,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wellness_company_coach_scope_v1() TO service_role;
GRANT EXECUTE ON FUNCTION public.wellness_create_company_coach_v1(bigint,text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.wellness_save_kelompok_optional_coach_v1(bigint,text,bigint,bigint) TO service_role;
COMMIT;
NOTIFY pgrst, 'reload schema';

-- READ ONLY: install evidence; no names/participant records are returned.
SELECT jsonb_build_object(
 'roster_ready',to_regprocedure('public.wellness_company_coach_scope_v1()') IS NOT NULL,
 'create_ready',to_regprocedure('public.wellness_create_company_coach_v1(bigint,text,text,text,text)') IS NOT NULL,
 'group_ready',to_regprocedure('public.wellness_save_kelompok_optional_coach_v1(bigint,text,bigint,bigint)') IS NOT NULL,
 'anon_create_execute',has_function_privilege('anon','public.wellness_create_company_coach_v1(bigint,text,text,text,text)','EXECUTE'),
 'authenticated_create_execute',has_function_privilege('authenticated','public.wellness_create_company_coach_v1(bigint,text,text,text,text)','EXECUTE'),
 'service_role_create_execute',has_function_privilege('service_role','public.wellness_create_company_coach_v1(bigint,text,text,text,text)','EXECUTE'),
 'anon_roster_execute',has_function_privilege('anon','public.wellness_company_coach_scope_v1()','EXECUTE'),
 'authenticated_roster_execute',has_function_privilege('authenticated','public.wellness_company_coach_scope_v1()','EXECUTE'),
 'service_role_roster_execute',has_function_privilege('service_role','public.wellness_company_coach_scope_v1()','EXECUTE'),
 'anon_group_execute',has_function_privilege('anon','public.wellness_save_kelompok_optional_coach_v1(bigint,text,bigint,bigint)','EXECUTE'),
 'authenticated_group_execute',has_function_privilege('authenticated','public.wellness_save_kelompok_optional_coach_v1(bigint,text,bigint,bigint)','EXECUTE'),
 'service_role_group_execute',has_function_privilege('service_role','public.wellness_save_kelompok_optional_coach_v1(bigint,text,bigint,bigint)','EXECUTE'),
 'membership_count',(SELECT count(*) FROM public.wellness_company_coach_memberships),
 'roster_count_by_company',coalesce((
   SELECT jsonb_object_agg(q.company_id,q.coach_count)
   FROM (SELECT x.company_id::text company_id,count(*) coach_count
         FROM jsonb_array_elements(public.wellness_company_coach_scope_v1()) AS u(coach)
         CROSS JOIN LATERAL jsonb_array_elements_text(u.coach->'company_ids') AS x(company_id)
         GROUP BY x.company_id) q
 ),'{}'::jsonb),
 'legacy_assignment_count',(SELECT count(*) FROM public.wellness_coach_group_assignments WHERE onboarding_company_id IS NULL),
 'scoped_assignment_count',(SELECT count(*) FROM public.wellness_coach_group_assignments WHERE onboarding_company_id IS NOT NULL)
) AS wellness_optional_company_coach_status;
