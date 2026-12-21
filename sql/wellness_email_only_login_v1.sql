-- WELLNESS_EMAIL_ONLY_LOGIN_V1. Additive RPCs, no participant or policy edits at install.
BEGIN;
CREATE OR REPLACE FUNCTION public.wellness_read_registration_policies_v2(p_company bigint)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('company_id',company_id,'mode',mode,'domains',domains,
   'kelompok_id',kelompok_id,'group_unit_id',group_unit_id,'revision',revision) ORDER BY company_id),'[]'::jsonb)
 FROM public.wellness_company_registration_policies WHERE p_company IS NULL OR company_id=p_company
$$;

CREATE OR REPLACE FUNCTION public.wellness_email_login_context_v1(p_company bigint,p_email text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE pol public.wellness_company_registration_policies%ROWTYPE; person public.wellness_participants%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.wellness_companies WHERE id=p_company AND coalesce(is_active,1)=1) THEN
   RETURN jsonb_build_object('mode','unavailable');
 END IF;
 SELECT * INTO pol FROM public.wellness_company_registration_policies WHERE company_id=p_company;
 IF NOT FOUND OR pol.mode='import_only' THEN RETURN jsonb_build_object('mode','import_only'); END IF;
 IF pol.mode IS DISTINCT FROM 'open_domain' THEN RETURN jsonb_build_object('mode','unavailable'); END IF;
 IF p_email IS NULL OR length(p_email)>254 OR p_email<>lower(btrim(p_email))
   OR p_email !~ '^[a-z0-9][a-z0-9._+-]*@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
   OR NOT coalesce(split_part(p_email,'@',2)=ANY(pol.domains),false) THEN
   RETURN jsonb_build_object('mode','open_domain','domain_allowed',false);
 END IF;
 -- Ambiguous addresses, including conflicting portal aliases, must not resolve to an account.
 SELECT p.* INTO person FROM public.wellness_participants p
 WHERE p.wellness_company_id=p_company AND lower(btrim(p.email))=p_email
 AND (SELECT count(*) FROM public.wellness_participants m WHERE m.wellness_company_id=p_company
   AND (lower(btrim(m.email))=p_email OR lower(btrim(m.portal_email))=p_email))=1;
 IF FOUND AND person.is_active=1 AND nullif(btrim(person.code),'') IS NOT NULL THEN
   RETURN jsonb_build_object('mode','open_domain','domain_allowed',true,'participant_id',person.id::text,'code',person.code,'revision',pol.revision);
 END IF;
 RETURN jsonb_build_object('mode','open_domain','domain_allowed',true);
END $$;

CREATE OR REPLACE FUNCTION public.wellness_issue_email_login_otp_v1(p_company bigint,p_email text,p_participant bigint,p_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE ctx jsonb;
BEGIN
 PERFORM 1 FROM public.wellness_companies WHERE id=p_company AND coalesce(is_active,1)=1 FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false); END IF;
 ctx:=public.wellness_email_login_context_v1(p_company,p_email);
 IF ctx->>'mode' IS DISTINCT FROM 'open_domain' OR ctx->>'domain_allowed' IS DISTINCT FROM 'true'
   OR p_participant IS NULL OR ctx->>'participant_id' IS DISTINCT FROM p_participant::text
   OR p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$' THEN RETURN jsonb_build_object('ok',false); END IF;
 IF EXISTS(SELECT 1 FROM public.wellness_domain_otp_challenges WHERE company_id=p_company AND email=p_email AND created_at>now()-interval '60 seconds')
   OR (SELECT count(*) FROM public.wellness_domain_otp_challenges WHERE company_id=p_company AND email=p_email AND created_at>now()-interval '1 hour')>=5
   OR (SELECT count(*) FROM public.wellness_domain_otp_challenges WHERE company_id=p_company AND created_at>now()-interval '1 hour')>=150 THEN
   RETURN jsonb_build_object('ok',false,'rate_limited',true);
 END IF;
 DELETE FROM public.wellness_domain_otp_challenges WHERE company_id=p_company AND purpose='login' AND created_at<now()-interval '24 hours';
 UPDATE public.wellness_domain_otp_challenges SET used_at=now(),name=NULL,phone=NULL,otp_hash=''
 WHERE company_id=p_company AND purpose='login' AND email=p_email AND used_at IS NULL;
 INSERT INTO public.wellness_domain_otp_challenges(company_id,purpose,email,code,participant_id,policy_revision,otp_hash,expires_at)
 VALUES(p_company,'login',p_email,ctx->>'code',p_participant,(ctx->>'revision')::bigint,p_hash,now()+interval '10 minutes');
 RETURN jsonb_build_object('ok',true);
END $$;

CREATE OR REPLACE FUNCTION public.wellness_verify_email_login_otp_v1(p_company bigint,p_email text,p_participant bigint,p_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE ctx jsonb; q public.wellness_domain_otp_challenges%ROWTYPE;
BEGIN
 PERFORM 1 FROM public.wellness_companies WHERE id=p_company AND coalesce(is_active,1)=1 FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false); END IF;
 ctx:=public.wellness_email_login_context_v1(p_company,p_email);
 IF ctx->>'mode' IS DISTINCT FROM 'open_domain' OR ctx->>'domain_allowed' IS DISTINCT FROM 'true'
   OR p_participant IS NULL OR ctx->>'participant_id' IS DISTINCT FROM p_participant::text
   OR p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$' THEN RETURN jsonb_build_object('ok',false); END IF;
 SELECT * INTO q FROM public.wellness_domain_otp_challenges WHERE company_id=p_company AND purpose='login' AND email=p_email
 ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE;
 IF NOT FOUND OR q.used_at IS NOT NULL OR q.expires_at<=now() OR q.attempts>=5
   OR q.participant_id IS DISTINCT FROM p_participant OR q.code IS DISTINCT FROM (ctx->>'code')
   OR q.policy_revision IS DISTINCT FROM (ctx->>'revision')::bigint THEN
   RETURN jsonb_build_object('ok',false);
 END IF;
 IF q.otp_hash IS DISTINCT FROM p_hash THEN
   UPDATE public.wellness_domain_otp_challenges SET attempts=attempts+1 WHERE id=q.id;
   RETURN jsonb_build_object('ok',false);
 END IF;
 UPDATE public.wellness_domain_otp_challenges SET used_at=now(),name=NULL,phone=NULL,otp_hash='' WHERE id=q.id;
 RETURN jsonb_build_object('ok',true,'participant_id',p_participant::text);
END $$;

REVOKE ALL ON FUNCTION public.wellness_read_registration_policies_v2(bigint),public.wellness_email_login_context_v1(bigint,text),public.wellness_issue_email_login_otp_v1(bigint,text,bigint,text),public.wellness_verify_email_login_otp_v1(bigint,text,bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.wellness_read_registration_policies_v2(bigint),public.wellness_email_login_context_v1(bigint,text),public.wellness_issue_email_login_otp_v1(bigint,text,bigint,text),public.wellness_verify_email_login_otp_v1(bigint,text,bigint,text) TO service_role;

DO $guard$
DECLARE sig text;
BEGIN
 FOREACH sig IN ARRAY ARRAY['public.wellness_read_registration_policies_v2(bigint)','public.wellness_email_login_context_v1(bigint,text)','public.wellness_issue_email_login_otp_v1(bigint,text,bigint,text)','public.wellness_verify_email_login_otp_v1(bigint,text,bigint,text)'] LOOP
  IF has_function_privilege('anon',sig,'EXECUTE') OR has_function_privilege('authenticated',sig,'EXECUTE') OR NOT has_function_privilege('service_role',sig,'EXECUTE') THEN
   RAISE EXCEPTION 'SAFE STOP: unexpected access to %',sig;
  END IF;
 END LOOP;
END $guard$;
SET LOCAL ROLE service_role;
DO $smoke$
DECLARE c record; ctx jsonb; policies jsonb;
BEGIN
 policies:=public.wellness_read_registration_policies_v2(NULL);
 IF jsonb_typeof(policies) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'SAFE STOP: policy reader'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.wellness_companies WHERE id=3 AND lower(regexp_replace(btrim(name),'[[:space:]]+',' ','g'))='pt inharmony mahendra djaya') THEN
   RAISE EXCEPTION 'SAFE STOP: check Production Supabase database';
 END IF;
 FOR c IN SELECT id FROM public.wellness_companies WHERE coalesce(is_active,1)=1 LOOP
   ctx:=public.wellness_email_login_context_v1(c.id,NULL);
   IF ctx->>'mode' NOT IN ('import_only','open_domain') THEN RAISE EXCEPTION 'SAFE STOP: company policy %',c.id; END IF;
 END LOOP;
END $smoke$;
RESET ROLE;
COMMIT;
NOTIFY pgrst,'reload schema';
SELECT 'SQL_EMAIL_LOGIN_PASS' AS status,c.id,c.name,coalesce(p.mode,'import_only') AS registration_mode,coalesce(p.domains,ARRAY[]::text[]) AS domains
FROM public.wellness_companies c LEFT JOIN public.wellness_company_registration_policies p ON p.company_id=c.id
WHERE coalesce(c.is_active,1)=1 ORDER BY c.id;
