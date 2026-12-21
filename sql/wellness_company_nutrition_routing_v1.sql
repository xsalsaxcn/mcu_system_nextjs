-- WELLNESS_COMPANY_NUTRITION_ROUTING_V1. Metadata only; nutrition remains in company Sheet.
BEGIN;
DO $$ BEGIN
 IF to_regclass('public.wellness_company_sheet_connections') IS NULL
 OR to_regclass('public.wellness_company_sheet_drafts') IS NULL
 OR to_regclass('public.wellness_gemini_food_quota_v1') IS NULL THEN
 RAISE EXCEPTION 'SAFE STOP: install existing company Sheet setup and Gemini quota SQL first';
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.wellness_company_nutrition_routes (
 company_id bigint PRIMARY KEY REFERENCES public.wellness_companies(id) ON DELETE RESTRICT,
 spreadsheet_id text NOT NULL UNIQUE CHECK(spreadsheet_id ~ '^[A-Za-z0-9_-]{20,150}$'),
 sheet_tab_id integer, enabled boolean NOT NULL DEFAULT false,
 next_row integer NOT NULL DEFAULT 2 CHECK(next_row >= 2),
 lease_token text, lease_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.wellness_company_nutrition_slots (
 company_id bigint NOT NULL REFERENCES public.wellness_company_nutrition_routes(company_id) ON DELETE RESTRICT,
 participant_id bigint NOT NULL REFERENCES public.wellness_participants(id) ON DELETE RESTRICT,
 submission_id text NOT NULL CHECK(submission_id ~ '^[A-Za-z0-9_-]{8,160}$'),
 row_number integer NOT NULL CHECK(row_number >= 2),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','active','deleted')),
 evidence_path text,
 PRIMARY KEY(company_id,submission_id), UNIQUE(company_id,row_number)
);
ALTER TABLE public.wellness_company_nutrition_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wellness_company_nutrition_slots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.wellness_company_nutrition_routes, public.wellness_company_nutrition_slots FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.wellness_company_nutrition_routes, public.wellness_company_nutrition_slots TO service_role;
-- Once a reset or activation is initiated, the spreadsheet destination cannot be changed by a draft/save.
CREATE OR REPLACE FUNCTION public.wellness_nutrition_route_guard_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.wellness_company_nutrition_routes r WHERE r.company_id=OLD.company_id) THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Tujuan nutrisi terkunci'; END IF;
  IF NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.spreadsheet_id IS DISTINCT FROM OLD.spreadsheet_id THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Tujuan nutrisi terkunci';
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS wellness_nutrition_route_guard_v1 ON public.wellness_company_sheet_drafts;
CREATE TRIGGER wellness_nutrition_route_guard_v1 BEFORE UPDATE OR DELETE ON public.wellness_company_sheet_drafts FOR EACH ROW EXECUTE FUNCTION public.wellness_nutrition_route_guard_v1();
DROP TRIGGER IF EXISTS wellness_nutrition_route_guard_v1 ON public.wellness_company_sheet_connections;
CREATE TRIGGER wellness_nutrition_route_guard_v1 BEFORE UPDATE OR DELETE ON public.wellness_company_sheet_connections FOR EACH ROW EXECUTE FUNCTION public.wellness_nutrition_route_guard_v1();
CREATE OR REPLACE FUNCTION public.wellness_nutrition_lease_v1(p_company bigint,p_sheet text,p_token text,p_admin boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE r public.wellness_company_nutrition_routes%ROWTYPE;
BEGIN
 IF p_company IS NULL OR p_company<=0 OR p_company=2 OR p_token !~ '^[0-9a-f-]{36}$' THEN RAISE EXCEPTION 'Invalid nutrition lease'; END IF;
 -- Match and lock both existing configuration records before establishing immutable routing.
 PERFORM 1 FROM public.wellness_company_sheet_connections c JOIN public.wellness_company_sheet_drafts d USING(company_id)
 JOIN public.wellness_companies m ON m.id=c.company_id
 WHERE c.company_id=p_company AND c.spreadsheet_id=p_sheet AND d.spreadsheet_id=p_sheet AND (p_admin OR c.tab_exists)
 AND c.connection_state='verified_setup_only' AND m.is_active::text IN ('1','true') FOR UPDATE OF c,d;
 IF NOT FOUND THEN RAISE EXCEPTION 'Verified sheet mapping not found'; END IF;
 IF p_admin THEN
  INSERT INTO public.wellness_company_nutrition_routes(company_id,spreadsheet_id) VALUES(p_company,p_sheet) ON CONFLICT(company_id) DO NOTHING;
 END IF;
 UPDATE public.wellness_company_nutrition_routes SET lease_token=p_token,lease_until=now()+interval '3 minutes'
 WHERE company_id=p_company AND spreadsheet_id=p_sheet AND (p_admin OR enabled)
 AND (lease_until IS NULL OR lease_until<now()) RETURNING * INTO r;
 IF NOT FOUND THEN RAISE EXCEPTION 'Nutrition route disabled or busy'; END IF;
 RETURN to_jsonb(r);
END $$;
CREATE OR REPLACE FUNCTION public.wellness_nutrition_slot_v1(p_company bigint,p_participant bigint,p_submission text,p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE r public.wellness_company_nutrition_routes%ROWTYPE; s public.wellness_company_nutrition_slots%ROWTYPE;
BEGIN
 SELECT * INTO r FROM public.wellness_company_nutrition_routes WHERE company_id=p_company AND enabled AND lease_token=p_token AND lease_until>now() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Nutrition route lease unavailable'; END IF;
 PERFORM 1 FROM public.wellness_participants WHERE id=p_participant AND wellness_company_id=p_company AND is_active::text IN ('1','true');
 IF NOT FOUND THEN RAISE EXCEPTION 'Participant scope mismatch'; END IF;
 SELECT * INTO s FROM public.wellness_company_nutrition_slots WHERE company_id=p_company AND submission_id=p_submission;
 IF FOUND THEN
  IF s.participant_id<>p_participant OR s.state='deleted' THEN RAISE EXCEPTION 'Submission ownership/state mismatch'; END IF;
  RETURN to_jsonb(s);
 END IF;
 INSERT INTO public.wellness_company_nutrition_slots(company_id,participant_id,submission_id,row_number)
 VALUES(p_company,p_participant,p_submission,r.next_row) RETURNING * INTO s;
 UPDATE public.wellness_company_nutrition_routes SET next_row=next_row+1 WHERE company_id=p_company;
 RETURN to_jsonb(s);
END $$;
REVOKE ALL ON FUNCTION public.wellness_nutrition_lease_v1(bigint,text,text,boolean), public.wellness_nutrition_slot_v1(bigint,bigint,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.wellness_nutrition_lease_v1(bigint,text,text,boolean), public.wellness_nutrition_slot_v1(bigint,bigint,text,text) TO service_role;
-- Private image storage, no public URL or reader policies.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('wellness-private-nutrition','wellness-private-nutrition',false,2000000,ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT(id) DO NOTHING;
DROP POLICY IF EXISTS wellness_nutrition_private_only_v1 ON storage.objects;
CREATE POLICY wellness_nutrition_private_only_v1 ON storage.objects AS RESTRICTIVE FOR ALL TO anon,authenticated
 USING (bucket_id <> 'wellness-private-nutrition') WITH CHECK (bucket_id <> 'wellness-private-nutrition');
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM storage.buckets WHERE id='wellness-private-nutrition' AND public=false) THEN
  RAISE EXCEPTION 'Nutrition evidence bucket must be private';
 END IF;
END $$;
-- Quota v2 keeps the same counters and shared lock; no reset or duplicate allocation.
CREATE OR REPLACE FUNCTION public.wellness_reserve_gemini_food_v2(p_subject text,p_day integer,p_minute integer,p_participant integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE d text:=to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD');
 m text:=to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI');
 dc integer; mc integer; pc integer;
 day_reset timestamptz:=(date_trunc('day',now() AT TIME ZONE 'UTC')+interval '1 day') AT TIME ZONE 'UTC';
 minute_reset timestamptz:=date_trunc('minute',now())+interval '1 minute';
BEGIN
 IF p_subject IS NULL OR p_subject !~ '^[0-9a-f]{64}$' OR p_day NOT BETWEEN 1 AND 10000 OR p_minute NOT BETWEEN 1 AND 100 OR p_participant NOT BETWEEN 1 AND 1000 OR p_day IS NULL OR p_minute IS NULL OR p_participant IS NULL THEN
  RETURN jsonb_build_object('allowed',false,'reason','invalid');
 END IF;
 PERFORM pg_advisory_xact_lock(847321906345::bigint);
 DELETE FROM public.wellness_gemini_food_quota_v1 WHERE expires_at < now();
 SELECT coalesce(max(calls),0) INTO dc FROM public.wellness_gemini_food_quota_v1 WHERE scope='global_day' AND bucket=d AND subject='*';
 SELECT coalesce(max(calls),0) INTO mc FROM public.wellness_gemini_food_quota_v1 WHERE scope='global_minute' AND bucket=m AND subject='*';
 SELECT coalesce(max(calls),0) INTO pc FROM public.wellness_gemini_food_quota_v1 WHERE scope='participant_day' AND bucket=d AND subject=p_subject;
 IF dc>=p_day THEN RETURN jsonb_build_object('allowed',false,'reason','global_day','retry_at',day_reset); END IF;
 IF pc>=p_participant THEN RETURN jsonb_build_object('allowed',false,'reason','participant','retry_at',day_reset); END IF;
 IF mc>=p_minute THEN RETURN jsonb_build_object('allowed',false,'reason','minute','retry_at',minute_reset); END IF;
 INSERT INTO public.wellness_gemini_food_quota_v1(scope,bucket,subject,calls,expires_at)
 VALUES('global_day',d,'*',1,now()+interval '2 days'),('global_minute',m,'*',1,now()+interval '2 minutes'),('participant_day',d,p_subject,1,now()+interval '2 days')
 ON CONFLICT(scope,bucket,subject) DO UPDATE SET calls=wellness_gemini_food_quota_v1.calls+1;
 RETURN jsonb_build_object('allowed',true);
END $$;
REVOKE ALL ON FUNCTION public.wellness_reserve_gemini_food_v2(text,integer,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.wellness_reserve_gemini_food_v2(text,integer,integer,integer) TO service_role;
COMMIT;
NOTIFY pgrst,'reload schema';
SELECT 'SQL_WELLNESS_COMPANY_NUTRITION_ROUTING_AND_QUOTA_PASS' AS status;
