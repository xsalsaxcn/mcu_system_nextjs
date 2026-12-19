-- WELLNESS_GROUP_STRUCTURE_MANAGE_V1_R2 — SQL-only false positive correction
-- Installation only defines an admin-server RPC; no existing rows are changed.
BEGIN;
DO $guard$
DECLARE missing text;
BEGIN
 SELECT string_agg(v.t || '.' || v.c, ', ') INTO missing
 FROM (VALUES
  ('wellness_companies','id'),('wellness_companies','is_active'),
  ('wellness_group_units','id'),('wellness_group_units','company_id'),
  ('wellness_group_units','parent_id'),('wellness_group_units','unit_type'),
  ('wellness_group_units','name'),('wellness_group_units','coach_name'),
  ('wellness_group_units','updated_at'),('wellness_group_units','is_active'),
  ('wellness_participants','wellness_kelompok_id'),('wellness_participants','wellness_group_unit_id'),
  ('wellness_participants','group_id'),('wellness_participants','wellness_company_id'),('wellness_groups','id'),('wellness_groups','name'),
  ('wellness_coach_group_assignments','wellness_group_unit_id'),('wellness_coach_group_assignments','group_name'),
  ('wellness_company_registration_policies','company_id'),('wellness_company_registration_policies','kelompok_id'),
  ('wellness_company_registration_policies','group_unit_id')
 ) v(t,c)
 WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns k WHERE k.table_schema='public' AND k.table_name=v.t AND k.column_name=v.c);
 IF missing IS NOT NULL THEN RAISE EXCEPTION 'SAFE STOP: missing structure columns: %',missing; END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.wellness_manage_group_structure_v1(
 p_company_id bigint, p_unit_id bigint, p_action text, p_unit_type text,
 p_expected_name text, p_new_name text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,public
SET lock_timeout='2s'
AS $function$
DECLARE
 g public.wellness_group_units%ROWTYPE;
 result_row public.wellness_group_units%ROWTYPE;
 new_name text:=regexp_replace(btrim(coalesce(p_new_name,'')),'[[:space:]]+',' ','g');
 old_key text;
 new_key text;
 ref record;
 hit boolean;
 locked_tables oid[]:=ARRAY[]::oid[];
 target_oid oid:='public.wellness_group_units'::regclass;
 target_id_att smallint;
BEGIN
 IF p_company_id IS NULL OR p_company_id<=0 OR p_unit_id IS NULL OR p_unit_id<=0
    OR p_action IS NULL OR p_action NOT IN ('rename','delete')
    OR p_unit_type IS NULL OR p_unit_type NOT IN ('kelompok','group')
    OR p_expected_name IS NULL THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Permintaan edit/hapus tidak valid.';
 END IF;
 IF p_action='rename' AND (char_length(new_name) NOT BETWEEN 1 AND 160 OR new_name ~ '[[:cntrl:]]') THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Nama wajib diisi (1–160 karakter).';
 END IF;

 -- Coordinate with the existing optional Coach creation/assignment RPC.
 IF NOT pg_try_advisory_xact_lock(hashtextextended('wellness-company-groups:'||p_company_id::text,0)) THEN
   RAISE EXCEPTION USING ERRCODE='55P03',MESSAGE='Struktur perusahaan sedang diperbarui.';
 END IF;
 -- Prevent concurrent inserts/updates during the short check-and-write operation.
 -- NOWAIT is deliberate: do not queue behind active imports or registration.
 LOCK TABLE public.wellness_group_units IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 locked_tables:=array_append(locked_tables,target_oid);
 SELECT * INTO g FROM public.wellness_group_units u
 WHERE u.id=p_unit_id AND u.company_id=p_company_id AND u.unit_type=p_unit_type
 FOR UPDATE;
 IF NOT FOUND OR g.name IS DISTINCT FROM p_expected_name THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Kelompok/group sudah berubah atau bukan milik perusahaan ini. Refresh halaman.';
 END IF;
 PERFORM 1 FROM public.wellness_companies c WHERE c.id=p_company_id AND coalesce(c.is_active::text,'1') IN ('1','true') FOR SHARE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Perusahaan tidak ditemukan atau tidak aktif.'; END IF;
 IF (g.unit_type='kelompok' AND g.parent_id IS NOT NULL) OR
    (g.unit_type='group' AND NOT EXISTS(SELECT 1 FROM public.wellness_group_units parent
       WHERE parent.id=g.parent_id AND parent.company_id=p_company_id AND parent.unit_type='kelompok')) THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Struktur induk tidak valid. Perlu audit sebelum diubah.';
 END IF;
 old_key:=lower(regexp_replace(btrim(g.name),'[[:space:]]+',' ','g'));
 new_key:=lower(new_name);
 IF p_action='rename' AND g.name=new_name THEN RETURN jsonb_build_object('groupUnit',to_jsonb(g),'changed',false); END IF;
 IF p_action='rename' AND EXISTS(SELECT 1 FROM public.wellness_group_units u WHERE u.company_id=p_company_id AND u.id<>g.id AND u.unit_type=g.unit_type
     AND u.parent_id IS NOT DISTINCT FROM g.parent_id AND lower(regexp_replace(btrim(u.name),'[[:space:]]+',' ','g'))=new_key) THEN
   RAISE EXCEPTION USING ERRCODE='23505',MESSAGE='Nama sudah digunakan pada struktur yang sama.';
 END IF;
 IF p_action='delete' AND EXISTS(SELECT 1 FROM public.wellness_group_units u WHERE u.parent_id=g.id) THEN
   RAISE EXCEPTION USING ERRCODE='23503',MESSAGE='Masih memiliki Group/struktur turunan. Hapus atau tata ulang Group terlebih dahulu.';
 END IF;
 IF nullif(btrim(g.coach_name),'') IS NOT NULL OR nullif(btrim(to_jsonb(g)->>'coach_contact'),'') IS NOT NULL THEN
   RAISE EXCEPTION USING ERRCODE='23503',MESSAGE='Masih memiliki informasi Coach. Perlu peninjauan administrator.';
 END IF;

 -- Fail closed on unknown user-defined delete/update triggers. FK triggers are internal.
 IF EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgrelid=target_oid AND NOT t.tgisinternal AND t.tgenabled<>'D'
      AND (t.tgtype::integer & (CASE WHEN p_action='delete' THEN 8 ELSE 16 END))<>0) THEN
   RAISE EXCEPTION USING ERRCODE='23503',MESSAGE='Ada trigger struktur yang belum diaudit. Perubahan dibatalkan.';
 END IF;

 -- Inspect ALL incoming foreign keys, including actual live schema additions.
 -- Physical deletion must never rely on CASCADE or SET NULL.
 IF p_action='delete' THEN
   SELECT a.attnum INTO target_id_att FROM pg_attribute a WHERE a.attrelid=target_oid AND a.attname='id' AND NOT a.attisdropped;
   -- A previously validated import could otherwise insert a stale ID after deletion.
   IF EXISTS(
      SELECT 1 FROM (VALUES ('wellness_group_units','parent_id'),('wellness_participants','wellness_kelompok_id'),
      ('wellness_participants','wellness_group_unit_id'),('wellness_company_registration_policies','kelompok_id'),
      ('wellness_company_registration_policies','group_unit_id')) v(t,c)
      WHERE NOT EXISTS(SELECT 1 FROM pg_constraint k JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=k.conkey[1]
        WHERE k.contype='f' AND k.confrelid=target_oid AND k.conrelid=to_regclass('public.'||v.t)
          AND cardinality(k.conkey)=1 AND k.confkey=ARRAY[target_id_att] AND a.attname=v.c AND k.convalidated)
   ) THEN
     RAISE EXCEPTION USING ERRCODE='23503',MESSAGE='Foreign key canonical belum lengkap. Penghapusan dibatalkan; perlu audit schema.';
   END IF;
   FOR ref IN
     SELECT c.conrelid AS rel_oid,n.nspname AS schema_name,t.relname AS table_name,a.attname AS col_name,
            c.confkey,c.conkey,c.conname
     FROM pg_constraint c
     JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
     LEFT JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
     WHERE c.contype='f' AND c.confrelid=target_oid
     ORDER BY c.conrelid,c.conname
   LOOP
     IF cardinality(ref.conkey)<>1 OR cardinality(ref.confkey)<>1 OR ref.confkey[1]<>target_id_att OR ref.col_name IS NULL THEN
       RAISE EXCEPTION USING ERRCODE='23503',MESSAGE='Ada relasi struktur khusus yang belum diaudit. Penghapusan dibatalkan.';
     END IF;
     IF NOT (ref.rel_oid=ANY(locked_tables)) THEN
       EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE NOWAIT',ref.schema_name,ref.table_name);
       locked_tables:=array_append(locked_tables,ref.rel_oid);
     END IF;
     EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I WHERE %I=$1)',ref.schema_name,ref.table_name,ref.col_name) INTO hit USING g.id;
     IF hit THEN
       RAISE EXCEPTION USING ERRCODE='23503',MESSAGE=CASE
       WHEN ref.table_name='wellness_participants' THEN 'Masih digunakan oleh peserta. Hapus dibatalkan.'
       WHEN ref.table_name='wellness_company_registration_policies' THEN 'Masih menjadi tujuan pendaftaran. Ubah dan simpan metode pendaftaran terlebih dahulu.'
       WHEN ref.table_name='wellness_coach_group_assignments' THEN 'Masih terhubung ke penugasan Coach. Hapus dibatalkan.'
       ELSE 'Masih digunakan oleh data lain. Hapus dibatalkan tanpa mengubah data.' END;
     END IF;
   END LOOP;
 END IF;

 -- Some legacy Wellness paths use IDs or aliases without a declared FK.
 -- For rename, allow canonical participant and policy IDs (stable), but not
 -- Coach dependencies, ambiguous legacy IDs or stored name-based references.
 -- For delete, check both the canonical columns and legacy columns.
 FOR ref IN
   SELECT t.oid AS rel_oid,n.nspname AS schema_name,t.relname AS table_name,a.attname AS col_name,
      a.attname IN ('group_name','group_unit_name','kelompok_name','wellness_group_name','wellness_kelompok_name') AS is_name
   FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
   JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped
   WHERE n.nspname='public' AND t.relkind IN ('r','p')
     AND left(t.relname,9)='wellness_' AND t.oid<>target_oid
     AND a.attname IN ('wellness_group_unit_id','wellness_kelompok_id','group_unit_id','kelompok_id',
        'group_id','wellness_group_id','parent_group_id','group_name','group_unit_name','kelompok_name','wellness_group_name','wellness_kelompok_name')
     AND (p_action='delete' OR t.relname='wellness_coach_group_assignments'
       OR a.attname IN ('group_id','wellness_group_id','parent_group_id','group_name','group_unit_name','kelompok_name','wellness_group_name','wellness_kelompok_name'))
   ORDER BY t.oid,a.attnum
 LOOP
   IF NOT (ref.rel_oid=ANY(locked_tables)) THEN
     EXECUTE format('LOCK TABLE %I.%I IN SHARE ROW EXCLUSIVE MODE NOWAIT',ref.schema_name,ref.table_name);
     locked_tables:=array_append(locked_tables,ref.rel_oid);
   END IF;
   -- R2: group_id belongs to the separate wellness_groups namespace.
   -- A proven other-company legacy master reference is not a reference to
   -- this canonical wellness_group_units row. Canonical FKs were checked above
   -- across ALL companies; ambiguous/missing company mappings still block.
   IF ref.table_name='wellness_participants' AND ref.col_name='group_id' AND p_action='delete'
      AND EXISTS(SELECT 1 FROM pg_constraint k
        JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=k.conkey[1]
        JOIN pg_attribute b ON b.attrelid=k.confrelid AND b.attnum=k.confkey[1]
        WHERE k.contype='f' AND k.convalidated AND k.conrelid='public.wellness_participants'::regclass
          AND k.confrelid='public.wellness_groups'::regclass
          AND cardinality(k.conkey)=1 AND cardinality(k.confkey)=1 AND a.attname='group_id' AND b.attname='id') THEN
     LOCK TABLE public.wellness_groups IN SHARE ROW EXCLUSIVE MODE NOWAIT;
     EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.wellness_participants p
       WHERE btrim(p.%I::text)=$1
       AND NOT (p.wellness_company_id IS NOT NULL AND p.wellness_company_id<>$2
         AND p.wellness_kelompok_id IS DISTINCT FROM $3 AND p.wellness_group_unit_id IS DISTINCT FROM $3
         AND EXISTS(SELECT 1 FROM public.wellness_group_units canonical WHERE canonical.id=p.wellness_group_unit_id AND canonical.company_id=p.wellness_company_id)
         AND EXISTS(SELECT 1 FROM public.wellness_groups legacy WHERE legacy.id::text=btrim(p.%I::text))))',ref.col_name,ref.col_name)
       INTO hit USING g.id::text,p_company_id,g.id;
   ELSIF ref.is_name THEN
     EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I WHERE lower(regexp_replace(btrim(%I::text),''[[:space:]]+'','' '',''g''))=$1 OR ($2 IS NOT NULL AND lower(regexp_replace(btrim(%I::text),''[[:space:]]+'','' '',''g''))=$2))',
       ref.schema_name,ref.table_name,ref.col_name,ref.col_name)
       INTO hit USING old_key,CASE WHEN p_action='rename' AND new_key<>old_key THEN new_key ELSE NULL END;
   ELSE
     EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I WHERE btrim(%I::text)=$1)',ref.schema_name,ref.table_name,ref.col_name) INTO hit USING g.id::text;
   END IF;
   IF hit THEN
     RAISE EXCEPTION USING ERRCODE='23503',MESSAGE=CASE
       WHEN ref.table_name='wellness_company_registration_policies' THEN 'Masih menjadi tujuan pendaftaran. Ubah dan simpan metode pendaftaran terlebih dahulu.'
       WHEN ref.table_name='wellness_coach_group_assignments' THEN 'Masih terkait penugasan Coach, termasuk riwayat. Perlu audit sebelum diubah.'
       WHEN ref.table_name='wellness_participants' THEN 'Masih terkait peserta/pemetaan legacy (' || ref.col_name || '). Perubahan dibatalkan.'
       ELSE 'Masih ada referensi struktur/legacy. Perubahan dibatalkan untuk melindungi data.' END;
   END IF;
 END LOOP;
 -- Legacy group names may be joined from wellness_groups rather than stored on participant rows.
 LOCK TABLE public.wellness_groups IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF EXISTS(SELECT 1 FROM public.wellness_groups v WHERE lower(regexp_replace(btrim(v.name),'[[:space:]]+',' ','g'))=old_key
    OR (p_action='rename' AND lower(regexp_replace(btrim(v.name),'[[:space:]]+',' ','g'))=new_key)) THEN
   RAISE EXCEPTION USING ERRCODE='23503',MESSAGE='Nama terkait master Group legacy. Perlu audit sebelum diubah.';
 END IF;

 IF p_action='rename' THEN
   UPDATE public.wellness_group_units SET name=new_name,updated_at=now()
   WHERE id=g.id AND company_id=p_company_id AND unit_type=p_unit_type RETURNING * INTO result_row;
   IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Struktur berubah. Refresh halaman.'; END IF;
   RETURN jsonb_build_object('groupUnit',to_jsonb(result_row),'changed',true);
 END IF;
 DELETE FROM public.wellness_group_units WHERE id=g.id AND company_id=p_company_id AND unit_type=p_unit_type RETURNING * INTO result_row;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Struktur tidak ditemukan. Refresh halaman.'; END IF;
 RETURN jsonb_build_object('deletedId',result_row.id,'changed',true);
END;
$function$;

REVOKE ALL ON FUNCTION public.wellness_manage_group_structure_v1(bigint,bigint,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.wellness_manage_group_structure_v1(bigint,bigint,text,text,text,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;

SELECT jsonb_build_object(
 'revision','V1_R2_LEGACY_ID_SCOPE',
 'structure_ready',to_regprocedure('public.wellness_manage_group_structure_v1(bigint,bigint,text,text,text,text)') IS NOT NULL,
 'anon_execute',has_function_privilege('anon','public.wellness_manage_group_structure_v1(bigint,bigint,text,text,text,text)','EXECUTE'),
 'authenticated_execute',has_function_privilege('authenticated','public.wellness_manage_group_structure_v1(bigint,bigint,text,text,text,text)','EXECUTE'),
 'service_role_execute',has_function_privilege('service_role','public.wellness_manage_group_structure_v1(bigint,bigint,text,text,text,text)','EXECUTE'),
 'group_units_count',(SELECT count(*) FROM public.wellness_group_units),
 'participant_count',(SELECT count(*) FROM public.wellness_participants),
 'policy_count',(SELECT count(*) FROM public.wellness_company_registration_policies),
 'coach_assignment_count',(SELECT count(*) FROM public.wellness_coach_group_assignments),
 'canonical_fk_count',(
   SELECT count(*) FROM (VALUES ('wellness_group_units','parent_id'),('wellness_participants','wellness_kelompok_id'),
   ('wellness_participants','wellness_group_unit_id'),('wellness_company_registration_policies','kelompok_id'),
   ('wellness_company_registration_policies','group_unit_id')) v(t,c)
   WHERE EXISTS(SELECT 1 FROM pg_constraint k JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=k.conkey[1]
     JOIN pg_attribute b ON b.attrelid=k.confrelid AND b.attnum=k.confkey[1]
     WHERE k.contype='f' AND k.confrelid='public.wellness_group_units'::regclass AND k.conrelid=to_regclass('public.'||v.t)
     AND cardinality(k.conkey)=1 AND cardinality(k.confkey)=1 AND a.attname=v.c AND b.attname='id' AND k.convalidated)),
 'legacy_group_fk_verified',EXISTS(SELECT 1 FROM pg_constraint k
  JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=k.conkey[1]
  JOIN pg_attribute b ON b.attrelid=k.confrelid AND b.attnum=k.confkey[1]
  WHERE k.contype='f' AND k.convalidated AND k.conrelid='public.wellness_participants'::regclass
  AND k.confrelid='public.wellness_groups'::regclass AND cardinality(k.conkey)=1 AND cardinality(k.confkey)=1
  AND a.attname='group_id' AND b.attname='id'),
 'incoming_fk_count',(SELECT count(*) FROM pg_constraint WHERE contype='f' AND confrelid='public.wellness_group_units'::regclass),
 'user_change_trigger_count',(SELECT count(*) FROM pg_trigger WHERE tgrelid='public.wellness_group_units'::regclass AND NOT tgisinternal AND tgenabled<>'D' AND (tgtype::integer & 24)<>0)
) AS wellness_group_structure_status;

-- Read-only diagnostics for the shown company, no participant names or medical values.
SELECT g.id AS unit_id,g.name,g.unit_type,
 (SELECT count(*) FROM public.wellness_participants p WHERE p.wellness_kelompok_id=g.id OR p.wellness_group_unit_id=g.id) AS canonical_participants,
 (SELECT count(*) FROM public.wellness_participants p WHERE p.group_id=g.id AND (p.wellness_company_id=g.company_id OR p.wellness_company_id IS NULL)) AS legacy_same_or_unknown_company,
 (SELECT count(*) FROM public.wellness_participants p WHERE p.group_id=g.id AND p.wellness_company_id IS NOT NULL AND p.wellness_company_id<>g.company_id AND p.wellness_kelompok_id IS DISTINCT FROM g.id AND p.wellness_group_unit_id IS DISTINCT FROM g.id AND EXISTS(SELECT 1 FROM public.wellness_group_units canonical WHERE canonical.id=p.wellness_group_unit_id AND canonical.company_id=p.wellness_company_id) AND EXISTS(SELECT 1 FROM public.wellness_groups l WHERE l.id=p.group_id)) AS other_company_legacy_master_collisions,
 (SELECT count(*) FROM public.wellness_group_units child WHERE child.parent_id=g.id) AS children,
 (SELECT count(*) FROM public.wellness_coach_group_assignments a WHERE a.wellness_group_unit_id=g.id) AS coach_assignments,
 (SELECT count(*) FROM public.wellness_company_registration_policies q WHERE q.kelompok_id=g.id OR q.group_unit_id=g.id) AS registration_targets
FROM public.wellness_group_units g WHERE g.company_id=3 ORDER BY g.id;
