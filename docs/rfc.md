# RFC: code-flow untuk membaca kode orang lain

- **Status:** selesai dibangun. Abil minta Claude yang memutuskan (29 Desember 2026).
- **PRD:** [prd.md](prd.md)

## Desain solusi

**1. Membaca kode.** Kode dicoba apa adanya, lalu sebagai isi class, lalu sebagai isi object. Pembungkusnya menempati baris 0, jadi nomor baris tetap sama dengan kode yang ditempel. Tiap percobaan memakai TypeScript dan JSX sekaligus, lalu tanpa JSX karena cast `<T>value` bentrok dengan JSX. Error yang hanya berarti kode itu dicabut dari tempatnya diabaikan: `return` di luar fungsi, `super`, dan private field tanpa class-nya.

**2. Mencari fungsi.** `findFunctions` menelusuri seluruh AST dan mengembalikan semua fungsi beserta nama dan barisnya. Nama diambil dari tempat fungsi itu berada, misalnya `UserService.find`, `onClick`, atau `useEffect callback`. Arrow satu baris seperti `x => x + 1` tidak punya jalur, jadi hanya masuk daftar kalau tidak ada fungsi lain.

**3. Memilih fungsi.** Sebuah `<select>` muncul di bawah editor kalau ada lebih dari satu fungsi. Mengganti pilihan langsung menggambar ulang. Pilihan awalnya fungsi pertama yang dideklarasikan kode itu sendiri, bukan callback. Kalau kode diubah lalu digambar lagi, fungsi dengan nama yang sama tetap terpilih.

**4. Jalur keluar.** `break`, `continue`, `return`, dan `throw` memakai satu aturan: jalurnya berjalan ke luar sampai bertemu statement yang menanganinya. `catch` menghentikan `throw`, loop dan `switch` menghentikan `break`, dan `finally` menahan semuanya sampai isinya selesai.

**5. Tampilan awal.** Graph ditampilkan utuh kalau masih terbaca. Kalau tidak, tampilan mulai dari node pertama dengan ukuran yang terbaca, dan minimap menunjukkan sisanya.

**6. Tata letak dan garis.** Node disusun mengikuti sarang kodenya: cabang berdampingan, lalu kelanjutannya lurus di bawah. Isi loop berada di antara loop dan kode sesudahnya. Setiap garis punya kolom sendiri, jadi garis hanya menyatu kalau asal atau tujuannya sama. Semua garis yang kembali ke loop bergabung jadi satu garis ungu di sisi kiri dan berakhir dengan panah. Garis yang menuju `throw` atau membawa error digambar putus-putus. Node yang disorot atau dibuka menyala bersama garis dan tetangganya, sisanya meredup.

**7. Judul.** Judul node adalah kodenya sendiri dalam satu baris, sampai sebelum isi bloknya. Lebih dari 60 karakter dipotong dengan `…`.

**8. Menjelajahi graph.** Tab memindahkan fokus antar node, Enter atau Space membukanya. Kalau node yang dibuka berada di luar pandangan, kanvas bergeser ke sana.

## Stack

React, React Flow, `@babel/parser`, dan tes lewat `bun test`. Tata letak dihitung sendiri di `layoutFlow.js`, karena dagre tidak mengenal loop dan mencampur garis baliknya dengan isi loop.

## Constraints dan trade-off

| Pilihan | Alasan | Harga |
| --- | --- | --- |
| Pemilih berupa `<select>` bawaan browser | Keyboard, ponsel, dan pencarian dengan mengetik sudah jalan tanpa kode tambahan | Tidak bisa menampilkan susunan bersarang |
| Daftar fungsi dibuat saat Visualize, bukan saat mengetik | Tidak mem-parse ulang tiap ketikan | Daftar disembunyikan setelah kode diubah sampai digambar lagi |
| `finally` digambar sekali untuk semua jalur | Graph tetap ringkas | Jalur yang sudah return dan yang belum terlihat menyatu di `finally`. Inspector menjelaskan bedanya |
| Satu garis `error` dari node `try` mewakili semua isinya, kecuali `throw` yang punya garis sendiri | Hampir setiap baris bisa melempar error, jadi garis per baris akan memenuhi graph | Tidak terlihat baris mana yang gagal |
| Error yang lolos dari `catch` menuju `finally` hanya digambar kalau tidak ada jalur lain ke sana | Tanpa itu setiap `finally` mendapat garis error yang jarang berarti | Kemungkinan itu tidak terlihat di graph lainnya |
| Ternary, `&&`, dan `\|\|` tidak dipecah | Umumnya memilih nilai, bukan jalur | Cabang yang ditulis dengan `&&` tidak terlihat |
| Label ditaruh tepat di bawah percabangan, dan garis balik ke loop yang sama berbagi satu label | Label selalu dekat dengan node asalnya atau loop-nya, dan tidak pernah tertutup node | Di 2 dari 2.833 graph library masih ada label yang menindih label lain |

Tidak ada keputusan yang sulit dibatalkan. Semuanya berjalan di browser, tanpa data tersimpan dan tanpa layanan luar.

## Pertanyaan sulit

- **Apa pembungkus bisa membuat kode rusak terlihat benar?** Pembungkus hanya dicoba setelah kode asli gagal di-parse. Kalau semua percobaan gagal, pesan yang tampil berasal dari kode asli.
- **Kenapa tidak menggandakan `finally` per jalur supaya persis?** Itu lebih tepat, tapi pembaca akan melihat blok yang sama beberapa kali. Untuk memahami fungsi, satu blok lebih jelas.
- **Bagaimana memastikan graph tidak bohong?** Graph dicocokkan dengan jalannya kode. `realRuns.test.js` menulis 150 fungsi acak, menjalankannya berkali-kali, lalu membandingkan baris yang dilewati dengan jalur yang digambar. Pemeriksaannya dua arah: setiap langkah nyata harus punya jalur, dan setiap jalur harus pernah benar-benar terjadi. Peringatan `missing-return` ikut dicocokkan.

## Cara mengetes

| AC | Cara |
| --- | --- |
| AC1, AC2 | Tes otomatis untuk parser |
| AC3 | Tes otomatis untuk `findFunctions`, lalu semua pilihan dicoba di browser |
| AC4 | Browser: kode rusak, kode tanpa fungsi, dan editor kosong |
| AC5 sampai AC9 | Tes otomatis per aturan, ditambah perbandingan dengan jalannya kode |
| AC10 | Tes otomatis pada source project ini, ditambah 10.217 fungsi library |
| AC11 | Tes otomatis untuk tampilan awal, lalu dicek di browser |
| AC12 | Browser: keyboard dan layar 390 px |
| AC13 | Browser: catat semua permintaan ke luar. Yang keluar hanya permintaan font |
| AC14, AC15 | Tes otomatis untuk garis, label, dan judul, ditambah sampel fungsi library |
| AC16 | Tes otomatis untuk pergeseran kanvas, lalu dicoba di browser |

Tes otomatis jalan dengan `bun test`. Pemeriksaan browser dan pengukuran library memakai skrip sekali pakai yang tidak disimpan di repo. Yang tetap butuh mata manusia: apakah graph fungsi besar memang enak dibaca.

## Timeline

Selesai dalam satu hari, 29 Desember 2026:

1. Parser dan pemilih fungsi
2. Kebenaran jalur
3. Tampilan awal graph besar
4. Garis, judul, inspector, dan keyboard, setelah versi pertama dicoba pada graph besar
5. README, screenshot, dan draft commit
