# Play Store / Android TWA Readiness — Chroma Studio by Vive

Status: PWA siap penuh di `https://chroma.vivegelato.my.id/` (HTTPS aktif, `manifest.json` lengkap dengan `id`, `lang`, `categories`, icon `any` + `maskable`, halaman publik `privacy.html`, offline SW cache-first).

## Sisa 2 Langkah Saat Akan Rilis ke Google Play Store (TWA / Bubblewrap)

### 1. Generate Android Project & Digital Asset Links (`assetlinks.json`)
Setelah Node.js + Java JDK terpasang:
```bash
npm i -g @bubblewrap/cli
mkdir chroma-twa && cd chroma-twa
bubblewrap init --manifest https://chroma.vivegelato.my.id/manifest.json
bubblewrap build
```
Ambil SHA-256 fingerprint dari signing key Anda (dari `keytool` atau Google Play Console → *App Integrity → App signing key certificate*), lalu buat file di repo:
```text
.well-known/assetlinks.json
```
Contoh isi:
```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "id.my.vivegelato.chroma",
    "sha256_cert_fingerprints": ["PASTE_YOUR_REAL_SHA256_HERE"]
  }
}]
```

### 2. Screenshots Play Store / Manifest
Tambahkan minimal 2 screenshot `1080×1920` (portrait) ke repo lalu daftarkan pada `screenshots` di `manifest.json` agar prompt install Android menampilkan preview aplikasi.

### 3. Privacy Policy URL (Sudah Siap)
Gunakan URL publik berikut di Google Play Console:
```text
https://chroma.vivegelato.my.id/privacy.html
```
