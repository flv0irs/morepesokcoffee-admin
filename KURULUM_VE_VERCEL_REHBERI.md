# MorepesokCoffee — Supabase Kurulum & Vercel Yayınlama Rehberi

Bu rehber, **`MorepesokCoffee`** (müşteri sitesi) ve **`MorepesokCoffee-Admin`** (yönetici paneli) projelerini **aynı Supabase veritabanına** bağlayıp iki ayrı Vercel projesi olarak yayına almanız için hazırlanmıştır.

---

## 1. Klasör Yapısı

Masaüstünüzde iki ayrı proje klasörü bulunur:

- **`MorepesokCoffee/`** — Müşteri Web Sitesi
  - `index.html` — Ana vitrin sitesi (mevcut tasarım, menü, Google Maps, WhatsApp rezervasyon + **“Masaya Sipariş Ver”** butonu + canlı Supabase menü senkronizasyonu)
  - `siparis.html` — QR kod destekli masa sipariş ekranı (`?masa=1` .. `?masa=6`)
  - `takip.html` — Gerçek zamanlı sipariş takip ekranı (token doğrulamalı, sesli bildirimli)
  - `api/config.js` — Vercel Environment Variable okuyucusu (yalnızca herkese açık `SUPABASE_URL` ve `SUPABASE_ANON_KEY`)
  - `config.js` / `config.example.js` — Yerel test için isteğe bağlı yapılandırma
  - `vercel.json`, `.gitignore`
  - `assets/css/cafe-system.css`
  - `assets/js/supabase-client.js`, `menu-fallback.js`, `order.js`, `tracking.js`

- **`MorepesokCoffee-Admin/`** — Yönetici Paneli (Ayrı proje)
  - `index.html` — Supabase Authentication korumalı Dashboard, Siparişler, Masa Yönetimi (6 masa), Menü Yönetimi ve QR Kodlar ekranı
  - `api/config.js` — Vercel Environment Variable okuyucusu
  - `config.js` / `config.example.js`
  - `vercel.json`, `.gitignore`
  - `assets/css/admin.css`
  - `assets/js/admin-supabase.js`, `admin-sound.js`, `admin-charts.js`, `admin-qr.js`, `admin-app.js`
  - `supabase/schema.sql` — Tam veritabanı şeması, RLS, RPC ve Storage kurulumu
  - `KURULUM_VE_VERCEL_REHBERI.md` — Bu dosya

---

## 2. Supabase Kurulumu (Adım Adım)

1. [https://supabase.com](https://supabase.com) adresinde yeni bir proje oluşturun.
2. Sol menüden **SQL Editor → New Query** açın.
3. **`MorepesokCoffee-Admin/supabase/schema.sql`** dosyasının tüm içeriğini yapıştırıp **Run** butonuna basın.
   - Bu işlem 6 masayı (`Masa 1–6`), 5 menü kategorisini, mevcut tüm MorepesokCoffee ürünlerini, sipariş tablolarını, **Row Level Security (RLS)** politikalarını, sunucu taraflı fiyat hesaplayan `create_cafe_order` fonksiyonunu, token korumalı `get_order_by_token` fonksiyonunu, `update_order_status` fonksiyonunu, Realtime yayınını ve `menu-images` fotoğraf depolama alanını oluşturur.
4. **İlk yönetici hesabını oluşturun:**
   - **Authentication → Users → Add user → Create new user** yolunu izleyin.
   - E-posta ve güçlü bir şifre belirleyin (**Auto Confirm User** seçeneğini işaretleyin).
   - Ardından SQL Editor'de şu komutu kendi yönetici e-posta adresinizle çalıştırın:

   ```sql
   insert into public.admin_users (user_id, email, role, is_active)
   select id, email, 'owner', true
   from auth.users
   where email = 'sizin-yonetici@eposta.com'
   on conflict (user_id) do update set is_active = true, role = 'owner';
   ```

5. **API anahtarlarınızı alın:**
   - **Project Settings → API** ekranından:
     - **Project URL** → `SUPABASE_URL`
     - **anon / public key** → `SUPABASE_ANON_KEY`
   - ⚠️ **`service_role` anahtarını ASLA frontend koduna, Vercel müşteri değişkenlerine veya GitHub'a koymayın!**

---

## 3. Yerel Bilgisayarda Test (İsteğe Bağlı)

İki klasörün de içinde `config.example.js` bulunur. Yerel test için `config.js` dosyasındaki `SUPABASE_URL` ve `SUPABASE_ANON_KEY` alanlarını kendi herkese açık (anon) değerlerinizle doldurabilirsiniz.

- **Önemli:** GitHub'a yüklerken gerçek anahtarları `config.js` içine yazmak yerine **Vercel Environment Variables** kullanmanız önerilir. (Ayrıca `.env`, `.env.*` ve `config.local.js` dosyaları `.gitignore` ile korunmaktadır.)

---

## 4. Vercel Yayınlama (İki Ayrı Proje)

### Proje 1: `MorepesokCoffee` (Müşteri Sitesi)
1. GitHub'da **`morepesok-coffee`** adında bir repo oluşturup `MorepesokCoffee/` klasöründeki dosyaları yükleyin.
2. Vercel'de **Add New → Project** seçip bu repoyu bağlayın.
   - Framework Preset: **Other** (statik HTML + `/api/config.js` serverless function)
   - Build Command: boş bırakın
   - Output Directory: boş bırakın
3. **Settings → Environment Variables** altına ekleyin:
   - `SUPABASE_URL` = Supabase Project URL
   - `SUPABASE_ANON_KEY` = Supabase anon/public key
4. Yayınlayın (örnek alan adı: `https://morepesokcoffee.vercel.app`).

### Proje 2: `MorepesokCoffee-Admin` (Yönetici Paneli)
1. GitHub'da **`morepesok-coffee-admin`** adında ayrı bir repo oluşturup `MorepesokCoffee-Admin/` klasöründeki dosyaları yükleyin.
2. Vercel'de **Add New → Project** seçip bu repoyu bağlayın.
   - Framework Preset: **Other**
3. **Settings → Environment Variables** altına ekleyin:
   - `SUPABASE_URL` = Aynı Supabase Project URL
   - `SUPABASE_ANON_KEY` = Aynı Supabase anon/public key
   - `ORDER_BASE_URL` = `https://morepesokcoffee.vercel.app/siparis.html` *(müşteri sitenizin gerçek Vercel adresi)*
4. Yayınlayın.

---

## 5. QR Kodları Oluşturma ve Yazdırma

1. Yönetici panelinize (`MorepesokCoffee-Admin`) yönetici e-posta ve şifrenizle giriş yapın.
2. Sol menüden **QR Kodlar** sekmesini açın.
3. **Sipariş Sayfası Taban URL** alanında müşteri sitenizin `siparis.html` adresinin yazılı olduğunu doğrulayın (ör. `https://morepesokcoffee.vercel.app/siparis.html`).
4. Masa 1 – Masa 6 için otomatik üretilen QR kodları **PNG İndir** veya **Tüm Masaları Yazdır** butonu ile bastırıp masalara yerleştirin.
   - Masa 1 QR → `.../siparis.html?masa=1`
   - Masa 6 QR → `.../siparis.html?masa=6`

---

## 6. Güvenlik Özeti

- **Yönetici yetkilendirmesi:** Sadece `admin_users` tablosunda `is_active = true` olan Supabase Auth kullanıcıları yönetici paneline girebilir ve veri değiştirebilir.
- **Sıfır frontend şifresi:** Hiçbir şifre veya `service_role` anahtarı HTML/JS dosyalarında tutulmaz.
- **Sıkı RLS:** Anonim kullanıcılar (`anon`) `orders` veya `order_items` tablolarını doğrudan sorgulayamaz (`SELECT` kapalı). Başka müşterilerin siparişleri görüntülenemez.
- **Sunucu taraflı fiyat hesabı:** `create_cafe_order` RPC fonksiyonu, tüm ürün fiyatlarını ve toplam tutarı istemciden gelen verilere güvenmeden doğrudan `menu_items` tablosundan hesaplar.
- **Token doğrulamalı takip:** Müşteriler yalnızca kendi sipariş numarası ve 32 karakterlik rastgele `tracking_token` anahtarıyla `get_order_by_token` RPC'sinden kendi siparişini görür.

---

## 7. Canlı Test Kontrol Listesi

1. Yönetici panelinde **Sesi Aç / Test Et** ile ses iznini aktif edin.
2. Telefondan Masa 1 QR kodunu okutup `siparis.html?masa=1` sayfasının açıldığını ve **Masa 1'in otomatik seçildiğini** doğrulayın.
3. Kişi sayısı seçip ürün ekleyin, adet artırıp azaltın, not yazın ve **Siparişi Onayla** butonuna basın.
4. Yönetici panelinde siparişin **anlık** düştüğünü, ses çaldığını ve yeni sipariş vurgusuyla göründüğünü doğrulayın.
5. Yönetici panelinden sipariş durumunu **Sipariş Alındı → Hazırlanıyor → Hazırlandı → Tamamlandı** olarak güncelleyin ve müşteri `takip.html` ekranında anlık yansıdığını + ses çaldığını test edin.
6. **Menü Yönetimi** bölümünden bir ürün fiyatını değiştirin veya satışa kapatın; müşteri `index.html` ve `siparis.html` sayfalarında otomatik güncellendiğini doğrulayın.
7. Her iki sayfayı yenileyin (`F5`) ve verilerin Supabase'den korunduğunu doğrulayın.
