# Chrome Profile Soft Lock

Extension Manifest V3 yang mengunci sesi browsing dengan PIN setiap kali Chrome
profile dibuka. Ini adalah **soft lock untuk privasi personal**, bukan pengaman
tingkat OS/enterprise.

---

## 1. Arsitektur Singkat

```
manifest.json     Deklarasi permission, background service worker,
                   content script (match http/https), options_page.

background.js      "Otak" extension. Satu-satunya tempat yang menyimpan &
                   membandingkan hash PIN. Menangani:
                   - onInstalled / onStartup -> set locked = true
                   - action.onClicked (klik icon) -> "Lock Now"
                   - message: GET_STATUS, SETUP_PIN, CHANGE_PIN,
                     VERIFY_PIN, LOCK_NOW
                   - closeAllWindows() saat attempt >= 3

content.js          Berjalan di semua halaman http/https (document_start).
                   Baca chrome.storage.local('locked') saat load, lalu
                   subscribe ke chrome.storage.onChanged supaya reaktif.
                   Kalau locked -> render overlay full-screen yang
                   menutupi & memblok interaksi ke halaman asli.

lock.html/js/css    Halaman input PIN. Kirim PIN mentah ke background via
                   chrome.runtime.sendMessage({type:'VERIFY_PIN', pin}).
                   Tidak pernah menyimpan/membandingkan hash sendiri.

options.html/js/css Halaman setup PIN pertama kali, atau ganti PIN
                   (harus tahu PIN lama). Juga lewat message passing
                   ke background.
```

### Alur data & keamanan

- **PIN mentah** hanya hidup sesaat di memori halaman `lock.html` /
  `options.html`, dikirim lewat `chrome.runtime.sendMessage`, lalu dibuang.
- **Hashing** (`SHA-256` dari `salt:pin` via Web Crypto `crypto.subtle.digest`)
  dan **perbandingan hash** terjadi seluruhnya di `background.js`.
- `chrome.storage.local` menyimpan: `salt`, `pinHash`, `locked`, `attempts`.
  Tidak ada PIN plaintext yang pernah disimpan atau di-hardcode di source.
- `content.js` **hanya membaca** flag `locked` (boolean) — tidak pernah
  menyentuh salt/hash — sehingga content script tidak jadi celah untuk
  membocorkan kredensial.

### Kenapa pakai message passing, bukan hashing langsung di lock.js?

Supaya salt & hash cukup "hidup" di satu tempat (background.js/service
worker). Ini bukan proteksi mutlak (extension source tetap terbuka dan bisa
dibaca lewat `chrome://extensions` -> Inspect), tapi memusatkan logic
verifikasi sehingga lebih mudah diaudit dan tidak terduplikasi di banyak file.

---

## 2. Struktur File

```
chrome-profile-soft-lock/
├── manifest.json
├── background.js
├── content.js
├── lock.html
├── lock.js
├── lock.css
├── options.html
├── options.js
├── options.css
├── icons/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
└── README.md
```

Icon extension menggunakan logo NoorByte, di-resize otomatis ke 16/32/48/128px
dan didaftarkan lewat key `"icons"` serta `"action.default_icon"` di
`manifest.json`.

---

## 3. Cara Install Lokal

1. Buka `chrome://extensions` di Chrome profile yang ingin diproteksi.
2. Aktifkan **Developer mode** (toggle di kanan atas).
3. Klik **Load unpacked**.
4. Pilih folder `chrome-profile-soft-lock` (folder yang berisi
   `manifest.json`).
5. Extension akan langsung ter-trigger `onInstalled` → status `locked = true`
   → karena belum ada PIN, otomatis membuka `options.html` untuk setup PIN
   pertama kali.

---

## 4. Cara Testing Flow

**A. Setup PIN pertama kali**
1. Setelah install, halaman Options otomatis terbuka.
2. Isi PIN baru (misalnya `1234`) + konfirmasi → **Simpan PIN**.
3. Status berubah jadi `locked = false` (unlocked), boleh browsing normal.

**B. Simulasi reopen profile (locked lagi)**
1. Tutup semua window Chrome pada profile ini, lalu buka window baru lagi
   (lewat shortcut/taskbar, atau File > New Window kalau Chrome masih hidup
   di background). Ini men-trigger `chrome.windows.onCreated`, yang jadi
   fallback utama karena `chrome.runtime.onStartup` tidak selalu fire kalau
   Chrome masih berjalan di background/system tray.
   - Cara lain untuk testing manual: buka `chrome://extensions`, klik
     tombol **reload (↻)** pada extension ini — ini mereset
     `chrome.storage.session` (flag `sessionActive`) sehingga window
     berikutnya yang dibuka akan dianggap sesi baru dan otomatis ter-lock.
2. Semua tab http/https yang sedang terbuka akan menampilkan overlay
   blocking (dari `content.js`).
3. Tab baru otomatis terbuka menampilkan `lock.html`.
4. Catatan: setelah pertama kali ter-lock dalam satu sesi browser, membuka
   window baru lagi (Ctrl+N / File > New Window) TIDAK akan re-lock selama
   flag `sessionActive` masih ada (`chrome.storage.session`, hilang otomatis
   saat Chrome benar-benar ditutup total).

**C. Verifikasi PIN benar**
1. Di `lock.html`, masukkan PIN yang benar → **Unlock**.
2. Tab lock tertutup otomatis, overlay di semua tab hilang (karena
   `content.js` mendengarkan `chrome.storage.onChanged`).
3. Buka tab baru → tidak diminta PIN lagi selama sesi ini.

**D. Verifikasi PIN salah 3x**
1. Trigger locked lagi (lihat langkah B).
2. Masukkan PIN salah sebanyak 3 kali.
3. Setelah percobaan ke-3, `closeAllWindows()` terpanggil → semua window
   Chrome untuk profile ini tertutup.
4. Buka Chrome profile ini lagi → status kembali `locked = true` (attempt
   counter sudah direset saat trigger lock flow berikutnya).

**E. "Lock Now" manual**
1. Klik icon extension di toolbar kapan saja saat sedang unlocked.
2. Status langsung berubah `locked = true`, overlay muncul di semua tab,
   dan `lock.html` terbuka.

**F. Ganti PIN**
1. Ada dua cara membuka halaman Ganti PIN:
   - Klik kanan icon extension di toolbar → **Options**.
   - Atau klik tombol **"Ganti PIN"** di halaman `lock.html` (tersedia begitu
     PIN sudah pernah dikonfigurasi).
2. Halaman Options otomatis mendeteksi status PIN lewat badge di atas:
   - 🔒 **"PIN sudah diatur"** → form yang tampil adalah **Ganti PIN** (butuh
     PIN lama).
   - ⚠️ **"PIN belum diatur"** → form yang tampil adalah **Setup PIN Baru**.
3. Isi PIN lama + PIN baru + konfirmasi → **Update PIN**.
4. PIN lama yang salah tunduk pada limit percobaan yang sama seperti
   `lock.html` (3x salah → `closeAllWindows()` terpanggil). Ini supaya form
   Ganti PIN tidak menjadi celah brute-force tanpa batas.

---

## 5. Limitasi (Jujur & Penting)

- **Ini soft lock, bukan security lock absolut.** Siapa pun dengan akses ke
  `chrome://extensions` bisa **disable atau remove** extension ini kapan
  saja tanpa diminta PIN — extension tidak (dan tidak berusaha) mencegah itu.
- **Tidak melindungi halaman internal Chrome** seperti
  `chrome://settings`, `chrome://extensions`, `chrome://profile-picker`,
  `chrome://history`, dll. Content script Chrome memang tidak diizinkan
  berjalan di halaman `chrome://` apa pun, jadi overlay tidak bisa
  ditampilkan di sana.
- **Halaman yang sudah ter-render sebelum extension aktif** (mis. saat
  reload extension sementara ada tab yang baru saja submit form) berpotensi
  punya jendela waktu singkat sebelum overlay muncul — bukan celah besar,
  tapi bukan proteksi instan 100%.
- **Source code extension terbuka** — siapa pun yang punya akses ke profile
  dan `chrome://extensions` (Developer mode → Inspect views) bisa membaca
  seluruh logic, termasuk cara verifikasi PIN dijalankan. PIN sendiri tetap
  tidak pernah tersimpan plaintext, tapi ini tidak setara dengan enkripsi
  tingkat OS/keychain.
- **`chrome.windows.remove()` hanya menutup window pada profile Chrome yang
  sama** (browser context ekstensi ini berjalan) — bukan proses Chrome
  lain di profile berbeda atau aplikasi lain di OS.
- **Tidak ada rate-limiting waktu** (mis. delay antar percobaan) — hanya
  limit jumlah percobaan (3x) sebelum window ditutup.
- **Tidak menghentikan sinkronisasi/relogin otomatis** dari layanan lain
  yang mungkin sudah login di browser sebelum lock diaktifkan.

Cocok untuk kebutuhan **casual privacy** (misalnya mencegah orang lain iseng
membuka profile Chrome kamu saat laptop ditinggal sebentar), tapi jangan
dipakai sebagai satu-satunya lapisan proteksi untuk data sensitif.
