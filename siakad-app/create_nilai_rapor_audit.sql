-- Riwayat perubahan nilai dan transaksi atomik untuk fitur Admin.
CREATE TABLE IF NOT EXISTS public.student_grade_change_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id UUID NOT NULL,
  actor_id_user TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  student_id VARCHAR(20) NOT NULL REFERENCES public.students(student_id),
  grade_id BIGINT NOT NULL REFERENCES public.student_semester_grades(id),
  tahun_ajaran VARCHAR(20) NOT NULL,
  semester_kode INT NOT NULL,
  source VARCHAR(10) NOT NULL CHECK (source IN ('edit', 'impor')),
  subject_key TEXT NOT NULL,
  old_value NUMERIC(5,2),
  new_value NUMERIC(5,2),
  note TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_grade_change_logs_student_time
  ON public.student_grade_change_logs(student_id, changed_at DESC);
ALTER TABLE public.student_grade_change_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin read grade change logs" ON public.student_grade_change_logs;
CREATE POLICY "Admin read grade change logs" ON public.student_grade_change_logs
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.master_user u
      WHERE u.user_id = auth.uid() AND u.role = 'Admin' AND u.status_aktif = 'Aktif')
  );

CREATE OR REPLACE FUNCTION public.apply_student_grade_changes(
  p_access_token TEXT,
  p_actor_user_id UUID,
  p_actor_id_user TEXT,
  p_actor_name TEXT,
  p_student_id TEXT,
  p_tahun_ajaran TEXT,
  p_semester_kode INT,
  p_changes JSONB,
  p_source TEXT,
  p_note TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  jwt_claims JSONB;
  grade_row public.student_semester_grades%ROWTYPE;
  entry JSONB;
  subject TEXT;
  new_score NUMERIC(5,2);
  old_score NUMERIC(5,2);
  changed_count INT := 0;
  allowed_subjects TEXT[] := ARRAY['qh','aa','fik','ski','pp','bindo','ba','mtk','ipas','ipa','ips','pjok','seni_sbdp','bing','aswaj','b_jawa','btq'];
  score_total NUMERIC(7,2);
  score_count INT;
BEGIN
  BEGIN
    jwt_claims := (convert_from(decode(translate(split_part(p_access_token, '.', 2), '-_', '+/') || repeat('=', (4 - length(split_part(p_access_token, '.', 2)) % 4) % 4), 'base64'), 'UTF8'))::JSONB;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Token autentikasi tidak valid';
  END;
  IF (jwt_claims->>'sub')::UUID IS DISTINCT FROM p_actor_user_id
     OR NOT EXISTS (SELECT 1 FROM master_user WHERE user_id = p_actor_user_id AND role = 'Admin' AND status_aktif = 'Aktif') THEN
    RAISE EXCEPTION 'Hanya Admin aktif yang boleh mengubah nilai';
  END IF;
  IF p_source NOT IN ('edit','impor') OR jsonb_typeof(p_changes) <> 'array' THEN
    RAISE EXCEPTION 'Payload perubahan tidak valid';
  END IF;
  SELECT * INTO grade_row FROM student_semester_grades
   WHERE student_id = p_student_id AND tahun_ajaran = p_tahun_ajaran AND semester_kode = p_semester_kode
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rekaman semester tidak ditemukan'; END IF;

  FOR entry IN SELECT value FROM jsonb_array_elements(p_changes) LOOP
    subject := entry->>'subject';
    IF NOT subject = ANY(allowed_subjects) THEN RAISE EXCEPTION 'Mapel tidak valid: %', subject; END IF;
    new_score := NULLIF(entry->>'value','')::NUMERIC;
    IF new_score IS NOT NULL AND (new_score < 0 OR new_score > 100) THEN RAISE EXCEPTION 'Nilai harus 0 sampai 100'; END IF;
    old_score := (to_jsonb(grade_row)->>subject)::NUMERIC;
    IF old_score IS DISTINCT FROM new_score THEN
      EXECUTE format('UPDATE student_semester_grades SET %I = $1 WHERE id = $2', subject) USING new_score, grade_row.id;
      INSERT INTO student_grade_change_logs(actor_user_id, actor_id_user, actor_name, student_id, grade_id,
        tahun_ajaran, semester_kode, source, subject_key, old_value, new_value, note)
      VALUES (p_actor_user_id, p_actor_id_user, p_actor_name, p_student_id, grade_row.id,
        p_tahun_ajaran, p_semester_kode, p_source, subject, old_score, new_score, NULLIF(trim(p_note),''));
      changed_count := changed_count + 1;
    END IF;
  END LOOP;

  SELECT COALESCE(SUM(v),0), COUNT(v) INTO score_total, score_count
  FROM (SELECT (to_jsonb(g)->>s)::NUMERIC v FROM student_semester_grades g
        CROSS JOIN unnest(allowed_subjects) s WHERE g.id = grade_row.id) scores;
  UPDATE student_semester_grades SET total_nilai = score_total, jml_mapel = score_count,
    rata_rata_semester = CASE WHEN score_count > 0 THEN ROUND(score_total / score_count, 2) ELSE NULL END
  WHERE id = grade_row.id;
  RETURN jsonb_build_object('changed', changed_count, 'grade_id', grade_row.id);
END;
$$;

REVOKE ALL ON FUNCTION public.apply_student_grade_changes(TEXT,UUID,TEXT,TEXT,TEXT,TEXT,INT,JSONB,TEXT,TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_student_grade_changes(TEXT,UUID,TEXT,TEXT,TEXT,TEXT,INT,JSONB,TEXT,TEXT) TO service_role;
GRANT SELECT ON public.student_grade_change_logs TO authenticated;

CREATE OR REPLACE FUNCTION public.import_student_grade_batch(
  p_access_token TEXT, p_actor_user_id UUID, p_actor_id_user TEXT, p_actor_name TEXT,
  p_year TEXT, p_semester INT, p_curriculum TEXT, p_note TEXT, p_rows JSONB
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  jwt_claims JSONB;
  item JSONB;
  student_row public.students%ROWTYPE;
  grade_row public.student_semester_grades%ROWTYPE;
  pair RECORD;
  vals JSONB;
  score NUMERIC(5,2);
  previous NUMERIC(5,2);
  created_count INT := 0;
  updated_count INT := 0;
  changed_count INT := 0;
  score_total NUMERIC(7,2);
  score_count INT;
  allowed_subjects TEXT[] := ARRAY['qh','aa','fik','ski','pp','bindo','ba','mtk','ipas','ipa','ips','pjok','seni_sbdp','bing','aswaj','b_jawa','btq'];
BEGIN
  BEGIN
    jwt_claims := convert_from(decode(translate(split_part(p_access_token,'.',2),'-_','+/') || repeat('=',(4-length(split_part(p_access_token,'.',2))%4)%4),'base64'),'UTF8')::JSONB;
  EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Token tidak valid'; END;
  IF (jwt_claims->>'sub')::UUID IS DISTINCT FROM p_actor_user_id OR NOT EXISTS
    (SELECT 1 FROM master_user WHERE user_id=p_actor_user_id AND role='Admin' AND status_aktif='Aktif') THEN RAISE EXCEPTION 'Hanya Admin aktif yang boleh mengimpor'; END IF;
  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 1000 OR p_semester NOT IN (1,2)
    OR p_year !~ '^\d{4}/\d{4}$' OR p_curriculum NOT IN ('K13','Kurikulum Merdeka') THEN RAISE EXCEPTION 'Parameter impor tidak valid'; END IF;

  -- Validate entire file before writing, so one invalid row aborts whole transaction.
  IF (SELECT COUNT(DISTINCT lower(item.value->>'nisn')) FROM jsonb_array_elements(p_rows) item) <> jsonb_array_length(p_rows) THEN RAISE EXCEPTION 'NISN duplikat dalam file'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    IF item->>'nisn' IS NULL OR item->>'nisn' !~ '^\d{10}$' OR item->>'kelas' !~ '^Kelas [1-6][AB]$' OR jsonb_typeof(item->'grades') <> 'object' THEN RAISE EXCEPTION 'Identitas, rombel, atau struktur nilai tidak valid'; END IF;
    IF NOT EXISTS (SELECT 1 FROM students WHERE nisn=item->>'nisn' AND kelas_2026_2027=item->>'kelas' AND status_2026_2027='Aktif') THEN RAISE EXCEPTION 'Siswa % bukan siswa aktif di rombel %', item->>'nisn', item->>'kelas'; END IF;
    FOR pair IN SELECT key,value FROM jsonb_each(item->'grades') LOOP
      IF NOT pair.key = ANY(allowed_subjects) OR (pair.value <> 'null'::JSONB AND ((pair.value #>> '{}') !~ '^\d+(\.\d{1,2})?$' OR (pair.value #>> '{}')::NUMERIC NOT BETWEEN 0 AND 100)) THEN RAISE EXCEPTION 'Nilai/mapel tidak valid untuk NISN %', item->>'nisn'; END IF;
    END LOOP;
  END LOOP;

  FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    SELECT * INTO student_row FROM students WHERE nisn=item->>'nisn' AND kelas_2026_2027=item->>'kelas' AND status_2026_2027='Aktif' FOR UPDATE;
    SELECT * INTO grade_row FROM student_semester_grades WHERE student_id=student_row.student_id AND tahun_ajaran=p_year AND semester_kode=p_semester FOR UPDATE;
    IF NOT FOUND THEN
      INSERT INTO student_semester_grades(student_id,nisn,tahun_ajaran,semester,semester_kode,kelas_historis,tingkat_kelas,rombel,kurikulum)
      VALUES(student_row.student_id,student_row.nisn,p_year,CASE WHEN p_semester=1 THEN 'Ganjil' ELSE 'Genap' END,p_semester,item->>'kelas',
        substring(item->>'kelas' from 'Kelas ([1-6])')::INT,substring(item->>'kelas' from '([AB])$'),p_curriculum) RETURNING * INTO grade_row;
      created_count := created_count+1;
    ELSE
      updated_count := updated_count+1;
      IF grade_row.kurikulum <> p_curriculum THEN RAISE EXCEPTION 'Kurikulum rekaman yang ada tidak cocok untuk NISN %', item->>'nisn'; END IF;
    END IF;
    vals := item->'grades';
    FOR pair IN SELECT key,value FROM jsonb_each(vals) LOOP
      score := CASE WHEN pair.value='null'::JSONB THEN NULL ELSE (pair.value #>> '{}')::NUMERIC END;
      previous := (to_jsonb(grade_row)->>pair.key)::NUMERIC;
      IF previous IS DISTINCT FROM score THEN
        EXECUTE format('UPDATE student_semester_grades SET %I=$1 WHERE id=$2',pair.key) USING score,grade_row.id;
        INSERT INTO student_grade_change_logs(actor_user_id,actor_id_user,actor_name,student_id,grade_id,tahun_ajaran,semester_kode,source,subject_key,old_value,new_value,note)
        VALUES(p_actor_user_id,p_actor_id_user,p_actor_name,student_row.student_id,grade_row.id,p_year,p_semester,'impor',pair.key,previous,score,NULLIF(trim(p_note),''));
        changed_count := changed_count+1;
      END IF;
    END LOOP;
    SELECT COALESCE(SUM(v),0),COUNT(v) INTO score_total,score_count FROM
      (SELECT (to_jsonb(g)->>s)::NUMERIC v FROM student_semester_grades g CROSS JOIN unnest(allowed_subjects) s WHERE g.id=grade_row.id) q;
    UPDATE student_semester_grades SET total_nilai=score_total,jml_mapel=score_count,
      rata_rata_semester=CASE WHEN score_count>0 THEN ROUND(score_total/score_count,2) ELSE NULL END WHERE id=grade_row.id;
  END LOOP;
  RETURN jsonb_build_object('students',jsonb_array_length(p_rows),'created',created_count,'updated',updated_count,'changed',changed_count);
END; $$;
REVOKE ALL ON FUNCTION public.import_student_grade_batch(TEXT,UUID,TEXT,TEXT,TEXT,INT,TEXT,TEXT,JSONB) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.import_student_grade_batch(TEXT,UUID,TEXT,TEXT,TEXT,INT,TEXT,TEXT,JSONB) TO service_role;