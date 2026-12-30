# PRD: code-flow untuk membaca kode orang lain

- **Status:** selesai dibangun. Abil minta jalan terus dengan rekomendasi, jadi approval gate dilewati.
- **Owner:** Abil
- **Tanggal:** 29 Desember 2026
- **Solusi teknis:** [rfc.md](rfc.md)

## Problem

Dev sering harus paham fungsi yang bukan tulisannya, misalnya saat review PR atau debug. Mereka membaca baris per baris sambil mengingat sendiri kapan fungsi itu return, melempar error, atau mengulang.

code-flow menggambar semua path itu, tapi versi awalnya belum bisa diandalkan di kode nyata:

- **Banyak fungsi tidak bisa digambar.** Dari 10.222 fungsi dengan branch yang disalin satu per satu lalu ditempel, 44% gagal. 31% berakhir dengan syntax error, umumnya method yang disalin tanpa class atau object-nya. 13% dijawab "No function found", umumnya callback dan fungsi yang ditulis sebagai `a.b = function`.
- **Bahasa yang umum dipakai ditolak.** TypeScript dan JSX berakhir dengan error, dan kalau satu file ditempel utuh, hanya fungsi pertamanya yang bisa digambar.
- **Sebagian path tidak benar.** `throw` di dalam `try` digambar berakhir padahal ditangkap `catch`, `switch` cuma satu kotak, dan `finally` dilewati.
- **Gambarnya sulit diikuti.** Di 36% graph ada edge yang lewat di belakang node lain, jadi edge dan labelnya tidak terlihat. Di 28% graph ada node duplikat: judul dan barisnya sama, padahal isinya berbeda.

Sumber angka: library JavaScript di `node_modules` project ini, 2.589 file, diukur 29 Desember 2026. Yang dihitung hanya fungsi yang punya `if`, loop, `try`, atau `switch`. File yang di-minify dan fungsi duplikat dilewati. Dua angka terakhir berasal dari sampel 1.796 fungsi yang bisa digambar versi awal. Ini kode library, jadi untuk kode aplikasi angkanya bisa berbeda.

Kenapa sekarang: repo-nya publik dan sebentar lagi diisi. Asumsi: hal pertama yang dilakukan pengunjung adalah menempel kodenya sendiri.

## User stories

1. Sebagai reviewer, saya menempel satu method TypeScript dari PR dan langsung melihat semua path-nya.
2. Sebagai dev yang debug file orang lain, saya menempel seluruh file lalu memilih fungsi yang saya cari.
3. Sebagai pembaca, saya bisa percaya gambarnya. Kalau sebuah path digambar berakhir, path itu memang berakhir.
4. Sebagai pembaca graph besar, saya bisa mengikuti satu path dari awal sampai akhir tanpa kehilangan edge-nya.

## Scope

- Menerima bentuk kode yang benar-benar disalin dev.
- Memilih fungsi mana yang digambar.
- Menggambar path dengan benar untuk `switch`, `throw`, `finally`, dan infinite loop.
- Graph besar tetap terbaca saat pertama dibuka.
- Edge, label, dan judul node yang bisa diikuti dengan mata.
- Menjelajahi graph dengan keyboard, inspector, dan minimap.

Dua butir terakhir ditambahkan saat pengerjaan, setelah versi pertama dicoba pada graph besar.

## Non-goals

- Label atau penjelasan dari AI, dan tombol Edit node.
- Export gambar, share link, atau editor extension.
- Bahasa selain JavaScript dan TypeScript.
- Menggambar ternary, `&&`, dan `||` sebagai branch.
- Potongan kode yang bukan fungsi utuh.

## Acceptance criteria

Kotak dicentang setelah diuji. Test plan-nya ada di [rfc.md](rfc.md#test-plan).

Input coverage:

- [x] **AC1.** Fungsi TypeScript, JSX, dan TSX bisa ditempel apa adanya, termasuk yang memakai decorator.
- [x] **AC2.** Method yang disalin sendirian dari class atau object bisa digambar, dan nomor barisnya cocok dengan kode yang ditempel.
- [x] **AC3.** Kalau kode berisi beberapa fungsi, semuanya bisa dipilih: fungsi biasa, method, callback, dan fungsi di dalam fungsi.
- [x] **AC4.** Kode yang punya syntax error atau tanpa fungsi menampilkan pesan yang jelas, dan graph sebelumnya tidak hilang.

Path correctness:

- [x] **AC5.** Tiap `case` punya path sendiri. `case` yang berbagi isi jadi satu path. Fallthrough dan `switch` tanpa `default` ikut tergambar.
- [x] **AC6.** `throw` di dalam `try` mengarah ke `catch`-nya. `throw` di dalam `catch` tidak kembali ke `catch` yang sama.
- [x] **AC7.** Semua exit path dari `try` melewati `finally`, termasuk `return`, `throw`, `break`, dan `continue`.
- [x] **AC8.** Infinite loop hanya punya exit path lewat `break`, `return`, atau `throw`.
- [x] **AC9.** `missing-return` tidak muncul di fungsi yang semua path-nya sudah mengembalikan nilai.
- [x] **AC10.** Tidak ada node yang mengambang. Setiap node bisa dicapai dari awal fungsi atau ditandai `unreachable`.

Usability:

- [x] **AC11.** Graph besar terbuka dari awal fungsi dengan ukuran yang terbaca, bukan mengecil sampai muat.
- [x] **AC12.** Function picker bisa dipakai dengan keyboard dan di ponsel.
- [x] **AC13.** Kode yang ditempel tidak keluar dari browser.
- [x] **AC14.** Tidak ada edge atau label yang tertutup node, dan edge yang kembali ke loop bisa dibedakan dari edge yang turun.
- [x] **AC15.** Judul node adalah kodenya sendiri, dan judul yang terpotong ditandai `…`.
- [x] **AC16.** Node bisa dibuka dengan keyboard, dan node yang dibuka dari inspector selalu terlihat di canvas.

## Result

Pengukuran yang sama diulang pada versi baru. 10.217 dari 10.222 fungsi tergambar. Lima sisanya potongan yang memakai `break` atau `yield` milik kode di luar potongan itu. Pada sampel 1.796 fungsi tadi tidak ada edge yang tertutup node, dan node duplikat tersisa di satu graph, dari baris yang memang berisi dua `return` yang sama.

## Constraints

- Kode kerja sering rahasia, jadi semuanya diproses di browser.
- Tidak menambah dependency.
- Tampilan mengikuti style yang sudah ada.

## Open questions

- Asumsi: kode yang dibaca target user banyak yang TypeScript. Ini belum diukur, karena kode uji di atas hanya library JavaScript.
- Tombol Edit node masih berupa placeholder. Belum diputuskan apakah tetap ada setelah repo dibuka.
- Repo belum punya file LICENSE. Tanpa itu, orang lain boleh membaca kodenya tapi tidak punya izin memakainya ulang.
