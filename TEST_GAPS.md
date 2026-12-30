# Test gaps

**Skor: 7 dari 10 sebelum, 10 dari 10 sesudah.** Tidak ada bug yang setara dengan kode aslinya, jadi pembaginya tetap 10.

Sepuluh bug sengaja ditanam satu per satu pada commit `f7700a9`, 30 Desember 2026 (WIB). Sebuah bug dihitung ketangkap kalau ada test yang gagal karena behavior-nya, bukan karena build atau setup. Semua bug tetap lolos build. Sebelum ada bug yang ditanam, 103 test lolos dan tidak ada yang gagal.

## Yang paling berbahaya

API key check di `aiLabeler.js` bisa terbalik tanpa satu test pun gagal. Akibatnya setiap klik Visualize mengirim kode yang ditempel ke `api.anthropic.com`, dan layarnya terlihat normal. Padahal README dan PRD (AC13) menjanjikan kode tidak keluar dari browser, dan kode kerja sering rahasia. Sebelumnya ini hanya pernah dicek manual di browser.

## Semua bug

| # | Behavior | Bug yang ditanam | Hasil | Test baru |
| --- | --- | --- | --- | --- |
| 1 | Kode yang ditempel tidak keluar dari browser | API key check terbalik | **Lolos** | `CodePanel.test.jsx`: drawing pasted code sends nothing to the network |
| 2 | Branch `if` mengarah ke tempat yang benar | Label `true` dan `false` tertukar | Ketangkap, 5 test | |
| 3 | Error di dalam `catch` keluar dari `try` itu | Error kembali ke `catch` yang sama | Ketangkap, 3 test | |
| 4 | `return` di dalam `try` lewat `finally` dulu | `finally` dilewati | Ketangkap, 3 test | |
| 5 | Warning kalau ada path yang lupa `return` | Diam kalau hanya satu path yang lupa | Ketangkap, 1 test | |
| 6 | Warning untuk `await` tanpa `catch` | Diam kalau `try` hanya punya `finally` | Ketangkap, 1 test | |
| 7 | Nomor baris sama dengan kode yang ditempel | Method yang disalin dari class geser satu baris | Ketangkap, 2 test | |
| 8 | Kode invalid memunculkan pesan error | Error ditelan dan diagram tetap digambar | Ketangkap, 2 test | |
| 9 | Function picker menggambar fungsi yang dipilih | Pilihan pertama dianggap kosong | **Lolos** | `CodePanel.test.jsx`: the picker draws the chosen function, also when that is the first one |
| 10 | Swipe di atas node menggerakkan canvas | Node bisa di-drag di touch screen | **Lolos** | `FlowCanvas.touch.test.jsx`: a swipe that starts on a node does not drag it on a touch screen |

## Yang dilihat user saat bug lolos

Ketiganya dicoba di Chromium dengan aplikasi yang jalan:

- **Bug 1:** satu request ke `https://api.anthropic.com/v1/messages` yang memuat kode dari editor. Request-nya diblokir saat percobaan, jadi tidak ada yang benar-benar terkirim.
- **Bug 9:** setelah memilih fungsi kedua lalu kembali ke fungsi pertama, diagram dan picker-nya tetap di fungsi kedua.
- **Bug 10:** di layar 390 px, swipe 120 px di atas node memindahkan node itu 173 px di diagram. Canvas-nya diam.

## Bukti test baru

| Bug | Dengan bug | Tanpa bug |
| --- | --- | --- |
| 1 | Gagal: `Expected number of calls: 0, Received number of calls: 1` | Lolos |
| 9 | Gagal: `Expected: "first(a)", Received: "second(b)"` | Lolos |
| 10 | Gagal: `Expected: false, Received: true` | Lolos |

Setelah test baru masuk, seluruh 109 test lolos dan build berhasil. Tiga test ditulis tangan. Tiga lagi muncul sendiri, karena `ownSource.test.js` menggambar setiap file di `src`.

## Catatan

- Ketiga gap ada di UI. Sebelumnya tidak ada test yang menjalankan komponen, jadi `happy-dom` ditambahkan sebagai dependency khusus test. Aplikasi yang di-deploy tidak ikut berubah.
- Bug 8 ketangkap lewat jalan memutar: test yang gagal adalah test untuk constructor dan private field yang disalin sendirian. Belum ada test yang langsung memeriksa bahwa duplicate declaration, seperti dua `let a`, memunculkan error.
- Bug 5 dan 6 masing-masing dijaga satu test saja.
- Pilihan bug tidak sepenuhnya buta. `FlowCanvas.test.js`, `realRuns.test.js`, dan `ownSource.test.js` sudah pernah dibaca sebelum daftar dibuat. Test lainnya belum.
- Tidak ditemukan kesalahan di kode asli, dan tidak ada kode aplikasi yang diubah.
