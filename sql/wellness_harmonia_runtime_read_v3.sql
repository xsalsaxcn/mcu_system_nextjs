-- HARMONIA_RUNTIME_READ_V3 -- Read-only RPCs, installed in existing Wellness DB.
-- Does not alter rows, credentials, RLS, point/streak rules, or Sheet routing.
BEGIN;
DO $$ BEGIN
 IF to_regclass('public.wellness_company_nutrition_routes') IS NULL OR
    to_regclass('public.wellness_company_nutrition_slots') IS NULL OR
    to_regclass('public.wellness_coach_notes') IS NULL THEN
   RAISE EXCEPTION 'Install previous Wellness migrations first';
 END IF;
END $$;
CREATE OR REPLACE FUNCTION public.wellness_nutrition_read_snapshot_v3(p_company bigint,p_participants bigint[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 WITH cfg AS (
   SELECT c.spreadsheet_id,c.connection_state,c.tab_exists,d.spreadsheet_id AS draft_id,
          m.name AS company_name,m.is_active::text AS company_active,
          (SELECT l.name FROM public.wellness_companies l WHERE l.id=2) AS legacy_name,
          jsonb_build_object('company_id',r.company_id,'spreadsheet_id',r.spreadsheet_id,
          'enabled',r.enabled,'sheet_tab_id',r.sheet_tab_id,'next_row',r.next_row) AS route,
          NOT EXISTS(SELECT 1 FROM public.wellness_company_sheet_connections x WHERE x.spreadsheet_id=c.spreadsheet_id AND x.company_id<>p_company)
          AND NOT EXISTS(SELECT 1 FROM public.wellness_company_sheet_drafts x WHERE x.spreadsheet_id=c.spreadsheet_id AND x.company_id<>p_company) AS exclusive
   FROM public.wellness_companies m
   JOIN public.wellness_company_sheet_connections c ON c.company_id=m.id
   JOIN public.wellness_company_sheet_drafts d ON d.company_id=m.id
   JOIN public.wellness_company_nutrition_routes r ON r.company_id=m.id
   WHERE m.id=p_company AND p_company>0 AND p_company<>2
 ), scoped AS (
   SELECT cardinality(p_participants) BETWEEN 1 AND 5000
      AND NOT EXISTS(SELECT 1 FROM unnest(p_participants) AS q(pid)
        WHERE q.pid IS NULL OR q.pid<=0 OR NOT EXISTS(SELECT 1 FROM public.wellness_participants p WHERE p.id=q.pid AND p.wellness_company_id=p_company))
      AS scope_ok
 ), slots AS (
   SELECT s.row_number,s.participant_id,s.submission_id,s.state
   FROM public.wellness_company_nutrition_slots s
   WHERE s.company_id=p_company AND s.participant_id=ANY(p_participants)
     AND EXISTS(SELECT 1 FROM cfg) AND (SELECT scope_ok FROM scoped)
 ), totals AS (
   SELECT count(*) FILTER(WHERE state='active') AS active_count,
     coalesce(jsonb_agg(to_jsonb(slots) ORDER BY row_number) FILTER(WHERE state='active'),'[]'::jsonb) AS active_slots,
     coalesce(jsonb_agg(to_jsonb(slots) ORDER BY row_number) FILTER(WHERE state<>'active'),'[]'::jsonb) AS inactive_slots
   FROM slots
 )
 SELECT jsonb_build_object('version','HARMONIA_RUNTIME_READ_V3','scope_ok',coalesce((SELECT scope_ok FROM scoped),false),
     'active_count',t.active_count,'slots',t.active_slots,'inactive_slots',t.inactive_slots)
     || coalesce((SELECT to_jsonb(cfg) FROM cfg),'{}'::jsonb)
 FROM totals t;
$$;
CREATE OR REPLACE FUNCTION public.wellness_target_notes_snapshot_v3(p_company bigint,p_participant bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT jsonb_build_object('version','HARMONIA_RUNTIME_READ_V3','participant_id',p.id,
   'notes',(SELECT coalesce(jsonb_agg(to_jsonb(n) ORDER BY n.session_date,n.created_at,n.id),'[]'::jsonb)
            FROM public.wellness_coach_notes n WHERE n.participant_id=p.id))
 FROM public.wellness_participants p
 WHERE p.id=p_participant AND p.wellness_company_id=p_company AND p_company>0 AND p_company<>2;
$$;
REVOKE ALL ON FUNCTION public.wellness_nutrition_read_snapshot_v3(bigint,bigint[]),public.wellness_target_notes_snapshot_v3(bigint,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.wellness_nutrition_read_snapshot_v3(bigint,bigint[]),public.wellness_target_notes_snapshot_v3(bigint,bigint) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
