-- WELLNESS_GEMINI_FOOD_QUOTA_V1. Additive counters only. No images, credentials, names or meal/health records.
BEGIN;
CREATE TABLE IF NOT EXISTS public.wellness_gemini_food_quota_v1(
 scope text NOT NULL CHECK (scope IN ('global_day','global_minute','participant_day')),
 bucket text NOT NULL,
 subject text NOT NULL,
 calls integer NOT NULL DEFAULT 0 CHECK(calls>=0),
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(scope,bucket,subject)
);
ALTER TABLE public.wellness_gemini_food_quota_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.wellness_gemini_food_quota_v1 FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.wellness_gemini_food_quota_v1 TO service_role;
CREATE OR REPLACE FUNCTION public.wellness_reserve_gemini_food_v1(p_subject text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE d text:=to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD');
 m text:=to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI');
 dc integer; mc integer; pc integer;
BEGIN
 IF p_subject IS NULL OR p_subject !~ '^[0-9a-f]{64}$' THEN RETURN jsonb_build_object('allowed',false,'reason','invalid'); END IF;
 -- Shared lock ensures the global/day/minute and per-participant checks are atomic across Vercel instances.
 PERFORM pg_advisory_xact_lock(847321906345::bigint);
 DELETE FROM public.wellness_gemini_food_quota_v1 WHERE expires_at < now();
 SELECT coalesce(max(calls),0) INTO dc FROM public.wellness_gemini_food_quota_v1 WHERE scope='global_day' AND bucket=d AND subject='*';
 SELECT coalesce(max(calls),0) INTO mc FROM public.wellness_gemini_food_quota_v1 WHERE scope='global_minute' AND bucket=m AND subject='*';
 SELECT coalesce(max(calls),0) INTO pc FROM public.wellness_gemini_food_quota_v1 WHERE scope='participant_day' AND bucket=d AND subject=p_subject;
 IF dc>=30 OR mc>=3 OR pc>=5 THEN RETURN jsonb_build_object('allowed',false,'reason','quota'); END IF;
 INSERT INTO public.wellness_gemini_food_quota_v1(scope,bucket,subject,calls,expires_at)
 VALUES('global_day',d,'*',1,now()+interval '2 days'),('global_minute',m,'*',1,now()+interval '2 minutes'),('participant_day',d,p_subject,1,now()+interval '2 days')
 ON CONFLICT(scope,bucket,subject) DO UPDATE SET calls=wellness_gemini_food_quota_v1.calls+1;
 RETURN jsonb_build_object('allowed',true);
END $$;
REVOKE ALL ON FUNCTION public.wellness_reserve_gemini_food_v1(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.wellness_reserve_gemini_food_v1(text) TO service_role;
DO $guard$
BEGIN
 IF has_function_privilege('anon','public.wellness_reserve_gemini_food_v1(text)','EXECUTE') OR
 has_function_privilege('authenticated','public.wellness_reserve_gemini_food_v1(text)','EXECUTE') OR
 NOT has_function_privilege('service_role','public.wellness_reserve_gemini_food_v1(text)','EXECUTE')
 THEN RAISE EXCEPTION 'SAFE STOP: invalid quota RPC permissions'; END IF;
END $guard$;
COMMIT;
NOTIFY pgrst,'reload schema';
SELECT 'SQL_GEMINI_FOOD_QUOTA_PASS' AS status;
