  -- ============================================================================
  -- PERBAIKAN TIMEOUT VIEW FDW NFC + RIWAYAT GANTI KARTU RFID
  -- Jalankan script ini di Supabase Dashboard -> SQL Editor
  -- ============================================================================

  -- 1. Tabel Riwayat RFID (mengatasi kasus murid/guru hilang RFID lalu ganti baru)
  CREATE TABLE IF NOT EXISTS public.user_rfid_history (
    id BIGSERIAL PRIMARY KEY,
    id_user VARCHAR(50) NOT NULL,
    rfid_uid VARCHAR(50) NOT NULL,
    aktif_sampai TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    catatan VARCHAR(255) DEFAULT 'Penggantian RFID',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_user_rfid_history UNIQUE (id_user, rfid_uid)
  );

  CREATE INDEX IF NOT EXISTS idx_rfid_history_uid ON public.user_rfid_history(rfid_uid);
  CREATE INDEX IF NOT EXISTS idx_rfid_history_user ON public.user_rfid_history(id_user);

  ALTER TABLE public.user_rfid_history ENABLE ROW LEVEL SECURITY;

  DROP POLICY IF EXISTS "Allow read user_rfid_history" ON public.user_rfid_history;
  CREATE POLICY "Allow read user_rfid_history"
    ON public.user_rfid_history
    FOR SELECT
    TO anon, authenticated
    USING (true);

  -- Trigger otomatis simpan RFID lama saat Admin mengganti RFID di master_user
  CREATE OR REPLACE FUNCTION public.fn_archive_old_rfid()
  RETURNS TRIGGER AS $$
  BEGIN
    IF OLD.rfid IS NOT NULL AND BTRIM(OLD.rfid) <> '' AND OLD.rfid IS DISTINCT FROM NEW.rfid THEN
      INSERT INTO public.user_rfid_history (id_user, rfid_uid, aktif_sampai, catatan)
      VALUES (OLD.id_user, BTRIM(OLD.rfid), NOW(), 'Diganti ke RFID baru')
      ON CONFLICT (id_user, rfid_uid)
      DO UPDATE SET aktif_sampai = NOW();
    END IF;
    RETURN NEW;
  END;
  $$ LANGUAGE plpgsql SECURITY DEFINER;

  DROP TRIGGER IF EXISTS trg_archive_old_rfid ON public.master_user;
  CREATE TRIGGER trg_archive_old_rfid
    BEFORE UPDATE OF rfid ON public.master_user
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_archive_old_rfid();

  -- 2. RPC: get_rekap_absensi_nfc
  -- Memfilter kolom `waktu` (UTC) langsung ke tabel FDW `log_absensi` sebelum GROUP BY/JOIN
  -- sehingga tidak menarik seluruh 12.000+ baris dan tidak terkena statement timeout (57014).
  -- Juga mencocokkan RFID aktif di `master_user` maupun riwayat RFID lama di `user_rfid_history`.
  CREATE OR REPLACE FUNCTION public.get_rekap_absensi_nfc(
    p_tgl_mulai DATE,
    p_tgl_akhir DATE,
    p_id_user TEXT DEFAULT NULL,
    p_role TEXT DEFAULT NULL
  )
  RETURNS TABLE (
    id_user TEXT,
    nama TEXT,
    role TEXT,
    rombel TEXT,
    rfid_uid TEXT,
    tanggal DATE,
    jam_datang TEXT,
    jam_pulang TEXT
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET statement_timeout = '15s'
  AS $$
  DECLARE
    v_start_utc TIMESTAMPTZ := (p_tgl_mulai::TIMESTAMP AT TIME ZONE 'Asia/Jakarta');
    v_end_utc   TIMESTAMPTZ := ((p_tgl_akhir + 1)::TIMESTAMP AT TIME ZONE 'Asia/Jakarta');
  BEGIN
    -- Gunakan EXECUTE dengan literal timestamp agar postgres_fdw mem-pushdown filter `waktu` ke server remote
    RETURN QUERY EXECUTE format(
      $q$
        WITH user_rfids AS (
          SELECT
            u.id_user::TEXT AS id_user,
            u.nama::TEXT AS nama,
            u.role::TEXT AS role,
            u.rombel::TEXT AS rombel,
            BTRIM(u.rfid)::TEXT AS rfid_uid
          FROM public.master_user u
          WHERE u.rfid IS NOT NULL AND BTRIM(u.rfid) <> ''
            AND ($1 IS NULL OR u.id_user = $1)
            AND ($2 IS NULL OR u.role = $2)

          UNION

          SELECT
            u.id_user::TEXT AS id_user,
            u.nama::TEXT AS nama,
            u.role::TEXT AS role,
            u.rombel::TEXT AS rombel,
            BTRIM(h.rfid_uid)::TEXT AS rfid_uid
          FROM public.user_rfid_history h
          JOIN public.master_user u ON u.id_user = h.id_user
          WHERE BTRIM(h.rfid_uid) <> ''
            AND ($1 IS NULL OR u.id_user = $1)
            AND ($2 IS NULL OR u.role = $2)
        ),
        filtered_logs AS (
          SELECT
            BTRIM(l.rfid_uid)::TEXT AS rfid_uid,
            (l.waktu AT TIME ZONE 'Asia/Jakarta')::DATE AS tgl_wib,
            (l.waktu AT TIME ZONE 'Asia/Jakarta') AS waktu_wib,
            COALESCE(l.jenis_absen, 'Datang') AS jenis_absen
          FROM public.log_absensi l
          WHERE l.waktu >= %L::timestamptz
            AND l.waktu < %L::timestamptz
        )
        SELECT
          ur.id_user,
          ur.nama,
          ur.role,
          ur.rombel,
          MAX(fl.rfid_uid)::TEXT AS rfid_uid,
          fl.tgl_wib AS tanggal,
          COALESCE(
            TO_CHAR(MIN(fl.waktu_wib) FILTER (WHERE fl.jenis_absen IN ('Datang', 'Terlambat')), 'HH24:MI:SS'),
            TO_CHAR(MIN(fl.waktu_wib), 'HH24:MI:SS')
          ) AS jam_datang,
          TO_CHAR(MAX(fl.waktu_wib) FILTER (WHERE fl.jenis_absen = 'Pulang'), 'HH24:MI:SS') AS jam_pulang
        FROM filtered_logs fl
        JOIN user_rfids ur ON ur.rfid_uid = fl.rfid_uid
        GROUP BY ur.id_user, ur.nama, ur.role, ur.rombel, fl.tgl_wib
        ORDER BY fl.tgl_wib DESC, ur.nama ASC
      $q$,
      v_start_utc,
      v_end_utc
    ) USING p_id_user, p_role;
  END;
  $$;

  -- 3. RPC: get_rekap_kehadiran_guru
  -- Menggabungkan verifikasi_guru (prioritas 1), tap NFC via get_rekap_absensi_nfc (prioritas 2),
  -- dan log_gps_guru (prioritas 3) dalam rentang tanggal yang diminta.
  CREATE OR REPLACE FUNCTION public.get_rekap_kehadiran_guru(
    p_tgl_mulai DATE,
    p_tgl_akhir DATE,
    p_id_guru TEXT DEFAULT NULL
  )
  RETURNS TABLE (
    tanggal DATE,
    id_guru TEXT,
    nama TEXT,
    role TEXT,
    status TEXT,
    waktu TEXT,
    metode TEXT,
    catatan TEXT
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET statement_timeout = '15s'
  AS $$
    WITH combined AS (
      -- Prioritas 1: Verifikasi Manual Admin / Kepala Madrasah
      SELECT
        v.tanggal::DATE AS tanggal,
        v.id_guru::TEXT AS id_guru,
        u.nama::TEXT AS nama,
        u.role::TEXT AS role,
        v.status::TEXT AS status,
        COALESCE(v.waktu, '-')::TEXT AS waktu,
        COALESCE(v.metode, 'Manual')::TEXT AS metode,
        COALESCE(v.catatan, '')::TEXT AS catatan,
        1 AS priority
      FROM public.verifikasi_guru v
      JOIN public.master_user u ON u.id_user = v.id_guru
      WHERE v.tanggal >= p_tgl_mulai
        AND v.tanggal <= p_tgl_akhir
        AND (p_id_guru IS NULL OR v.id_guru = p_id_guru)

      UNION ALL

      -- Prioritas 2: Tap NFC Mandiri
      SELECT
        n.tanggal,
        n.id_user AS id_guru,
        n.nama,
        n.role,
        'Hadir'::TEXT AS status,
        COALESCE(n.jam_datang, n.jam_pulang, '-')::TEXT AS waktu,
        'NFC'::TEXT AS metode,
        'Tap NFC Mandiri'::TEXT AS catatan,
        2 AS priority
      FROM public.get_rekap_absensi_nfc(p_tgl_mulai, p_tgl_akhir, p_id_guru, NULL) n
      WHERE n.role IN ('Wali Kelas', 'Guru Mapel', 'Kepala Madrasah')

      UNION ALL

      -- Prioritas 3: Absen GPS Guru
      SELECT
        g.tanggal::DATE AS tanggal,
        g.id_guru::TEXT AS id_guru,
        u.nama::TEXT AS nama,
        u.role::TEXT AS role,
        COALESCE(NULLIF(g.status, ''), 'Hadir')::TEXT AS status,
        COALESCE(g.waktu, '-')::TEXT AS waktu,
        'GPS'::TEXT AS metode,
        COALESCE('Jarak ' || g.jarak_meter::TEXT || ' m', 'Absen GPS')::TEXT AS catatan,
        3 AS priority
      FROM public.log_gps_guru g
      JOIN public.master_user u ON u.id_user = g.id_guru
      WHERE g.tanggal >= p_tgl_mulai
        AND g.tanggal <= p_tgl_akhir
        AND (p_id_guru IS NULL OR g.id_guru = p_id_guru)
    )
    SELECT DISTINCT ON (c.tanggal, c.id_guru)
      c.tanggal,
      c.id_guru,
      c.nama,
      c.role,
      c.status,
      c.waktu,
      c.metode,
      c.catatan
    FROM combined c
    ORDER BY c.tanggal DESC, c.id_guru ASC, c.priority ASC;
  $$;

  -- 4. RPC: get_rekap_kehadiran_murid
  -- Pengganti view_rekap_kehadiran_murid_final dengan pushdown tanggal ke FDW NFC
  CREATE OR REPLACE FUNCTION public.get_rekap_kehadiran_murid(
    p_tgl_mulai DATE,
    p_tgl_akhir DATE,
    p_rombel TEXT DEFAULT NULL,
    p_id_murid TEXT DEFAULT NULL
  )
  RETURNS TABLE (
    id_murid TEXT,
    nama TEXT,
    rombel TEXT,
    tanggal DATE,
    status TEXT,
    catatan TEXT,
    waktu_datang TEXT,
    waktu_pulang TEXT,
    metode TEXT
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET statement_timeout = '15s'
  AS $$
    WITH combined AS (
      -- Prioritas 1: Data absensi tersimpan di tabel data_absensi
      SELECT
        d.nisn::TEXT AS id_murid,
        u.nama::TEXT AS nama,
        u.rombel::TEXT AS rombel,
        d.tanggal::DATE AS tanggal,
        d.status::TEXT AS status,
        COALESCE(d.catatan, '')::TEXT AS catatan,
        '-'::TEXT AS waktu_datang,
        '-'::TEXT AS waktu_pulang,
        COALESCE(d.metode, 'Manual')::TEXT AS metode,
        1 AS priority
      FROM public.data_absensi d
      JOIN public.master_user u ON u.id_user = d.nisn
      WHERE d.tanggal >= p_tgl_mulai
        AND d.tanggal <= p_tgl_akhir
        AND (p_rombel IS NULL OR u.rombel = p_rombel)
        AND (p_id_murid IS NULL OR d.nisn = p_id_murid)

      UNION ALL

      -- Prioritas 2: Tap NFC langsung dari FDW log_absensi
      SELECT
        n.id_user AS id_murid,
        n.nama,
        n.rombel,
        n.tanggal,
        'Hadir'::TEXT AS status,
        'Tap NFC'::TEXT AS catatan,
        COALESCE(n.jam_datang, '-')::TEXT AS waktu_datang,
        COALESCE(n.jam_pulang, '-')::TEXT AS waktu_pulang,
        'NFC'::TEXT AS metode,
        2 AS priority
      FROM public.get_rekap_absensi_nfc(p_tgl_mulai, p_tgl_akhir, p_id_murid, 'Murid') n
      WHERE (p_rombel IS NULL OR n.rombel = p_rombel)
    )
    SELECT DISTINCT ON (c.tanggal, c.id_murid)
      c.id_murid,
      c.nama,
      c.rombel,
      c.tanggal,
      c.status,
      c.catatan,
      c.waktu_datang,
      c.waktu_pulang,
      c.metode
    FROM combined c
    ORDER BY c.tanggal DESC, c.id_murid ASC, c.priority ASC;
  $$;

  GRANT EXECUTE ON FUNCTION public.get_rekap_absensi_nfc(DATE, DATE, TEXT, TEXT) TO anon, authenticated, service_role;
  GRANT EXECUTE ON FUNCTION public.get_rekap_kehadiran_guru(DATE, DATE, TEXT) TO anon, authenticated, service_role;
  GRANT EXECUTE ON FUNCTION public.get_rekap_kehadiran_murid(DATE, DATE, TEXT, TEXT) TO anon, authenticated, service_role;
