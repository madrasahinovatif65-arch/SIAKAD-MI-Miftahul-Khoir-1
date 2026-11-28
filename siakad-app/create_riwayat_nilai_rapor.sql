-- ============================================================================
-- MIGRASI SKEMA: FITUR "RIWAYAT NILAI RAPOR" SIAKAD MI MIFTAHUL KHOIR 1
-- Jalankan script ini melalui Supabase Dashboard -> SQL Editor
-- Catatan: Kolom `nis` sengaja tidak disertakan sesuai kebijakan terbaru.
--          Format kelas diseragamkan menggunakan angka Latin ('Kelas 1A' - 'Kelas 6B').
-- ============================================================================

-- 1. Tabel Master Siswa Aktif TP 2026/2027 (Tanpa kolom `nis`)
CREATE TABLE IF NOT EXISTS public.students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id VARCHAR(20) UNIQUE NOT NULL,             -- Contoh: 'SIS-041' atau 'SIS-NEW-318...'
  nisn VARCHAR(10) UNIQUE NOT NULL,                   -- 10 digit NISN, kunci relasi ke master_user.id_user
  nama_siswa VARCHAR(150) NOT NULL,
  jenis_kelamin VARCHAR(1) CHECK (jenis_kelamin IN ('L', 'P') OR jenis_kelamin IS NULL),
  status_2026_2027 VARCHAR(20) NOT NULL DEFAULT 'Aktif',
  kelas_2026_2027 VARCHAR(20) NOT NULL,               -- Format seragam: 'Kelas 1A' s.d. 'Kelas 6B'
  total_semester_tercatat INT NOT NULL DEFAULT 0,
  tahun_ajaran_awal VARCHAR(20),
  tahun_ajaran_akhir VARCHAR(20),
  kelas_historis_terakhir VARCHAR(20),                -- Format seragam: 'Kelas 1A' s.d. 'Kelas 6B'
  rata_rata_kumulatif NUMERIC(5,2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_students_kelas ON public.students(kelas_2026_2027);
CREATE INDEX IF NOT EXISTS idx_students_nisn ON public.students(nisn);
CREATE INDEX IF NOT EXISTS idx_students_nama ON public.students(nama_siswa);

-- 2. Tabel Riwayat Nilai Semester (K13 & Kurikulum Merdeka)
CREATE TABLE IF NOT EXISTS public.student_semester_grades (
  id BIGSERIAL PRIMARY KEY,
  grade_record_id INT,                                -- ID catatan asli pada CSV
  student_id VARCHAR(20) NOT NULL REFERENCES public.students(student_id) ON DELETE CASCADE,
  nisn VARCHAR(10) NOT NULL,
  tahun_ajaran VARCHAR(20) NOT NULL,                  -- Contoh: '2022/2023', '2025/2026'
  semester VARCHAR(10) NOT NULL,                      -- 'Ganjil' | 'Genap'
  semester_kode INT NOT NULL,                         -- 1 (Ganjil) | 2 (Genap)
  kelas_historis VARCHAR(20) NOT NULL,                -- Format seragam: 'Kelas 1A' s.d. 'Kelas 5B'
  tingkat_kelas INT NOT NULL,                         -- 1 s.d. 6
  rombel VARCHAR(10) NOT NULL,                        -- 'A' | 'B'
  kurikulum VARCHAR(50) NOT NULL,                     -- 'K13' | 'Kurikulum Merdeka'

  -- 17 Kolom Mata Pelajaran (NULL jika mapel tidak diambil di semester/kurikulum tersebut)
  qh NUMERIC(5,2),                                    -- Al-Qur'an Hadits
  aa NUMERIC(5,2),                                    -- Akidah Akhlak
  fik NUMERIC(5,2),                                   -- Fiqih
  ski NUMERIC(5,2),                                   -- Sejarah Kebudayaan Islam
  pp NUMERIC(5,2),                                    -- Pendidikan Pancasila / PPKn
  bindo NUMERIC(5,2),                                 -- Bahasa Indonesia
  ba NUMERIC(5,2),                                    -- Bahasa Arab
  mtk NUMERIC(5,2),                                   -- Matematika
  ipas NUMERIC(5,2),                                  -- IPAS (Kurikulum Merdeka)
  ipa NUMERIC(5,2),                                   -- IPA (K13)
  ips NUMERIC(5,2),                                   -- IPS (K13)
  pjok NUMERIC(5,2),                                  -- PJOK
  seni_sbdp NUMERIC(5,2),                             -- Seni Budaya & Prakarya / Seni Rupa
  bing NUMERIC(5,2),                                  -- Bahasa Inggris
  aswaj NUMERIC(5,2),                                 -- Aswaja / Ke-NU-an
  b_jawa NUMERIC(5,2),                                -- Bahasa Jawa
  btq NUMERIC(5,2),                                   -- Baca Tulis Al-Qur'an

  -- Agregasi Nilai Semester
  jml_mapel INT NOT NULL DEFAULT 0,
  total_nilai NUMERIC(7,2) DEFAULT 0.00,
  rata_rata_semester NUMERIC(5,2),                    -- Bisa NULL (mis. kasus SIS-219)
  rata_ki3 NUMERIC(5,2),                              -- Pengetahuan (Khusus K13)
  rata_ki4 NUMERIC(5,2),                              -- Keterampilan (Khusus K13)

  -- Audit Jejak Legger Asli
  nama_di_legger_asli VARCHAR(150),
  sumber_file VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_student_semester UNIQUE (student_id, tahun_ajaran, semester_kode)
);

CREATE INDEX IF NOT EXISTS idx_grades_student_id ON public.student_semester_grades(student_id);
CREATE INDEX IF NOT EXISTS idx_grades_nisn ON public.student_semester_grades(nisn);
CREATE INDEX IF NOT EXISTS idx_grades_kronologi ON public.student_semester_grades(student_id, tahun_ajaran, semester_kode);

-- 3. Trigger Auto-Update updated_at (Idempoten)
CREATE OR REPLACE FUNCTION public.update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_students_updated ON public.students;
CREATE TRIGGER trg_students_updated
  BEFORE UPDATE ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

DROP TRIGGER IF EXISTS trg_student_semester_grades_updated ON public.student_semester_grades;
CREATE TRIGGER trg_student_semester_grades_updated
  BEFORE UPDATE ON public.student_semester_grades
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- 4. Row Level Security (RLS) Berbasis Role
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_semester_grades ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "RBAC select students" ON public.students;
CREATE POLICY "RBAC select students"
ON public.students
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.master_user u
    WHERE u.user_id = auth.uid()
      AND u.status_aktif = 'Aktif'
      AND (
        u.role IN ('Admin', 'Kepala Madrasah')
        OR (u.role = 'Wali Kelas' AND u.rombel = students.kelas_2026_2027)
        OR (
          u.role = 'Guru Mapel'
          AND EXISTS (
            SELECT 1 FROM public.jadwal_pelajaran j
            WHERE j.id_guru = u.id_user
              AND (
                j.rombel = students.kelas_2026_2027
                OR ('Kelas ' || j.rombel) = students.kelas_2026_2027
              )
          )
        )
        OR (u.role = 'Murid' AND u.id_user = students.nisn)
      )
  )
);

DROP POLICY IF EXISTS "Admin write students" ON public.students;
CREATE POLICY "Admin write students"
ON public.students
FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.master_user u
    WHERE u.user_id = auth.uid() AND u.role = 'Admin' AND u.status_aktif = 'Aktif'
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.master_user u
    WHERE u.user_id = auth.uid() AND u.role = 'Admin' AND u.status_aktif = 'Aktif'
  )
);

DROP POLICY IF EXISTS "RBAC select student_semester_grades" ON public.student_semester_grades;
CREATE POLICY "RBAC select student_semester_grades"
ON public.student_semester_grades
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.students s
    JOIN public.master_user u ON u.user_id = auth.uid() AND u.status_aktif = 'Aktif'
    WHERE s.student_id = student_semester_grades.student_id
      AND (
        u.role IN ('Admin', 'Kepala Madrasah')
        OR (u.role = 'Wali Kelas' AND u.rombel = s.kelas_2026_2027)
        OR (
          u.role = 'Guru Mapel'
          AND EXISTS (
            SELECT 1 FROM public.jadwal_pelajaran j
            WHERE j.id_guru = u.id_user
              AND (
                j.rombel = s.kelas_2026_2027
                OR ('Kelas ' || j.rombel) = s.kelas_2026_2027
              )
          )
        )
        OR (u.role = 'Murid' AND u.id_user = s.nisn)
      )
  )
);

DROP POLICY IF EXISTS "Admin write student_semester_grades" ON public.student_semester_grades;
CREATE POLICY "Admin write student_semester_grades"
ON public.student_semester_grades
FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.master_user u
    WHERE u.user_id = auth.uid() AND u.role = 'Admin' AND u.status_aktif = 'Aktif'
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.master_user u
    WHERE u.user_id = auth.uid() AND u.role = 'Admin' AND u.status_aktif = 'Aktif'
  )
);
