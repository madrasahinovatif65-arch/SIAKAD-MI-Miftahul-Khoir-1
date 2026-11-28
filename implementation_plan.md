# Rencana Implementasi: Fitur "Riwayat Nilai Rapor" SIAKAD MI Miftahul Khoir 1

Dokumen ini memuat rencana kerja teknis dan arsitektural yang telah diperbarui (**tanpa kolom `nis`**) untuk mengimplementasikan fitur/menu baru **"Riwayat Nilai Rapor"** pada aplikasi SIAKAD MI Miftahul Khoir 1 menggunakan dataset riwayat nilai siswa aktif Tahun Pelajaran (TP) 2026/2027.

---

> [!IMPORTANT]
> ## ⚠️ PERTANYAAN KONFIRMASI SEBELUM EKSEKUSI PLAN
> Mohon konfirmasi poin-poin berikut sebelum saya memulai pembuatan skema database dan penulisan kode:
>
> 1. **Pembatasan Akses Data untuk `Wali Kelas` & `Guru Mapel`**:
>    - Apakah **Wali Kelas** sebaiknya otomatis hanya melihat siswa di **rombel perwaliannya saja** (misal Wali Kelas V.A hanya melihat kelas V.A), atau boleh melihat seluruh siswa (`II.A` s.d. `VI.B`) seperti Admin & Kepala Madrasah?
>    - Bagaimana dengan **Guru Mapel**—boleh melihat semua kelas atau difilter ke kelas yang diajar?
> 2. **Format Penamaan Kelas pada UI (`II.A` vs `Kelas 2A`)**:
>    - Database `master_user` saat ini memakai format `Kelas 2A`, `Kelas 5B`, sedangkan CSV memakai format Romawi `II.A`, `V.B`.
>    - Mana yang ingin Anda tampilkan pada filter dropdown dan badge UI: format Romawi (**`II.A` – `VI.B`**) atau format aplikasi eksisting (**`Kelas 2A` – `Kelas 6B`**)?
> 3. **Izin Cetak PDF / Transkrip untuk Role `Murid`**:
>    - Apakah akun **Murid** diizinkan memiliki tombol **"Cetak Transkrip Nilai (F4)"** sendiri, atau fitur cetak hanya dibuka untuk **Admin / Kepala Madrasah / Wali Kelas** (sedangkan Murid hanya *view-only*)?
> 4. **Lokasi File CSV & Eksekusi Database Supabase**:
>    - Saat ini kedua file CSV masih berada di lampiran chat (folder `data/seed/` belum ada di repositori). Apakah Anda setuju jika saya menyalin kedua CSV ke `data/seed/` di repositori, lalu menjalankan migrasi DDL SQL (`students` & `student_semester_grades`) serta script seeder langsung ke database **Supabase** Anda?
> 5. **Ambang Batas Nilai (KKM) & Penandatangan Cetakan F4**:
>    - Untuk warna badge nilai rata-rata (Hijau/Biru/Kuning-Merah), apakah menggunakan **KKM standar 75** atau ada ambang batas khusus?
>    - Pada blok tanda tangan cetak F4, apakah kolom tanda tangan cukup **Kepala Madrasah** (otomatis diambil dari `master_user` role `Kepala Madrasah`) dan **Wali Kelas**, atau perlu NIP/tempat-tanggal cetak tertentu (misal kota/kabupaten madrasah)?

---

## 1. Analisis Codebase & Kondisi Eksisting

### 1.1 Struktur Folder & Framework
* **Aplikasi Utama**: Berada pada direktori `siakad-app/` berbasis **Next.js 16.3.0** (App Router: `siakad-app/src/app/`), **React 19.2.8**, **JavaScript** (`jsconfig.json`), dan **Tailwind CSS v4**.
* **Visualisasi & Grafik**: Codebase telah mengintegrasikan `chart.js` (^4.5.1) dan `react-chartjs-2` (^5.3.1) yang mendukung penuh elemen `Line`, `Bar`, dan `Doughnut`.
* **State & Data Fetching**: Menggunakan `swr` (^2.5.0) untuk reactive caching, deduplikasi request, serta polling realtime.
* **Database & BaaS**: **Supabase PostgreSQL** via `@supabase/supabase-js`, dikonfigurasi melalui `.env.local` (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`).

### 1.2 Sistem Autentikasi & Hirarki Role User
* Autentikasi ditangani oleh `AuthContext.js` dan Supabase Auth.
* Akun pengguna dicatat pada tabel `master_user` dengan role yang valid:
  1. `Admin` (Operator / Staf TU): Akses penuh data operasional, filter kelas, pencarian siswa, dan cetak/ekspor transkrip.
  2. `Kepala Madrasah`: Monitoring transkrip nilai seluruh siswa lintas rombel.
  3. `Wali Kelas`: Akses pantauan nilai siswa *(cakupan kelas menunggu konfirmasi poin #1)*.
  4. `Guru Mapel`: Akses pantauan nilai siswa *(cakupan kelas menunggu konfirmasi poin #1)*.
  5. `Murid`: Siswa yang login hanya dapat melihat riwayat nilai rapor miliknya sendiri (data di-isolasi berdasarkan akun yang login).

### 1.3 Pemetaan Siswa Eksisting & Relasi Kunci
* Pada tabel `master_user`, seluruh akun murid memiliki kolom `id_user` yang berupa **NISN 10 digit** (contoh: `3193515969`, `3152637453`), dengan `role = 'Murid'`.
* **Hasil Verifikasi Dataset**:
  * Seluruh **232 siswa aktif** dari dataset `students_aktif_2026_2027.csv` (Kelas II.A s.d. VI.B) **100% cocok** dengan data murid di `master_user` melalui kecocokan `master_user.id_user = students_aktif_2026_2027.nisn`.
  * Terdapat **40 siswa baru** pada `master_user` yang terdaftar pada `Kelas 1A` (20 siswa) dan `Kelas 1B` (20 siswa) untuk TP 2026/2027 yang belum memiliki riwayat semester sebelumnya di legger historis.
* **Kebijakan Kolom Identitas**:
  * Sesuai instruksi terbaru, **kolom `nis` dari CSV tidak disertakan** ke dalam skema database, API, maupun tampilan UI.
  * Kunci utama pemetaan siswa adalah **`nisn` (10 digit, bertipe `VARCHAR(10)`)** yang berelasi langsung dengan `master_user.id_user`, serta **`student_id`** (`SIS-XXX`) untuk relasi internal dengan tabel nilai semester.

---

## 2. Struktur Data & Penanganan Edge Case

### 2.1 Skema Tabel Database Supabase

#### A. Tabel `students` (Master Siswa Aktif)
Tabel ini menyimpan data profil akademik siswa aktif TP 2026/2027 beserta ringkasan kumulatifnya (**tanpa kolom `nis`**):

```sql
CREATE TABLE IF NOT EXISTS public.students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id VARCHAR(20) UNIQUE NOT NULL,             -- Contoh: 'SIS-041'
  nisn VARCHAR(10) UNIQUE NOT NULL,                   -- Contoh: '3193515969' (Kunci relasi ke master_user.id_user)
  nama_siswa VARCHAR(150) NOT NULL,
  jenis_kelamin VARCHAR(1) CHECK (jenis_kelamin IN ('L', 'P')),
  status_2026_2027 VARCHAR(20) DEFAULT 'Aktif',
  kelas_2026_2027 VARCHAR(20) NOT NULL,               -- Format: 'II.A', 'II.B', ..., 'VI.B'
  total_semester_tercatat INT DEFAULT 0,
  tahun_ajaran_awal VARCHAR(20),
  tahun_ajaran_akhir VARCHAR(20),
  kelas_historis_terakhir VARCHAR(20),
  rata_rata_kumulatif NUMERIC(5,2),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indeks untuk pencarian dan filter cepat
CREATE INDEX IF NOT EXISTS idx_students_kelas ON public.students(kelas_2026_2027);
CREATE INDEX IF NOT EXISTS idx_students_nisn ON public.students(nisn);
CREATE INDEX IF NOT EXISTS idx_students_nama ON public.students(nama_siswa);
```

#### B. Tabel `student_semester_grades` (Riwayat Nilai Semester)
Tabel ini memuat 1.283 rekap semester historis (TP 2022/2023 s.d. 2025/2026) dengan 17 kolom mapel dinamis:

```sql
CREATE TABLE IF NOT EXISTS public.student_semester_grades (
  id BIGSERIAL PRIMARY KEY,
  grade_record_id INT,                               -- ID asli pada CSV
  student_id VARCHAR(20) NOT NULL REFERENCES public.students(student_id) ON DELETE CASCADE,
  nisn VARCHAR(10) NOT NULL,
  tahun_ajaran VARCHAR(20) NOT NULL,                  -- Contoh: '2022/2023', '2025/2026'
  semester VARCHAR(10) NOT NULL,                      -- 'Ganjil' / 'Genap'
  semester_kode INT NOT NULL,                         -- 1 (Ganjil), 2 (Genap)
  kelas_historis VARCHAR(20) NOT NULL,                -- 'I.A', 'IV.B', dll.
  tingkat_kelas INT NOT NULL,                         -- 1, 2, 3, 4, 5, 6
  rombel VARCHAR(10) NOT NULL,                        -- 'A', 'B'
  kurikulum VARCHAR(50) NOT NULL,                     -- 'Kurikulum Merdeka' atau 'K13'
  
  -- 17 Mata Pelajaran (Semua bertipe NUMERIC(5,2), NULL jika tidak diambil di semester tsb)
  qh NUMERIC(5,2),                                    -- Al-Qur'an Hadits
  aa NUMERIC(5,2),                                    -- Akidah Akhlak
  fik NUMERIC(5,2),                                   -- Fiqih
  ski NUMERIC(5,2),                                   -- Sejarah Kebudayaan Islam
  pp NUMERIC(5,2),                                    -- Pendidikan Pancasila / PPKn
  bindo NUMERIC(5,2),                                 -- Bahasa Indonesia
  ba NUMERIC(5,2),                                    -- Bahasa Arab
  mtk NUMERIC(5,2),                                   -- Matematika
  ipas NUMERIC(5,2),                                  -- IPAS (Hanya Kurikulum Merdeka)
  ipa NUMERIC(5,2),                                   -- IPA (Hanya K13)
  ips NUMERIC(5,2),                                   -- IPS (Hanya K13)
  pjok NUMERIC(5,2),                                  -- PJOK
  seni_sbdp NUMERIC(5,2),                             -- Seni Budaya & Prakarya / Seni Rupa
  bing NUMERIC(5,2),                                  -- Bahasa Inggris
  aswaj NUMERIC(5,2),                                 -- Ke-NU-an / Aswaja
  b_jawa NUMERIC(5,2),                                -- Bahasa Jawa
  btq NUMERIC(5,2),                                   -- Baca Tulis Al-Qur'an

  -- Agregasi Nilai
  jml_mapel INT NOT NULL DEFAULT 0,
  total_nilai NUMERIC(7,2) DEFAULT 0.00,
  rata_rata_semester NUMERIC(5,2),                    -- BISA NULL (Edge case SIS-219)
  rata_ki3 NUMERIC(5,2),                              -- Khusus K13 (Pengetahuan), NULL di Kurmer
  rata_ki4 NUMERIC(5,2),                              -- Khusus K13 (Keterampilan), NULL di Kurmer
  
  -- Audit Jejak Data
  nama_di_legger_asli VARCHAR(150),
  sumber_file VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),

  -- Constraint Unik untuk Idempotensi
  CONSTRAINT uq_student_semester UNIQUE (student_id, tahun_ajaran, semester_kode)
);

CREATE INDEX IF NOT EXISTS idx_grades_student_id ON public.student_semester_grades(student_id);
CREATE INDEX IF NOT EXISTS idx_grades_nisn ON public.student_semester_grades(nisn);
CREATE INDEX IF NOT EXISTS idx_grades_kronologi ON public.student_semester_grades(student_id, tahun_ajaran, semester_kode);
```

### 2.2 Penanganan Perbedaan Kurikulum (K13 vs Kurikulum Merdeka)
1. **Daftar Meta Mata Pelajaran**:
   * Kode dan Label Mapel:
     - `qh`: Al-Qur'an Hadits
     - `aa`: Akidah Akhlak
     - `fik`: Fiqih
     - `ski`: Sejarah Kebudayaan Islam (SKI)
     - `pp`: Pendidikan Pancasila
     - `bindo`: Bahasa Indonesia
     - `ba`: Bahasa Arab
     - `mtk`: Matematika
     - `ipas`: IPAS (Kurikulum Merdeka)
     - `ipa`: IPA (K13)
     - `ips`: IPS (K13)
     - `pjok`: PJOK
     - `seni_sbdp`: Seni Budaya & Prakarya (SBdP / Seni)
     - `bing`: Bahasa Inggris
     - `aswaj`: Aswaja / Ke-NU-an
     - `b_jawa`: Bahasa Jawa
     - `btq`: Baca Tulis Al-Qur'an (BTQ)
2. **Penyajian Dinamis pada UI**:
   * Sistem tidak menampilkan kolom mapel statis yang penuh tanda minus/kosong.
   * Setiap semester hanya merender kolom mapel yang memiliki nilai (`value !== null && value !== undefined && value !== ''`).
   * Jika semester berstatus `K13`:
     - Muncul badge kurikulum: `K-13 (2013)`.
     - Ditampilkan rincian badge statistik: **Rata-Rata Pengetahuan (KI-3)** dan **Rata-Rata Keterampilan (KI-4)** di samping Rata-Rata Akhir.
   * Jika semester berstatus `Kurikulum Merdeka`:
     - Muncul badge kurikulum: `Kurikulum Merdeka`.
     - Nilai KI-3 & KI-4 disembunyikan secara bersih tanpa placeholder kosong.

### 2.3 Penanganan Kasus Khusus (Edge Cases)
1. **Kasus Siswa `SIS-219` (NEO RENDRA RAMADHAN)**:
   * Pada semester `2022/2023 Ganjil`: memiliki `jml_mapel = 0`, `total_nilai = 0.00`, dan `rata_rata_semester = NULL`.
   * **Penanganan Frontend**:
     - Cek kondisi: `if (record.jml_mapel === 0 || record.rata_rata_semester === null)`.
     - Tampilkan alert badge kuning/amber: `⚠️ Data Nilai Belum Tersedia (Siswa Baru / Riwayat Kosong)`.
     - Hindari rumus perhitungan rata-rata `total_nilai / jml_mapel` yang memicu error pembagian dengan nol (`0 / 0 = NaN`).
     - Pada grafik tren perkembangan nilai, titik semester ini dilewati (break line / null point) agar garis grafik tidak anjlok ke 0 secara keliru.
2. **Kasus Siswa Baru Kelas I.A dan I.B TP 2026/2027 (40 Siswa)**:
   * Siswa baru belum memiliki entri di `student_semester_grades`.
   * **Penanganan Frontend**:
     - Ketika profil siswa kelas 1 dipilih, halaman menampilkan komponen **Empty State Edukatif**:
       - Ilustrasi kalender akademik / buku catatan.
       - Judul: `Belum Ada Riwayat Nilai Semester Sebelumnya`.
       - Keterangan: `Siswa ini merupakan peserta didik baru Kelas I TP 2026/2027. Riwayat nilai rapor akan mulai tercatat setelah penilaian semester berjalan selesai.`.

---

## 3. Strategi Integrasi Data & Script Seeder Idempoten

### 3.1 Lokasi File Dataset
* Data sumber ditempatkan di dalam folder proyek:
  - `data/seed/students_aktif_2026_2027.csv`
  - `data/seed/student_semester_grades_aktif_2026_2027.csv`

### 3.2 Desain Script Seeder (`siakad-app/scripts/seed-riwayat-nilai.js`)
* **Arsitektur Idempoten**:
  - Menggunakan metode `upsert` dengan opsi:
    - Master siswa: `onConflict: 'student_id'` (atau `nisn`).
    - Riwayat nilai: `onConflict: 'student_id,tahun_ajaran,semester_kode'`.
  - Jika skrip dijalankan ulang (re-run), data diperbarui tanpa memicu duplikasi atau error integritas constraint.
* **Fitur Parsing & Sanitasi**:
  1. `parseString(val)`: Menjaga format string 10-digit pada `nisn` dan `student_id` tanpa konversi angka. **Kolom `nis` dari CSV dilewati/diabaikan.**
  2. `parseNumeric(val)`: Mengonversi nilai float bertanda koma/titik. Jika kosong string `""`, dikembalikan sebagai `null`.
  3. `parseInteger(val)`: Parsing integer aman untuk `jml_mapel`, `tingkat_kelas`, dan `semester_kode`.
  4. **Eksekusi Batch (Chunking)**:
     - 1.283 baris nilai dibagi menjadi batch berisi 100 baris per transaksi ke Supabase untuk mencegah timeout jaringan HTTP.
  5. **Integrasi Siswa Baru Kelas I**:
     - Skrip menyinkronkan 40 siswa kelas 1 dari `master_user` ke tabel `students` (dengan ID sintetis misal `SIS-NEW-001` atau kode teratur, `total_semester_tercatat = 0`, dan `rata_rata_kumulatif = null`) agar muncul di pencarian dengan tampilan empty state.

---

## 4. Rancang Bangun API & Server Action

### 4.1 Endpoint `GET /api/nilai-rapor/students`
* **Kegunaan**: Mengambil daftar ringkasan siswa untuk tabel utama (Guru/Admin/Kepala Madrasah/Wali Kelas).
* **Query Parameters**:
  - `kelas`: Filter rombel aktif (misal `II.A`, `III.B`, `Semua`).
  - `search`: Pencarian fuzzy berdasarkan **Nama Siswa atau NISN**.
  - `page` & `limit`: Paginasi data (default 50 baris per halaman).
* **Return**:
  ```json
  {
    "total": 272,
    "students": [
      {
        "student_id": "SIS-041",
        "nisn": "3193515969",
        "nama_siswa": "AISYAH JIHAN ZAHIRA",
        "jenis_kelamin": "P",
        "kelas_2026_2027": "II.A",
        "total_semester_tercatat": 2,
        "rata_rata_kumulatif": 86.41
      }
    ]
  }
  ```

### 4.2 Endpoint `GET /api/nilai-rapor/detail`
* **Kegunaan**: Mengambil data lengkap riwayat nilai per siswa untuk modal / halaman detail.
* **Query Parameters**:
  - `student_id` (misal `SIS-041`) atau `nisn` (misal `3193515969`).
* **Return**:
  - Objek profil `student`.
  - Array kronologis `grades` (diurutkan berdasarkan `tahun_ajaran ASC, semester_kode ASC`).
  - Dataset siap pakai untuk Chart.js (`labels` dan `data_rata_rata`).

### 4.3 Endpoint `GET /api/nilai-rapor/me` (Khusus Role Murid)
* **Kegunaan**: Mengambil otomatis data nilai milik murid yang sedang login.
* **Keamanan**: Memeriksa sesi Supabase Auth pengguna yang sedang aktif, memvalidasi bahwa `user.role === 'Murid'`, dan langsung mencocokkan `students.nisn = user.id_user`. Murid tidak dapat melihat data murid lain.

---

## 5. Rancang Bangun UI/UX Komponen & Navigasi

### 5.1 Penambahan Rute Halaman
* Dibuat rute baru: `siakad-app/src/app/dashboard/nilai-rapor/page.js`.
* Diintegrasikan komponen utama: `siakad-app/src/components/NilaiRaporPage.js`.

### 5.2 Integrasi Navigasi Menu
1. **Sidebar Desktop (`Sidebar.js`)**:
   * Ditambahkan menu **"Riwayat Nilai Rapor"** pada daftar `NAV_CONFIG`:
     - `Admin`
     - `Kepala Madrasah`
     - `Wali Kelas`
     - `Guru Mapel`
     - `Murid` (dengan label **"Nilai Rapor Saya"**)
   * Menggunakan icon SVG bertema transkrip akademik / dokumen nilai.
2. **Dashboard Quick Menu (`DashboardHome.js`)**:
   * Menambahkan pintasan menu "Nilai Rapor" pada `QUICK_MENU_CONFIG` untuk akses mobile cepat di beranda.

### 5.3 Komponen UI Halaman "Riwayat Nilai Rapor"

#### A. Mode Guru / Admin / Operator:
1. **Header Statistik**:
   - Total Siswa Aktif Terdata (232 siswa dengan riwayat + 40 siswa baru).
   - Rata-Rata Kumulatif Madrasah.
   - Total Catatan Semester (1.283).
2. **Filter & Search Bar Modern**:
   - Filter Tab / Dropdown Rombel 2026/2027: `Semua Kelas`, `I.A`, `I.B`, `II.A`, `II.B`, `III.A`, `III.B`, `IV.A`, `IV.B`, `V.A`, `V.B`, `VI.A`, `VI.B`.
   - Input Search cepat (pencarian instan **Nama Siswa atau NISN**).
3. **Tabel Master Siswa**:
   - Kolom: **No, NISN, Nama Siswa, L/P, Kelas Aktif, Semester Tercatat, Rata-Rata Kumulatif** (dengan badge warna), dan Tombol Aksi **"Lihat Riwayat"**.

#### B. Modal / Halaman Detail Siswa:
1. **Kartu Identitas Siswa**:
   - Foto profil / inisial nama.
   - **Nama Siswa, NISN, Jenis Kelamin**.
   - Kelas Aktif TP 2026/2027.
   - Badge Rata-Rata Kumulatif (Hijau Emerald untuk >= 85, Biru untuk >= 75, Kuning untuk < 75).
2. **Grafik Garis Tren Kronologis (Chart.js Line)**:
   - Sumbu X: Kronologi semester (misal: `"22/23 Ganjil"`, `"22/23 Genap"`, `"23/24 Ganjil"`, ..., `"25/26 Genap"`).
   - Sumbu Y: Rata-Rata Semester (skala 60 s.d. 100).
   - Smooth tension curve, titik koordinat interaktif dengan tooltip rincian kelas historis dan kurikulum.
3. **Tab / Kartu Rincian Per Semester**:
   - Pill selector semester (misal: `Kelas I.A (2022/2023 Ganjil)`, `Kelas I.A (2022/2023 Genap)`, dst.).
   - Header semester: Kelas Historis, Tahun Ajaran, Semester, Badge Kurikulum (`K13` / `Kurikulum Merdeka`).
   - Tabel Nilai Mapel: Hanya menampilkan mata pelajaran yang terisi pada semester tersebut.
   - Footer Ringkasan: Total Nilai, Jumlah Mapel, Rata-Rata Semester.
   - Khusus K13: Tampilkan badge `Rata-rata KI-3: XX.XX` dan `Rata-rata KI-4: YY.YY`.
   - Khusus Kasus SIS-219: Menampilkan badge informatif "Data Nilai Belum Tersedia" tanpa crash.
4. **Tombol Cetak / Ekspor Transkrip Nilai (Layout F4)**:
   - Format cetak profesional menggunakan standar kertas **F4 / Folio (21.5 cm x 33.0 cm)**:
     - Kop Surat Resmi: MI Miftahul Khoir 1.
     - Identitas Peserta Didik (**Nama, NISN, Rombel Aktif**).
     - Tabel Rekapitulasi Nilai Seluruh Semester secara ringkas dan teratur.
     - Rekap Rata-rata Kumulatif.
     - Kolom Tanda Tangan: Wali Kelas dan Kepala Madrasah.
     - Menggunakan stylesheet `@media print` yang mengabaikan sidebar dan elemen navigasi web.

#### C. Mode Siswa / Wali Murid:
* Tidak menampilkan tabel filter seluruh siswa.
* Langsung menampilkan Halaman Detail pribadi murid yang login (Grafik Tren + Riwayat Nilai Per Semester + opsi cetak sesuai konfirmasi poin #3).

---

## 6. Tahapan Pengerjaan Step-by-Step

| Tahap | Aktivitas Utama | Output / Deliverable |
|---|---|---|
| **Tahap 1** | **Persiapan & Skema Database** | File migrasi SQL (`create_students_and_grades_tables.sql`) dan pembuatan tabel `students` (tanpa `nis`) serta `student_semester_grades` di Supabase. |
| **Tahap 2** | **Script Seeder & Impor CSV** | Skrip `seed-riwayat-nilai.js` yang memproses 232 master siswa, 40 siswa baru kelas 1, dan 1.283 riwayat nilai semester secara idempoten. |
| **Tahap 3** | **API Route & Controller** | Endpoint Next.js App Router (`/api/nilai-rapor/students`, `/api/nilai-rapor/detail`, `/api/nilai-rapor/me`). |
| **Tahap 4** | **Pengembangan Komponen UI & Navigasi** | Komponen `NilaiRaporPage.js`, penambahan rute `/dashboard/nilai-rapor`, update `Sidebar.js` & `DashboardHome.js`. |
| **Tahap 5** | **Fitur Cetak Transkrip F4** | Komponen cetak transkrip nilai dengan layout cetak F4 terstandarisasi. |
| **Tahap 6** | **Verifikasi & Checklist Pengujian** | Pengujian menyeluruh terhadap seluruh siswa, edge cases, role permission, dan layouting cetak. |

---

## 7. Checklist Verifikasi & Kriteria Keberhasilan

- [ ] **Integritas NISN & Penghapusan `nis`**:
  - Tidak ada kolom `nis` pada skema database, API payload, maupun tampilan tabel/kartu/transkrip UI.
  - Seluruh 232 NISN 10-digit terpetakan akurat ke akun `master_user`.
- [ ] **Idempotensi Seeder**:
  - Skrip seeder dapat dieksekusi 2 kali atau lebih berturut-turut tanpa error `duplicate key` dan jumlah baris nilai tetap 1.283 catatan.
- [ ] **Validasi Edge Case SIS-219**:
  - Membuka siswa `SIS-219` (NEO RENDRA RAMADHAN) pada semester `2022/2023 Ganjil`.
  - Sistem menampilkan badge `"Data Nilai Belum Tersedia"`.
  - Tidak terjadi error pembagian dengan nol (`NaN`) atau error render UI.
- [ ] **Validasi Siswa Baru Kelas I**:
  - Memilih siswa kelas I.A / I.B menampilkan empty state edukatif yang ramah dan jelas.
- [ ] **Dinamika Mapel Kurikulum**:
  - Semester K13 menampilkan mapel `ipa` & `ips` jika ada, serta badge KI-3 dan KI-4.
  - Semester Kurikulum Merdeka menampilkan mapel `ipas`, tanpa kolom kosong untuk `ipa`, `ips`, KI-3, atau KI-4.
- [ ] **Uji Grafik Tren**:
  - Garis tren Chart.js terurut kronologis dari tahun ajaran tertua ke tahun ajaran terbaru.
- [ ] **Isolasi Role Pengguna**:
  - Login sebagai `Admin` / `Kepala Madrasah` / `Wali Kelas` / `Guru Mapel` sesuai kebijakan akses hasil konfirmasi.
  - Login sebagai `Murid`: langsung melihat riwayat nilainya sendiri tanpa opsi melihat siswa lain.
- [ ] **Hasil Cetak Transkrip F4**:
  - Tampilan preview cetak browser (`Ctrl+P`) pas dalam 1–2 lembar F4 yang rapi dengan kop madrasah dan blok tanda tangan.
