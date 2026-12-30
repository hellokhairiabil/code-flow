# RFC: code-flow untuk membaca kode orang lain

- **Status:** selesai dibangun. Abil minta Claude yang memutuskan (29 Desember 2026).
- **PRD:** [prd.md](prd.md)

## Solution design

**1. Membaca kode.** Kode dicoba apa adanya, lalu sebagai isi class, lalu sebagai isi object. Wrapper-nya menempati baris 0, jadi nomor baris tetap sama dengan kode yang ditempel. Tiap percobaan memakai TypeScript dan JSX sekaligus, lalu tanpa JSX karena cast `<T>value` bentrok dengan JSX. Error yang hanya berarti kode itu dicabut dari tempatnya diabaikan: `return` di luar fungsi, `super`, dan private field tanpa class-nya.

**2. Mencari fungsi.** `findFunctions` menelusuri seluruh AST dan mengembalikan semua fungsi beserta nama dan barisnya. Nama diambil dari tempat fungsi itu berada, misalnya `UserService.find`, `onClick`, atau `useEffect callback`. Arrow satu baris seperti `x => x + 1` tidak punya path, jadi hanya masuk daftar kalau tidak ada fungsi lain.

**3. Memilih fungsi.** Sebuah `<select>` muncul di bawah editor kalau ada lebih dari satu fungsi. Mengganti pilihan langsung menggambar ulang. Pilihan awalnya fungsi pertama yang dideklarasikan kode itu sendiri, bukan callback. Kalau kode diubah lalu digambar lagi, fungsi dengan nama yang sama tetap terpilih.

**4. Exit path.** `break`, `continue`, `return`, dan `throw` memakai satu aturan: path-nya berjalan ke luar sampai bertemu statement yang menanganinya. `catch` menghentikan `throw`, loop dan `switch` menghentikan `break`, dan `finally` menahan semuanya sampai isinya selesai.

**5. Initial view.** Graph ditampilkan utuh kalau masih terbaca. Kalau tidak, tampilan mulai dari node pertama dengan ukuran yang terbaca, dan minimap menunjukkan sisanya.

**6. Layout dan edge.** Node disusun mengikuti nesting kodenya: branch berdampingan, lalu kelanjutannya lurus di bawah. Isi loop berada di antara loop dan kode sesudahnya. Setiap edge punya kolom sendiri, jadi edge hanya menyatu kalau asal atau tujuannya sama. Semua edge yang kembali ke loop bergabung jadi satu edge ungu di sisi kiri dan berakhir dengan panah. Edge yang menuju `throw` atau membawa error digambar putus-putus. Node yang di-hover atau dibuka menyala bersama edge dan tetangganya, sisanya meredup.

**7. Judul.** Judul node adalah kodenya sendiri dalam satu baris, sampai sebelum isi bloknya. Lebih dari 60 karakter dipotong dengan `…`.

**8. Menjelajahi graph.** Tab memindahkan fokus antar node, Enter atau Space membukanya. Kalau node yang dibuka berada di luar pandangan, canvas bergeser ke sana.

## Stack

React, React Flow, `@babel/parser`, dan test lewat `bun test`. Layout dihitung sendiri di `layoutFlow.js`, karena dagre tidak mengenal loop dan mencampur back edge-nya dengan isi loop.

## Constraints dan trade-off

| Keputusan | Alasan | Trade-off |
| --- | --- | --- |
| Picker berupa `<select>` native browser | Keyboard, ponsel, dan pencarian dengan mengetik sudah jalan tanpa kode tambahan | Tidak bisa menampilkan struktur nested |
| Daftar fungsi dibuat saat Visualize, bukan saat mengetik | Tidak mem-parse ulang tiap ketikan | Daftar disembunyikan setelah kode diubah sampai digambar lagi |
| `finally` digambar sekali untuk semua path | Graph tetap ringkas | Path yang sudah return dan yang belum terlihat menyatu di `finally`. Inspector menjelaskan bedanya |
| Satu edge `error` dari node `try` mewakili semua isinya, kecuali `throw` yang punya edge sendiri | Hampir setiap baris bisa melempar error, jadi edge per baris akan memenuhi graph | Tidak terlihat baris mana yang gagal |
| Error yang lolos dari `catch` menuju `finally` hanya digambar kalau tidak ada path lain ke sana | Tanpa itu setiap `finally` mendapat error edge yang jarang berarti | Kemungkinan itu tidak terlihat di graph lainnya |
| Ternary, `&&`, dan `\|\|` tidak dipecah | Umumnya memilih nilai, bukan path | Branch yang ditulis dengan `&&` tidak terlihat |
| Label ditaruh tepat di bawah branch, dan back edge ke loop yang sama berbagi satu label | Label selalu dekat dengan node asalnya atau loop-nya, dan tidak pernah tertutup node | Di 2 dari 2.833 graph library masih ada label yang menindih label lain |

Tidak ada keputusan yang sulit dibatalkan. Semuanya berjalan di browser, tanpa data tersimpan dan tanpa external service.

## Pertanyaan sulit

- **Apa wrapper bisa membuat kode rusak terlihat benar?** Wrapper hanya dicoba setelah kode asli gagal di-parse. Kalau semua percobaan gagal, pesan yang tampil berasal dari kode asli.
- **Kenapa tidak menggandakan `finally` per path supaya persis?** Itu lebih tepat, tapi pembaca akan melihat blok yang sama beberapa kali. Untuk memahami fungsi, satu blok lebih jelas.
- **Bagaimana memastikan graph tidak bohong?** Graph dicocokkan dengan jalannya kode. `realRuns.test.js` menulis 150 fungsi acak, menjalankannya berkali-kali, lalu membandingkan baris yang dilewati dengan path yang digambar. Pemeriksaannya dua arah: setiap langkah nyata harus punya path, dan setiap path harus pernah benar-benar terjadi. Warning `missing-return` ikut dicocokkan.

## Test plan

| AC | Metode |
| --- | --- |
| AC1, AC2 | Automated test untuk parser |
| AC3 | Automated test untuk `findFunctions`, lalu semua pilihan dicoba di browser |
| AC4 | Browser: kode rusak, kode tanpa fungsi, dan editor kosong |
| AC5 sampai AC9 | Automated test per aturan, ditambah perbandingan dengan jalannya kode |
| AC10 | Automated test pada source project ini, ditambah 10.217 fungsi library |
| AC11 | Automated test untuk initial view, lalu dicek di browser |
| AC12 | Browser: keyboard dan layar 390 px |
| AC13 | Browser: catat semua request ke luar. Yang keluar hanya request font |
| AC14, AC15 | Automated test untuk edge, label, dan judul, ditambah sampel fungsi library |
| AC16 | Automated test untuk pergeseran canvas, lalu dicoba di browser |

Automated test jalan dengan `bun test`. Browser check dan pengukuran library memakai throwaway script yang tidak disimpan di repo. Yang tetap butuh mata manusia: apakah graph fungsi besar memang enak dibaca.

## Timeline

Selesai dalam satu hari, 29 Desember 2026:

1. Parser dan function picker
2. Path correctness
3. Initial view graph besar
4. Edge, judul, inspector, dan keyboard, setelah versi pertama dicoba pada graph besar
5. README, screenshot, dan draft commit
