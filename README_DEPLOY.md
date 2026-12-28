# Deploy Chroma Photo Studio ke Domain `vivegelato.my.id`

Semua file di folder ini (`index.html`, `manifest.json`, `icon.svg`, `sw.js`) sudah **siap publish** sebagai website statis + **PWA** (bisa di-install ke layar utama HP/Mac dan jalan offline).

---

## Opsi 1 (Disarankan): Subdomain `chroma.vivegelato.my.id`
Memisahkan editor foto dari landing page utama Vive Gelato sehingga lebih rapi dan aman.

### Via GitHub Pages (paling mirip setup `vivegelato.my.id` Anda)
1. Buat repo GitHub baru: `chroma-photo-studio` (Public).
2. Upload 4 file berikut ke root repo:
   - `index.html`
   - `manifest.json`
   - `icon.svg`
   - `sw.js`
3. Tambahkan file `CNAME` berisi satu baris:
   ```text
   chroma.vivegelato.my.id
   ```
4. Buka **Settings → Pages → Source: `main` / `/ (root)`**.
5. Di DNS manager domain `vivegelato.my.id` (Cloudflare / Niagahoster / dll), tambahkan DNS record:
   - **Type:** `CNAME`
   - **Name:** `chroma`
   - **Target:** `glennprawito-arch.github.io`
6. Tunggu beberapa menit, lalu aktifkan **Enforce HTTPS** di GitHub Pages.

### Via Cloudflare Pages / Netlify (alternatif cepat)
- Drag & drop folder ini ke **Cloudflare Pages** atau **Netlify Drop**.
- Tambahkan custom domain `chroma.vivegelato.my.id`, lalu ikuti record DNS CNAME yang diberikan.

---

## Opsi 2: Subpath `vivegelato.my.id/chroma/`
Jika ingin menumpang langsung di repo `vive-gelato-ai-kit`:
1. Salin seluruh isi folder ini ke:
   ```text
   vive-gelato-ai-kit/website_vivegelato_id/chroma/
   ```
2. Commit & push ke branch `main`.
3. Langsung aktif di `https://vivegelato.my.id/chroma/` tanpa perlu tambah DNS record.

---

## Catatan Android App (Nanti)
Karena web ini sudah berupa **PWA** (`manifest.json` + `sw.js`), nanti sangat mudah dibungkus menjadi aplikasi Android (APK/AAB) menggunakan **PWABuilder** atau **Capacitor** dari URL `https://chroma.vivegelato.my.id`.
