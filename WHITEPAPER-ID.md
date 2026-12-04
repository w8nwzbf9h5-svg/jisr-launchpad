# Landing Pad: Buku Putih

Versi 0.1 · 22 November 2026 · Tahap jaringan uji

Landing Pad adalah platform peluncuran meme coin. Setiap koin di sini memiliki harga dasar yang dijamin oleh dana dalam kontrak yang tidak bisa ditarik oleh siapa pun. Dokumen ini menjelaskan cara kerjanya, apa yang dilindunginya, apa yang tidak dilindunginya, dan apa yang sudah dibangun saat ini.

## 1. Masalahnya

Sebagian besar peluncuran meme coin berakhir dengan cara yang sama. Pembeli awal dan pembuat koin memegang koin yang hampir tidak ada biayanya, lalu menjualnya kepada pembeli yang datang belakangan. Pada kurva bonding klasik, dana di pool hanya sebagian kecil dari nilai pasar, sehingga tidak ada yang menopang harga ketika penjualan dimulai. Perlindungan yang lazim (penguncian, pelepasan bertahap, pajak jual) bergantung pada janji seseorang atau pada aturan yang bisa diubah.

Landing Pad menghapus koin murah di awal dan menaruh dana nyata di bawah setiap koin.

## 2. Cara kerja sebuah koin

Semua koin yang diluncurkan di Landing Pad memiliki ketentuan yang sama. Pembuat hanya memilih nama, simbol, gambar, deskripsi, dan tautan.

| Ketentuan | Nilai |
|---|---|
| Total pasokan | 1,000,000,000 koin, dibuat satu kali |
| Penjualan | 800,000,000 koin pertama dengan satu harga tetap |
| Harga jual (cadangan dolar) | $0.0001 per koin, kapitalisasi pasar $100,000 |
| Di atas harga dasar | 200,000,000 koin terakhir, dengan harga pada kurva yang naik |
| Biaya transaksi | 1.25% dari setiap pembelian dan setiap penjualan |
| Batas dompet | 2.5% dari pasokan (25,000,000 koin) per dompet |
| Koin yang diberikan kepada pembuat | Tidak ada |

### 2.1 Satu harga untuk semua

800 juta koin pertama dijual dengan harga yang sama kepada semua orang, termasuk pembuatnya. Tidak ada putaran awal yang murah, jadi tidak ada orang yang memegang koin dengan biaya lebih rendah daripada milik Anda.

### 2.2 Harga dasar yang dijamin

Setiap koin yang keluar dari pasar menyetor satu harga dasar ke **cadangan harga dasar** koin tersebut. Karena itu cadangan selalu cukup untuk membeli kembali semua koin yang beredar pada harga dasar. Setiap pemegang dapat menjual kembali ke pasar kapan saja dan menerima harga dasar dikurangi biaya 1.25%.

Contoh dengan cadangan dolar:

| Langkah | Jumlah |
|---|---|
| Anda membayar | $1,000.00 |
| Biaya pembelian (1.25%) | $12.50 |
| Koin yang Anda terima | 9,875,000 |
| Anda menjual semuanya pada harga dasar | $987.50 sebelum biaya |
| Biaya penjualan (1.25%) | $12.34 |
| Anda menerima | $975.16 |

Membeli lalu menjual pada harga dasar memakan biaya 2.48%. Itulah kerugian terbesar yang bisa dialami pembeli pada harga dasar akibat mekanisme itu sendiri. Risiko pada bagian 6 adalah hal terpisah.

### 2.3 Kelulusan dan harga dasar yang naik

Ketika 800 juta koin penjualan sudah terjual semua, koin tersebut telah **lulus**. Sejak saat itu, 0.45% dari setiap transaksi yang tetap berada di cadangan membuat cadangan lebih besar daripada yang dibutuhkan, dan harga dasar dinaikkan agar sesuai:

> harga dasar = cadangan harga dasar ÷ yang lebih besar antara (koin beredar, 800,000,000)

Harga dasar tidak pernah diturunkan. Saat kelulusan, cadangan berisi sekitar $80,365 untuk koin senilai $100,000, sehingga harga dasar dimulai sekitar 0.46% di atas harga jual dan naik seiring volume transaksi.

### 2.4 Di atas harga dasar

200 juta koin terakhir berharga sebesar harga dasar ditambah premi yang membesar seiring koin-koin itu terjual. Premi disimpan di **cadangan premi** yang terpisah dan dikembalikan ketika koin dijual kembali di sepanjang garis yang sama.

| Koin kurva yang terjual | Harga koin berikutnya | Nilai pasar pada harga itu |
|---|---|---|
| 0 | $0.0001 | $100,000 |
| 100,000,000 | sekitar $0.0004 | sekitar $400,000 |
| 150,000,000 | sekitar $0.0016 | sekitar $1,600,000 |
| 190,000,000 (akhir kurva) | sekitar $0.04 | sekitar $40,000,000 |

Harga dasar hanya menjamin harga dasar. Pembeli yang membayar premi di atas harga dasar bisa kehilangan premi itu jika orang lain menjual lebih dulu.

### 2.5 Ke mana 1.25% itu pergi

| Bagian | Tujuan | Kegunaan |
|---|---|---|
| 0.30% | Pembuat koin | Dibayarkan hanya ketika koin diperdagangkan |
| 0.45% | Cadangan harga dasar koin | Menaikkan harga dasar bagi semua pemegang setelah kelulusan |
| 0.50% | Dompet platform | Menjalankan platform |

### 2.6 Batas dompet

Tidak ada dompet yang boleh memegang lebih dari 2.5% pasokan sebuah koin. Ini berlaku untuk semua dompet, termasuk dompet pembuat. Batas ini membatasi jumlah yang bisa dijual satu alamat sekaligus. Batas ini tidak bisa mencegah satu orang memakai beberapa dompet: blockchain tidak tahu bahwa dua alamat dimiliki orang yang sama.

### 2.7 Di jaringan uji: tiga rencana

Rencana 1 adalah koin yang dijelaskan di atas. Dua perubahan berjalan hanya di jaringan uji (Sepolia dan Solana devnet), dengan uang uji yang tidak bernilai, agar siapa pun bisa mencobanya dan memberi suara. Tidak satu pun berjalan di jaringan sungguhan.

**Rencana 2: perlindungan opsional.** Sebelum pembelian di atas penjualan, pembeli boleh menyisihkan 0%, 30%, 50%, atau 70% uangnya atas namanya sendiri. Bagian itu tidak membeli koin dan tidak menggerakkan harga. Saat menjual, bagian itu kembali tanpa biaya, sebanding dengan koin yang dijual, dan dompet yang sudah menjual semuanya dapat mengambil sisanya. Pembelian terlindungi tidak punya batas dompet; pembelian lain tetap dibatasi 2,5%. Perlindungan mengurangi kerugian pembeli yang menjual terakhir. Tidak menghapusnya.

**Rencana 3: kurva dua fase.** Pada fase pertama, 100 juta koin kurva pertama naik cepat, sampai nilai pasar sekitar 100 juta dolar. Pada fase kedua, 100 juta koin terakhir diperdagangkan seperti pool produk-konstan dengan kedalaman awal sekitar 10 juta dolar, sehingga harga bergerak pelan, sampai sekitar 112 miliar dolar saat 197 juta koin kurva terjual.

| Nilai pasar | Koin kurva terjual | Uang yang masuk, kira-kira |
|---|---|---|
| 100 juta $ | 100 juta | 0,4 juta $ |
| 1 miliar $ | 168 juta | 22 juta $ |
| 10 miliar $ | 190 juta | 90 juta $ |
| 100 miliar $ | 196,8 juta | 307 juta $ |

Pada fase kedua, menggerakkan harga 1% butuh sekitar 50.000 $ pembelian di 100 juta dan sekitar 160.000 $ di 1 miliar, dan penjualan menurunkannya sama pelannya. Di bawah 100 juta, kurva naik lebih cepat daripada rencana 1. Di setiap rencana, pembeli yang membayar di atas lantai dan menjual setelah orang lain bisa kehilangan apa yang dibayar di atas lantai; lantai hanya menutup harga lantai.

## 3. Siapa mengendalikan apa

| Hal | Siapa yang bisa memindahkan dananya atau mengubahnya |
|---|---|
| Cadangan sebuah koin | Tidak ada. Dana hanya keluar kepada penjual sesuai rumus, kepada pembuat sebagai biaya 0.30%, atau ke dompet platform sebagai biaya 0.50% |
| Sebuah koin | Hanya para pemegangnya. Tidak ada pencetakan baru, tidak ada jeda, tidak ada daftar hitam, tidak ada biaya di atas 2% |
| Dompet platform | Tim platform. Dompet ini menerima biaya 0.50% |
| Pemilik pabrik (factory) | Dapat mengganti dompet platform dan menetapkan biaya trading serta pembagiannya, tidak pernah di atas 2% total, termasuk promosi hingga 90 hari. Tidak ada yang lain: tanpa jeda, tanpa pembekuan, tanpa akses ke cadangan. Perbaikan keamanan dirilis sebagai versi baru |

Kontrak koin dan kontrak pasar tidak memiliki pemilik, tidak bisa ditingkatkan, tidak bisa dijeda, dan tidak punya fungsi penarikan. Pembuat tidak memiliki hak khusus setelah peluncuran. Rangkaian pengujian mengunci daftar lengkap fungsi yang bisa mengubah keadaan, sehingga menambahkan fungsi admin akan menggagalkan proses build.

Harga dari rancangan ini: jika ditemukan bug setelah peluncuran, tidak ada yang bisa menjeda atau memperbaiki pasar yang sedang berjalan.

**Aturan melawan serangan sandwich.** Sandwich adalah bot yang membeli tepat sebelum seorang trader lalu menjual tepat sesudahnya, dan mengambil selisihnya. Versi uji terbaru menolak bentuk cepatnya. Di jaringan EVM, sebuah dompet tidak dapat menjual atau mengirim koin di blok yang sama saat koin itu dibeli (factory `0x457E3C01DDD350600015CA1c8481631dFDffe4Ac` di Sepolia). Di Solana, koin harus disimpan selama 10 slot, sekitar 4 detik, sebelum dapat dijual atau dikirim; transfer hook Token-2022 memeriksanya di setiap transfer antardompet. Uji serangan 718 transaksi di Solana devnet tidak melanggar satu pun dari kedua aturan itu. Sandwich yang lebih lambat, yang menunggu masa simpan berakhir, masih bisa untung dari trader yang mengizinkan slippage harga yang lebar. Menghapusnya sepenuhnya memerlukan penyelesaian per batch, dan itulah yang dilakukan PoEF (bagian 7).

## 4. Untuk pembuat koin

- Peluncuran memerlukan satu transaksi jaringan. Tidak ada biaya listing.
- Pembuat tidak menerima koin. Untuk memegang koin, pembuat membeli pada harga jual seperti orang lain, dalam batas 2.5% yang sama; dengan pembelian terlindungi (rencana 2) dompet pembuat berhenti di 5%.
- Pembuat memperoleh 0.30% dari setiap transaksi koinnya, dibayarkan otomatis ke dompetnya seiring koin diperdagangkan.
- Aturan peluncuran untuk dompet pembuat sendiri, ditegakkan oleh kontrak: tidak menjual apa pun selama 30 hari setelah peluncuran; sesudah itu 3% dari koin yang dibelinya terbuka setiap hari (99% pada hari ke-63, semuanya pada hari ke-64); dan tidak dapat memindahkan koin ke dompet lain sebelum hari ke-64. Aturan ini mengikat satu dompet. Pembuat yang membeli lewat dompet lain tidak dihentikan olehnya; laporan 100 pembeli pertama di halaman setiap koin menunjukkan dompet yang terkait dengan pembuat.

## 5. Jaringan dan mata uang cadangan

- **Jaringan.** Kontrak berjalan di jaringan EVM mana pun: Ethereum, BNB Chain, Base, Arbitrum, Optimism, Polygon, Avalanche, Robinhood Chain, dan lainnya. Sebuah koin berada di jaringan tempat koin itu diluncurkan.
- **Mata uang cadangan.** Setiap pemasangan platform menghargai dan menjamin koin-koinnya dengan satu token: stablecoin dolar (USDT atau USDC), atau token standar lain seperti saham yang ditokenisasi. Dengan saham yang ditokenisasi, harga dasar berupa sejumlah saham, sehingga nilai dolarnya bergerak mengikuti saham itu.
- **Membayar dengan mata uang asli jaringan.** Jika router pertukaran terhubung, pembeli dapat membayar dan dibayar dalam ETH atau BNB. Pembayaran dikonversi saat masuk dan keluar; cadangan hanya memegang token cadangan.
- **Menerima di jaringan lain.** Pada platform yang dijamin dengan USDC, penjual dapat menjual di jaringan koin dan menerima dolarnya di jaringan lain. Transfer berjalan melalui jembatan USDC milik Circle sendiri (CCTP), dan platform tidak menahan apa pun di tengah jalan. Circle mengambil biayanya sendiri dari jumlah tersebut. Fitur ini tidak tersedia pada platform yang dijamin dengan USDT atau saham yang ditokenisasi, juga tidak di BNB Chain dan Robinhood Chain, yang tidak dilayani jembatan Circle.

## 6. Risiko

Baca bagian ini sebelum menggunakan platform dengan apa pun yang bernilai.

- **Belum diaudit.** Kontrak telah lulus pengujiannya sendiri, termasuk perdagangan acak dan simulasi serangan. Kontrak belum ditinjau oleh auditor keamanan independen. Bug bisa menyebabkan hilangnya dana. Tinjauan keamanan internal oleh AI, dengan metode dan alat gratis firma audit (Slither, stateful fuzzing, cargo-audit, daftar periksa OWASP dan Solana), tidak menemukan masalah kritis, tinggi, atau sedang yang terbuka; ini bukan audit eksternal (SECURITY-REVIEW.md, 3 Desember 2026).
- **Tidak ada penyelamatan.** Tidak ada yang bisa menjeda atau memperbaiki pasar yang sedang berjalan. Ini melindungi cadangan dari campur tangan manusia dan menghilangkan jaring pengaman terhadap bug.
- **Biaya.** Membeli dan menjual pada harga dasar memakan biaya total 2.48%.
- **Risiko premi.** Harga dasar melindungi harga dasar. Uang yang dibayarkan di atas harga dasar tidak dilindungi.
- **Risiko token cadangan.** Stablecoin bisa kehilangan patokannya, dan penerbitnya bisa membekukan alamat. Saham yang ditokenisasi mengikuti sahamnya dan bisa membatasi siapa yang boleh memegangnya. Kontrak tidak bisa melindungi dari hal-hal ini.
- **Risiko pertukaran.** Membayar dengan mata uang asli jaringan bergantung pada router dan likuiditasnya, dan bisa lebih mahal daripada membayar dengan token cadangan.
- **Risiko jembatan.** Penjualan yang dibayarkan di jaringan lain bergantung pada jembatan Circle untuk mengirimkan dolarnya ke sana. Jika Circle lambat atau berhenti, pengiriman menunggu. Kontrak tidak bisa mempercepatnya atau membatalkan penjualan.
- **Dompet yang saling terkait.** Batas 2.5% berlaku per alamat.
- **Koin yang dikirim ke pasar dengan transfer biasa**, bukan melalui penjualan, hilang bagi pengirimnya.
- **Harga dasar adalah sebuah mekanisme.** Itu adalah jumlah yang akan dibayar kontrak, dalam token cadangan, untuk satu koin. Itu bukan janji keuntungan dan bukan asuransi.

## 7. PoEF: Bukti Keadilan Ekonomi

PoEF adalah protokol riset Landing Pad untuk pasar yang dapat diperiksa. Ada dua bagian: pasar batch yang aturan penyelesaiannya ditulis di dalam kontrak, dan serangkaian pemeriksaan yang dapat dijalankan siapa pun pada setiap batch yang telah diselesaikan. Koin Landing Pad belum diperdagangkan melalui PoEF; PoEF berjalan di pasar ujinya sendiri, dan integrasinya ke Landing Pad sedang dikembangkan.

**Satu harga per batch.** Order dikumpulkan selama jendela waktu tetap (lima menit di pasar uji Sepolia), dengan uang atau koinnya ditahan dalam escrow. Saat jendela ditutup, siapa pun dapat mengirim penyelesaiannya; kontrak menghitungnya ulang dari order dan menolak apa pun yang berbeda. Semua order dalam batch dieksekusi pada satu harga kliring, yaitu harga di mana koin paling banyak berpindah tangan. Jika di harga itu satu sisi lebih besar dari sisi lain, sisi yang lebih kecil dibagi sebanding dengan ukurannya. Jadi datang lebih dulu tidak memberi harga yang lebih baik, dan bot tidak punya order untuk didahului. Kontrak pasar tidak memiliki pemilik, jalur upgrade, maupun fungsi admin, dan menyimpan hash teks aturannya, sehingga aturan yang ditegakkannya dapat dibandingkan dengan yang dipublikasikan.

**Delapan mesin.** Setiap batch yang diselesaikan diperiksa oleh delapan mesin. Masing-masing menyatakan apa yang diperiksa dan apa yang tidak dicakupnya.

| Mesin | Yang diperiksa |
|---|---|
| Fair Genesis | Kontrak adalah build yang dipublikasikan, dengan parameter yang dipublikasikan dan tanpa pemilik, dan dimulai dalam keadaan kosong |
| Fair Inclusion | Setiap order yang diterima kontrak ada di dalam batch, dan tidak ada yang datang di luar jendela |
| Fair Execution | Harga dan setiap eksekusi sesuai dengan hasil aturan publik untuk order yang diterima |
| Fair Exit | Jika tidak cukup untuk semua penjual, masing-masing mendapat bagian yang sama, dan tidak ada yang menjual di bawah batasnya |
| Solvency | Apa yang dipegang pasar menutup semua utangnya kepada order yang belum diklaim, ditambah biaya |
| Anti-Extraction | Di dalam satu batch, datang lebih dulu tidak memberi keuntungan: satu harga, dan eksekusi yang sama dalam urutan kedatangan apa pun |
| Economic Integrity | Setiap unit yang masuk sama dengan setiap unit yang keluar, sampai unit terakhir |
| Accountability | Batch yang dibiarkan kedaluwarsa dibuktikan dari keadaan pasar itu sendiri dan dibayar dari jaminan operator |

Di pasar uji Sepolia, batch 8 lolos tujuh mesin; Accountability tidak berlaku, karena batch yang telah diselesaikan tidak memiliki apa pun untuk dikompensasi. Fair Genesis dan Solvency juga dijalankan pada pasar koin Landing Pad: pasokan tetap, kontrak koin dan pasar yang merupakan salinan template yang dipublikasikan, setiap koin di luar pasar dibeli dari pasar itu, dan kreator dalam batas 5%.

**Catatan yang dapat dihitung ulang siapa pun.** Batch yang telah diselesaikan menjadi sebuah catatan: order, harga, setiap eksekusi, dan hasil mesin, dengan perhitungan ulang independen. Setelah batch final, catatannya disimpan bersama hash SHA-256 dari teksnya, dan daftar hash dipublikasikan di repositori kode publik setiap enam jam. Peramban pengunjung dapat mengambil catatan, menghitung hash-nya, dan membandingkannya; mengubah satu unit saja membuat pemeriksaan gagal.

**Tempat berjalannya.**

- Ethereum Sepolia: pasar batch `0xC3fDE2dE316849cD1Acf5F07bbCC978f5589Cd8b`, hash aturan `0x40dd5e91…2c4477`.
- Solana devnet: program batch `FLRUDiWr8DfhZEz9cfpSdqzupFRpV8EquxRQZq6TKwxB`, pasar `BKd5Fm52SezRKEPBeJVsRnDAXfx5VuNPW96uLhGRhaSt`, diperdagangkan dari halaman PoEF dengan Phantom. Salinan aturan penyelesaian dalam JavaScript memberi eksekusi yang sama dengan mesin referensi pada 400 dari 400 kasus uji.
- Pasar lain: siapa pun dapat menerapkan build pasar batch yang dipublikasikan (`poef-market-0.2.json`: kode pembuatan, ABI, dan konstruktor) di Sepolia dengan token dan pengaturannya sendiri, lalu mendaftarkannya di `landingpad.fun/poef-api/v1/registrations`. Kode lain apa pun ditolak. Batch-nya dibaca, dihitung ulang, dan dicatat dengan cara yang sama. Pendaftaran bukan dukungan.
- Untuk pengembang: klien baca-saja `poef.js`, dan deskripsi OpenAPI di `landingpad.fun/poef-api/v1/openapi.json`.

**Batasan.** PoEF mencakup order yang sampai ke kontrak. Order yang dihalangi sebelum sampai tidak meninggalkan jejak. Anti-Extraction berbicara tentang satu batch, bukan strategi lintas beberapa batch. Kontrak belum diaudit, dan tidak ada catatan yang ditandai VERIFIED; status itu memerlukan audit dan jaringan nyata. Aturan penyelesaian bersifat publik di dalam kontrak. Studi riset, laboratorium simulasi, dan kode layanan adalah milik proyek; menyalin atau menggunakannya kembali tanpa izin tertulis tidak diperbolehkan.

## 8. Status

| Bagian | Keadaan |
|---|---|
| Kontrak EVM | Sudah dibangun dan diuji (95 pengujian kontrak) |
| Aplikasi web dan halaman pemasangan | Sudah dibangun dan diuji (26 pengujian di peramban), sudah daring |
| Pemasangan uji | Daring di jaringan uji Sepolia, dengan uang uji yang tidak bernilai |
| Audit keamanan independen | Belum dilakukan |
| Pemasangan di jaringan sungguhan | Belum dilakukan. Segera, setelah tinjauan keamanan internal |
| Solana | Program dan halamannya sudah dibangun dan diuji bersama. Daring di Solana devnet, jaringan uji dengan uang uji, dan dipasang sedemikian rupa sehingga tidak bisa diubah lagi. Belum ada di jaringan sungguhan |
| Menjual di satu jaringan dan menerima di jaringan lain (jembatan) | Sudah dibangun dan diuji dengan pengganti kontrak Circle. Belum dijalankan di jembatan Circle yang sesungguhnya |
| Aturan melawan serangan sandwich | Aktif di jaringan uji: aturan blok yang sama di Sepolia, masa simpan 10 slot di Solana devnet |
| Pasar batch PoEF | Aktif di Sepolia dan Solana devnet dengan token uji. Delapan mesin, catatan tersimpan, hash dipublikasikan. Belum diaudit |
| Perdagangan koin Landing Pad melalui PoEF | Sedang dikembangkan |

Pemasangan uji di Sepolia:

- Pabrik platform: `0xB9d7b3021fe6B6ba389aFbdB01533b5c08B79AD6` (plan 2), `0xd0fb3Fc72Bb98FeE8C1c52c94DdF0DEF6bd52f19` (plan 3), `0x457E3C01DDD350600015CA1c8481631dFDffe4Ac` (terbaru, dengan aturan blok yang sama)
- Solana devnet: `GA9iZ7pTKbZCb15WzjpmoBu45zGEPUxRWFJD3zAKSk5W` (plan 2), `DLADaheHNKzh8fnXX7893u8r6c3qAcByLqVEahbBJ4JZ` (plan 3), `9Ns5zaDEQDESF2r1ZkxGTxUkicviLHaQvToqnXQYzzww` (terbaru: Token-2022 dengan masa simpan 10 slot)
- Situs: https://landingpad.fun/
- Kode: https://github.com/w8nwzbf9h5-svg/jisr-launchpad

## 9. Pemberitahuan

Dokumen ini menjelaskan sebuah perangkat lunak. Ini bukan penawaran koin apa pun dan bukan nasihat keuangan. Koin yang diluncurkan di Landing Pad dibuat oleh pembuatnya, bukan oleh platform. Siapa pun yang menggunakan platform bertanggung jawab atas keputusannya sendiri.

Ini adalah terjemahan. Versi bahasa Inggris adalah acuan; jika ada perbedaan, teks bahasa Inggris yang berlaku.
