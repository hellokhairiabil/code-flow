# PRD: code-flow untuk membaca kode orang lain

- **Status:** selesai dibangun. Abil minta jalan terus dengan rekomendasi, jadi gerbang persetujuan dilewati.
- **Owner:** Abil
- **Tanggal:** 29 Desember 2026
- **Solusi teknis:** [rfc.md](rfc.md)

## Problem

Dev sering harus paham fungsi yang bukan tulisannya, misalnya saat review PR atau debug. Mereka membaca baris per baris sambil mengingat sendiri kapan fungsi itu return, melempar error, atau mengulang.

code-flow menggambar jalur-jalur itu, tapi versi awalnya belum bisa diandalkan di kode nyata:

- **Banyak fungsi tidak bisa digambar.** Dari 10.222 fungsi bercabang yang disalin satu per satu lalu ditempel, 44% gagal. 31% berakhir dengan error sintaks, umumnya method yang disalin tanpa class atau object-nya. 13% dijawab "No function found", umumnya callback dan fungsi yang ditulis sebagai `a.b = function`.
- **Bahasa yang umum dipakai ditolak.** TypeScript dan JSX berakhir dengan error, dan kalau satu file ditempel utuh, hanya fungsi pertamanya yang bisa digambar.
- **Sebagian jalur tidak benar.** `throw` di dalam `try` digambar berakhir padahal ditangkap `catch`, `switch` cuma satu kotak, dan `finally` dilewati.
- **Gambarnya sulit diikuti.** Di 36% graph ada garis yang lewat di belakang node lain, jadi garis dan labelnya tidak terlihat. Di 28% graph ada node kembar: judul dan barisnya sama, padahal isinya berbeda.

Sumber angka: library JavaScript di `node_modules` project ini, 2.589 file, diukur 29 Desember 2026. Yang dihitung hanya fungsi yang punya `if`, loop, `try`, atau `switch`. File yang di-minify dan fungsi kembar dilewati. Dua angka terakhir berasal dari sampel 1.796 fungsi yang bisa digambar versi awal. Ini kode library, jadi untuk kode aplikasi angkanya bisa berbeda.

Kenapa sekarang: repo-nya publik dan sebentar lagi diisi. Asumsi: hal pertama yang dilakukan pengunjung adalah menempel kodenya sendiri.

## User stories

1. Sebagai reviewer, saya menempel satu method TypeScript dari PR dan langsung melihat semua jalurnya.
2. Sebagai dev yang debug file orang lain, saya menempel seluruh file lalu memilih fungsi yang saya cari.
3. Sebagai pembaca, saya bisa percaya gambarnya. Kalau sebuah jalur digambar berakhir, jalur itu memang berakhir.
4. Sebagai pembaca graph besar, saya bisa mengikuti satu jalur dari awal sampai akhir tanpa kehilangan garisnya.

## Scope

- Menerima bentuk kode yang benar-benar disalin dev.
- Memilih fungsi mana yang digambar.
- Menggambar jalur dengan benar untuk `switch`, `throw`, `finally`, dan loop tanpa akhir.
- Graph besar tetap terbaca saat pertama dibuka.
- Garis, label, dan judul node yang bisa diikuti dengan mata.
- Menjelajahi graph dengan keyboard, inspector, dan minimap.

Dua butir terakhir ditambahkan saat pengerjaan, setelah versi pertama dicoba pada graph besar.

## Non-goals

- Label atau penjelasan dari AI, dan tombol Edit node.
- Ekspor gambar, link berbagi, atau ekstensi editor.
- Bahasa selain JavaScript dan TypeScript.
- Menggambar ternary, `&&`, dan `||` sebagai cabang.
- Potongan kode yang bukan fungsi utuh.

## Acceptance criteria

Kotak dicentang setelah diuji. Cara mengujinya ada di [rfc.md](rfc.md#cara-mengetes).

Jangkauan:

- [x] **AC1.** Fungsi TypeScript, JSX, dan TSX bisa ditempel apa adanya, termasuk yang memakai decorator.
- [x] **AC2.** Method yang disalin sendirian dari class atau object bisa digambar, dan nomor barisnya cocok dengan kode yang ditempel.
- [x] **AC3.** Kalau kode berisi beberapa fungsi, semuanya bisa dipilih: fungsi biasa, method, callback, dan fungsi di dalam fungsi.
- [x] **AC4.** Kode yang salah sintaks atau tanpa fungsi menampilkan pesan yang jelas, dan graph sebelumnya tidak hilang.

Kebenaran jalur:

- [x] **AC5.** Tiap `case` punya jalur sendiri. `case` yang berbagi isi jadi satu jalur. Fallthrough dan `switch` tanpa `default` ikut tergambar.
- [x] **AC6.** `throw` di dalam `try` mengarah ke `catch`-nya. `throw` di dalam `catch` tidak kembali ke `catch` yang sama.
- [x] **AC7.** Semua jalan keluar dari `try` melewati `finally`, termasuk `return`, `throw`, `break`, dan `continue`.
- [x] **AC8.** Loop tanpa akhir hanya punya jalan keluar lewat `break`, `return`, atau `throw`.
- [x] **AC9.** `missing-return` tidak muncul di fungsi yang semua jalurnya sudah mengembalikan nilai.
- [x] **AC10.** Tidak ada node yang mengambang. Setiap node bisa dicapai dari awal fungsi atau ditandai `unreachable`.

Pemakaian:

- [x] **AC11.** Graph besar terbuka dari awal fungsi dengan ukuran yang terbaca, bukan mengecil sampai muat.
- [x] **AC12.** Pemilih fungsi bisa dipakai dengan keyboard dan di ponsel.
- [x] **AC13.** Kode yang ditempel tidak keluar dari browser.
- [x] **AC14.** Tidak ada garis atau label yang tertutup node, dan garis yang kembali ke loop bisa dibedakan dari garis yang turun.
- [x] **AC15.** Judul node adalah kodenya sendiri, dan judul yang terpotong ditandai `…`.
- [x] **AC16.** Node bisa dibuka dengan keyboard, dan node yang dibuka dari inspector selalu terlihat di kanvas.

## Hasil

Pengukuran yang sama diulang pada versi baru. 10.217 dari 10.222 fungsi tergambar. Lima sisanya potongan yang memakai `break` atau `yield` milik kode di luar potongan itu. Pada sampel 1.796 fungsi tadi tidak ada garis yang tertutup node, dan node kembar tersisa di satu graph, dari baris yang memang berisi dua `return` yang sama.

## Constraints

- Kode kerja sering rahasia, jadi semuanya diproses di browser.
- Tidak menambah dependency.
- Tampilan mengikuti gaya yang sudah ada.

## Open questions

- Asumsi: kode yang dibaca dev sasaran banyak yang TypeScript. Ini belum diukur, karena kode uji di atas hanya library JavaScript.
- Tombol Edit node masih berupa placeholder. Belum diputuskan apakah tetap ada setelah repo dibuka.
- Repo belum punya file LICENSE. Tanpa itu, orang lain boleh membaca kodenya tapi tidak punya izin memakainya ulang.
