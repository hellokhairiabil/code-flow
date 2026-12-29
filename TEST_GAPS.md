# Celah tes

**Skor: 7 dari 10 sebelum, 10 dari 10 sesudah.** Tidak ada bug yang setara dengan kode aslinya, jadi pembaginya tetap 10.

Sepuluh bug sengaja ditanam satu per satu pada commit `f7700a9`, 30 Desember 2026 (WIB). Sebuah bug dihitung ketangkap kalau ada tes yang gagal karena perilakunya, bukan karena build atau setup. Semua bug tetap lolos build. Sebelum ada bug yang ditanam, 103 tes lolos dan tidak ada yang gagal.

## Yang paling berbahaya

Pengecekan API key di `aiLabeler.js` bisa terbalik tanpa satu tes pun gagal. Akibatnya setiap klik Visualize mengirim kode yang ditempel ke `api.anthropic.com`, dan layarnya terlihat normal. Padahal README dan PRD (AC13) menjanjikan kode tidak keluar dari browser, dan kode kerja sering rahasia. Sebelumnya ini hanya pernah dicek manual di browser.

## Semua bug

| # | Perilaku | Bug yang ditanam | Hasil | Tes baru |
| --- | --- | --- | --- | --- |
| 1 | Kode yang ditempel tidak keluar dari browser | Cek API key terbalik | **Lolos** | `CodePanel.test.jsx`: drawing pasted code sends nothing to the network |
| 2 | Cabang `if` mengarah ke tempat yang benar | Label `true` dan `false` tertukar | Ketangkap, 5 tes | |
| 3 | Error di dalam `catch` keluar dari `try` itu | Error kembali ke `catch` yang sama | Ketangkap, 3 tes | |
| 4 | `return` di dalam `try` lewat `finally` dulu | `finally` dilewati | Ketangkap, 3 tes | |
| 5 | Peringatan kalau ada jalur yang lupa `return` | Diam kalau hanya satu jalur yang lupa | Ketangkap, 1 tes | |
| 6 | Peringatan untuk `await` tanpa `catch` | Diam kalau `try` hanya punya `finally` | Ketangkap, 1 tes | |
| 7 | Nomor baris sama dengan kode yang ditempel | Method yang disalin dari class geser satu baris | Ketangkap, 2 tes | |
| 8 | Kode rusak memunculkan pesan error | Error ditelan dan diagram tetap digambar | Ketangkap, 2 tes | |
| 9 | Pemilih fungsi menggambar fungsi yang dipilih | Pilihan pertama dianggap kosong | **Lolos** | `CodePanel.test.jsx`: the picker draws the chosen function, also when that is the first one |
| 10 | Geseran jari di atas node menggeser kanvas | Node bisa diseret di layar sentuh | **Lolos** | `FlowCanvas.touch.test.jsx`: a swipe that starts on a node does not drag it on a touch screen |

## Yang dilihat pengguna saat bug lolos

Ketiganya dicoba di Chromium dengan aplikasi yang jalan:

- **Bug 1:** satu permintaan ke `https://api.anthropic.com/v1/messages` yang memuat kode dari editor. Permintaannya diblokir saat percobaan, jadi tidak ada yang benar-benar terkirim.
- **Bug 9:** setelah memilih fungsi kedua lalu kembali ke fungsi pertama, diagram dan pemilihnya tetap di fungsi kedua.
- **Bug 10:** di layar 390 px, geseran 120 px di atas node memindahkan node itu 173 px di diagram. Kanvasnya diam.

## Bukti tes baru

| Bug | Dengan bug | Tanpa bug |
| --- | --- | --- |
| 1 | Gagal: `Expected number of calls: 0, Received number of calls: 1` | Lolos |
| 9 | Gagal: `Expected: "first(a)", Received: "second(b)"` | Lolos |
| 10 | Gagal: `Expected: false, Received: true` | Lolos |

Setelah tes baru masuk, seluruh 109 tes lolos dan build berhasil. Tiga tes ditulis tangan. Tiga lagi muncul sendiri, karena `ownSource.test.js` menggambar setiap file di `src`.

## Catatan

- Ketiga celah ada di tampilan. Sebelumnya tidak ada tes yang menjalankan komponen, jadi `happy-dom` ditambahkan sebagai dependency khusus tes. Aplikasi yang di-deploy tidak ikut berubah.
- Bug 8 ketangkap lewat jalan memutar: tes yang gagal adalah tes untuk constructor dan private field yang disalin sendirian. Belum ada tes yang langsung memeriksa bahwa deklarasi ganda, seperti dua `let a`, memunculkan error.
- Bug 5 dan 6 masing-masing dijaga satu tes saja.
- Pilihan bug tidak sepenuhnya buta. `FlowCanvas.test.js`, `realRuns.test.js`, dan `ownSource.test.js` sudah pernah dibaca sebelum daftar dibuat. Tes lainnya belum.
- Tidak ditemukan kesalahan di kode asli, dan tidak ada kode aplikasi yang diubah.
