-- WELLNESS_PARTICIPANT_SELF_TARGET_V1: only adds support for participant-owned target revisions.
-- No existing participant, coach, company, health, point, or activity rows are rewritten.
BEGIN;
DO $guard$
DECLARE spec record; t text;
BEGIN
 FOR spec IN SELECT * FROM (VALUES
 ('wellness_coach_notes','id'),('wellness_coach_notes','coach_user_id'),('wellness_coach_notes','participant_id'),
 ('wellness_coach_notes','wellness_group_unit_id'),('wellness_coach_notes','group_name'),('wellness_coach_notes','session_date'),
 ('wellness_coach_notes','topic'),('wellness_coach_notes','main_issue'),('wellness_coach_notes','coach_note'),('wellness_coach_notes','action_plan'),
 ('wellness_coach_notes','follow_up_status'),('wellness_coach_notes','created_at'),('wellness_coach_notes','updated_at'),
 ('wellness_participants','id'),('wellness_participants','wellness_company_id'),('wellness_participants','wellness_kelompok_id'),
 ('wellness_participants','wellness_group_unit_id'),('wellness_participants','is_active'),('wellness_participants','email'),
 ('wellness_participants','updated_at'),('wellness_participants','portal_email'),('wellness_participant_sessions','session_token_hash'),
 ('wellness_participant_sessions','expires_at'),('wellness_participant_sessions','revoked_at'),('wellness_participant_sessions','participant_id'),
 ('wellness_participant_controls','session_enabled'),('wellness_participant_controls','participant_id'),('wellness_company_registration_policies','mode'),('wellness_company_registration_policies','domains'),('wellness_company_registration_policies','company_id'),('wellness_company_registration_policies','revision'),('wellness_companies','id'),('wellness_companies','is_active'),('wellness_companies','name'),('wellness_group_units','company_id'),('wellness_group_units','id'),('wellness_group_units','name')
 ) AS x(tbl,col) LOOP
   SELECT data_type INTO t FROM information_schema.columns WHERE table_schema='public' AND table_name=spec.tbl AND column_name=spec.col;
   IF t IS NULL THEN RAISE EXCEPTION 'SAFE STOP: missing %.%',spec.tbl,spec.col; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.wellness_coach_notes WHERE topic='Target Wellness - Mandiri'
   AND NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='wellness_coach_notes' AND column_name='self_target_owner_id'))
 THEN RAISE EXCEPTION 'SAFE STOP: self target topic already used'; END IF;
END $guard$;
ALTER TABLE public.wellness_coach_notes ADD COLUMN IF NOT EXISTS self_target_owner_id bigint;
ALTER TABLE public.wellness_coach_notes ADD COLUMN IF NOT EXISTS self_target_baseline jsonb;
ALTER TABLE public.wellness_coach_notes ADD COLUMN IF NOT EXISTS self_target_comment text;
DO $constraint$
BEGIN
 IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='wellness_coach_notes' AND column_name='coach_user_id' AND is_nullable='NO') THEN
   -- Maintain original NOT NULL rule for all non-self records. Only genuine self-target rows can have no coach.
   ALTER TABLE public.wellness_coach_notes ALTER COLUMN coach_user_id DROP NOT NULL;
   ALTER TABLE public.wellness_coach_notes ADD CONSTRAINT wellness_target_actor_guard_v1 CHECK (coach_user_id IS NOT NULL OR (self_target_owner_id IS NOT NULL AND self_target_owner_id=participant_id AND topic IS NOT NULL AND topic='Target Wellness - Mandiri'));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.wellness_coach_notes'::regclass AND conname='wellness_self_target_owner_guard_v1') THEN
   ALTER TABLE public.wellness_coach_notes ADD CONSTRAINT wellness_self_target_owner_guard_v1 CHECK (
     (self_target_owner_id IS NULL AND self_target_baseline IS NULL AND self_target_comment IS NULL)
     OR (self_target_owner_id IS NOT NULL AND participant_id IS NOT NULL AND self_target_owner_id=participant_id
       AND coach_user_id IS NULL AND topic IS NOT NULL AND topic='Target Wellness - Mandiri' AND self_target_baseline IS NOT NULL AND jsonb_typeof(self_target_baseline)='object')
   );
 END IF;
END $constraint$;

CREATE OR REPLACE FUNCTION public.wellness_self_target_context_v1(p_session_hash text,p_include_data boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE p public.wellness_participants%ROWTYPE; pol public.wellness_company_registration_policies%ROWTYPE; notes jsonb; note_head bigint; cnt bigint;
BEGIN
 IF p_session_hash IS NULL OR p_session_hash !~ '^[0-9a-f]{64}$' THEN RETURN jsonb_build_object('authenticated',false,'enabled',false); END IF;
 SELECT participant.* INTO p FROM public.wellness_participants participant
 JOIN public.wellness_participant_sessions s ON s.participant_id=participant.id
 JOIN public.wellness_companies c ON c.id=participant.wellness_company_id
 WHERE s.session_token_hash=p_session_hash AND s.revoked_at IS NULL AND s.expires_at>now()
   AND participant.is_active=1 AND coalesce(c.is_active,1)=1
   AND NOT EXISTS(SELECT 1 FROM public.wellness_participant_controls pc WHERE pc.participant_id=participant.id AND lower(coalesce(pc.session_enabled::text,'true')) IN ('false','0','f','no','off'));
 IF NOT FOUND THEN RETURN jsonb_build_object('authenticated',false,'enabled',false); END IF;
 SELECT * INTO pol FROM public.wellness_company_registration_policies WHERE company_id=p.wellness_company_id;
 IF NOT FOUND OR pol.mode IS DISTINCT FROM 'open_domain' THEN RETURN jsonb_build_object('authenticated',true,'enabled',false); END IF;
 -- Existing account must still use a unique, allowed corporate mailbox.
 IF p.email IS NULL OR NOT coalesce(split_part(lower(btrim(p.email)),'@',2)=ANY(pol.domains),false)
   OR (SELECT count(*) FROM public.wellness_participants a WHERE a.wellness_company_id=p.wellness_company_id
     AND (lower(btrim(a.email))=lower(btrim(p.email)) OR lower(btrim(a.portal_email))=lower(btrim(p.email))))<>1
 THEN RETURN jsonb_build_object('authenticated',true,'enabled',false); END IF;
 IF NOT p_include_data THEN RETURN jsonb_build_object('authenticated',true,'enabled',true); END IF;
 SELECT count(*),coalesce(max(id),0) INTO cnt,note_head FROM public.wellness_coach_notes WHERE participant_id=p.id;
 IF cnt>1000 THEN RETURN jsonb_build_object('authenticated',true,'enabled',true,'history_unavailable',true); END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(n) ORDER BY n.id),'[]'::jsonb) INTO notes FROM public.wellness_coach_notes n WHERE n.participant_id=p.id;
 RETURN jsonb_build_object('authenticated',true,'enabled',true,'participant',to_jsonb(p),'notes',notes,
 'head',note_head::text,'master_fingerprint',md5(to_jsonb(p)::text),'policy_revision',pol.revision::text);
END $$;

CREATE OR REPLACE FUNCTION public.wellness_save_self_target_v1(
 p_session_hash text,p_expected_head text,p_expected_master text,p_expected_policy text,p_targets jsonb,p_baseline jsonb,p_comment text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE ctx jsonb; p public.wellness_participants%ROWTYPE; pid bigint; cid bigint; unit_id bigint; unit_name text;
 key text; expected_keys text[]:=ARRAY['nutrition','workout','steps','duration_minutes','weight_kg'];
 action_plan_text text; day date:=(now() AT TIME ZONE 'Asia/Jakarta')::date;
 record_id bigint; col_name text; v numeric; v_dummy_baseline jsonb; sync_fields text[]:='{}'; count_today bigint;
BEGIN
 ctx:=public.wellness_self_target_context_v1(p_session_hash,true);
 IF ctx->>'enabled' IS DISTINCT FROM 'true' OR ctx->'participant' IS NULL THEN RETURN jsonb_build_object('ok',false,'reason','access'); END IF;
 pid:=(ctx->'participant'->>'id')::bigint; cid:=(ctx->'participant'->>'wellness_company_id')::bigint;
 -- Same company lock used by registration policy mutations; derive participant only from session.
 PERFORM 1 FROM public.wellness_companies WHERE id=cid FOR UPDATE;
 SELECT * INTO p FROM public.wellness_participants WHERE id=pid AND wellness_company_id=cid FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','access'); END IF;
 ctx:=public.wellness_self_target_context_v1(p_session_hash,true);
 IF ctx->>'enabled' IS DISTINCT FROM 'true' OR ctx->'participant'->>'id' IS DISTINCT FROM pid::text
   OR ctx->>'head' IS DISTINCT FROM p_expected_head OR ctx->>'master_fingerprint' IS DISTINCT FROM p_expected_master
   OR ctx->>'policy_revision' IS DISTINCT FROM p_expected_policy THEN RETURN jsonb_build_object('ok',false,'reason','stale'); END IF;
 IF p_targets IS NULL OR jsonb_typeof(p_targets)<>'object' OR p_baseline IS NULL OR jsonb_typeof(p_baseline)<>'object' THEN RETURN jsonb_build_object('ok',false,'reason','invalid'); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_targets) AS x(k) WHERE k<>ALL(expected_keys)) OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_baseline) AS x(k) WHERE k<>ALL(expected_keys)) THEN RETURN jsonb_build_object('ok',false,'reason','invalid'); END IF;
 FOREACH key IN ARRAY expected_keys LOOP
   IF jsonb_typeof(p_baseline->key) IS DISTINCT FROM 'number' OR (p_baseline->>key)::numeric<0 THEN RETURN jsonb_build_object('ok',false,'reason','invalid'); END IF;
   IF p_targets ? key THEN
     IF jsonb_typeof(p_targets->key) IS DISTINCT FROM 'number' OR (p_targets->>key)::numeric<=0 OR (p_targets->>key)::numeric>50000 THEN RETURN jsonb_build_object('ok',false,'reason','invalid'); END IF;
   END IF;
 END LOOP;
 IF p_targets='{}'::jsonb OR length(coalesce(p_comment,''))>500 THEN RETURN jsonb_build_object('ok',false,'reason','invalid'); END IF;
 IF (p_targets?'steps' AND (p_targets->>'steps')::numeric>12000)
 OR (p_targets?'workout' AND (p_targets->>'workout')::numeric>1000)
 OR (p_targets?'duration_minutes' AND (p_targets->>'duration_minutes')::numeric>60)
 OR (p_targets?'weight_kg' AND (p_targets->>'weight_kg')::numeric>350)
 OR (p_targets?'nutrition' AND (p_targets->>'nutrition')::numeric>6000) THEN RETURN jsonb_build_object('ok',false,'reason','invalid'); END IF;
 SELECT count(*) INTO count_today FROM public.wellness_coach_notes WHERE self_target_owner_id=pid AND session_date::date=day;
 IF count_today>=20 THEN RETURN jsonb_build_object('ok',false,'reason','limit'); END IF;
 -- Previous baseline is retained from first revision, not overwritten by later saves.
 SELECT self_target_baseline INTO v_dummy_baseline FROM public.wellness_coach_notes WHERE self_target_owner_id=pid ORDER BY id LIMIT 1;
 IF FOUND THEN p_baseline:=v_dummy_baseline; END IF;
 unit_id:=coalesce(p.wellness_group_unit_id,p.wellness_kelompok_id);
 SELECT name INTO unit_name FROM public.wellness_group_units WHERE id=unit_id AND company_id=cid;
 IF NOT FOUND THEN unit_id:=NULL; END IF;
 action_plan_text:='Berlaku Mulai: '||day::text||E'\nTarget Version: EFFECTIVE_DATED_V126M44';
 IF p_targets?'nutrition' THEN action_plan_text:=action_plan_text||E'\nTarget Nutrisi: '||(p_targets->>'nutrition')||' kkal/hari'; END IF;
 IF p_targets?'workout' THEN action_plan_text:=action_plan_text||E'\nTarget Workout: '||(p_targets->>'workout')||' kkal/hari'; END IF;
 IF p_targets?'steps' THEN action_plan_text:=action_plan_text||E'\nTarget Langkah: '||(p_targets->>'steps')||' langkah/hari'; END IF;
 IF p_targets?'duration_minutes' THEN action_plan_text:=action_plan_text||E'\nTarget Latihan: '||(p_targets->>'duration_minutes')||' menit/hari aktif'; END IF;
 IF p_targets?'weight_kg' THEN action_plan_text:=action_plan_text||E'\nTarget BB: '||(p_targets->>'weight_kg')||' kg'; END IF;
 INSERT INTO public.wellness_coach_notes(coach_user_id,participant_id,wellness_group_unit_id,group_name,session_date,topic,
 main_issue,coach_note,action_plan,follow_up_status,updated_at,self_target_owner_id,self_target_baseline,self_target_comment)
 VALUES(NULL,pid,unit_id,coalesce(unit_name,''),day,'Target Wellness - Mandiri','Penetapan target mandiri peserta.',
 'Target diatur sendiri oleh peserta.',action_plan_text,'In Progress',now(),pid,p_baseline,nullif(btrim(p_comment),''))
 RETURNING id INTO record_id;
 -- Sync the same optional participant master columns used by coach. One transaction:
 -- if any selected column cannot be written, the revision also rolls back.
 FOR key,col_name IN SELECT * FROM (VALUES ('nutrition','daily_calorie_limit'),('workout','workout_calorie_target'),
 ('steps','daily_step_target'),('weight_kg','target_weight_kg')) AS fields(k,c) LOOP
   IF NOT (p_targets?key) THEN CONTINUE; END IF;
   IF key='steps' AND NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='wellness_participants' AND column_name=col_name) THEN col_name:='step_target'; END IF;
   IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='wellness_participants' AND column_name=col_name) THEN
      v:=(p_targets->>key)::numeric;
      EXECUTE format('UPDATE public.wellness_participants SET %I=$1,updated_at=now() WHERE id=$2 AND wellness_company_id=$3',col_name) USING v,pid,cid;
      sync_fields:=array_append(sync_fields,col_name);
   END IF;
 END LOOP;
 RETURN jsonb_build_object('ok',true,'note_id',record_id::text,'effective_from',day,'sync_fields',sync_fields);
END $$;
REVOKE ALL ON FUNCTION public.wellness_self_target_context_v1(text,boolean),public.wellness_save_self_target_v1(text,text,text,text,jsonb,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.wellness_self_target_context_v1(text,boolean),public.wellness_save_self_target_v1(text,text,text,text,jsonb,jsonb,text) TO service_role;
DO $permissions$
BEGIN
 IF has_function_privilege('anon','public.wellness_save_self_target_v1(text,text,text,text,jsonb,jsonb,text)','EXECUTE')
 OR has_function_privilege('authenticated','public.wellness_save_self_target_v1(text,text,text,text,jsonb,jsonb,text)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.wellness_save_self_target_v1(text,text,text,text,jsonb,jsonb,text)','EXECUTE')
 OR has_function_privilege('anon','public.wellness_self_target_context_v1(text,boolean)','EXECUTE')
 OR has_function_privilege('authenticated','public.wellness_self_target_context_v1(text,boolean)','EXECUTE')
 THEN RAISE EXCEPTION 'SAFE STOP: invalid RPC permissions'; END IF;
END $permissions$;
SET LOCAL ROLE service_role;
DO $test$
BEGIN
 IF public.wellness_self_target_context_v1(NULL,false)->>'authenticated' IS DISTINCT FROM 'false'
 OR public.wellness_save_self_target_v1(NULL,NULL,NULL,NULL,NULL,NULL,NULL)->>'ok' IS DISTINCT FROM 'false'
 THEN RAISE EXCEPTION 'SAFE STOP: session guard failed'; END IF;
END $test$;
RESET ROLE;
COMMIT;
NOTIFY pgrst,'reload schema';
SELECT 'SQL_SELF_TARGET_PASS' AS status, c.id,c.name,coalesce(p.mode,'import_only') AS registration_mode
FROM public.wellness_companies c LEFT JOIN public.wellness_company_registration_policies p ON c.id=p.company_id
WHERE coalesce(c.is_active,1)=1 ORDER BY c.id;
