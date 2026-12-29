-- ============================================================================
-- MOREPESOKCOFFEE — SUPABASE VERİTABANI ŞEMASI, RLS, RPC VE REALTIME KURULUMU
-- ============================================================================
-- Çalıştırma yeri: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- İdempotent (birden fazla kez güvenle çalıştırılabilir).
-- ÖNEMLİ: Yönetici şifreleri veya service_role anahtarı frontend'e ASLA yazılmaz.
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

-- ----------------------------------------------------------------------------
-- 1. TABLOLAR
-- ----------------------------------------------------------------------------

-- Yönetici kullanıcıları (Supabase Authentication -> auth.users ile eşleşir)
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  role text not null default 'admin' check (role in ('owner', 'admin', 'staff')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Masalar (6 masa)
create table if not exists public.cafe_tables (
  table_number integer primary key check (table_number between 1 and 6),
  label text not null,
  capacity integer not null default 4 check (capacity between 1 and 20),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Menü kategorileri (mevcut sitedeki 5 kategori ile birebir)
create table if not exists public.menu_categories (
  id text primary key,
  title text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Menü ürünleri
create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  category_id text not null references public.menu_categories(id) on update cascade on delete restrict,
  name text not null,
  description text not null default '',
  price numeric(10, 2) not null check (price >= 0 and price <= 100000),
  tag text,
  image_url text,
  is_available boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Siparişler
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  tracking_token text not null unique,
  table_number integer not null references public.cafe_tables(table_number) on delete restrict,
  guest_count integer not null default 1 check (guest_count between 1 and 20),
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'yeni' check (
    status in ('yeni', 'alindi', 'hazirlaniyor', 'hazirlandi', 'tamamlandi', 'iptal')
  ),
  subtotal_amount numeric(10, 2) not null default 0 check (subtotal_amount >= 0),
  total_amount numeric(10, 2) not null default 0 check (total_amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Sipariş kalemleri (fiyatlar sipariş anında sunucudan kopyalanır)
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_item_id uuid references public.menu_items(id) on delete set null,
  item_name text not null,
  unit_price numeric(10, 2) not null check (unit_price >= 0),
  quantity integer not null check (quantity between 1 and 50),
  line_total numeric(10, 2) not null check (line_total >= 0),
  created_at timestamptz not null default now()
);

-- İşletme açık/kapalı ayarları (tek satır: id = 1)
create table if not exists public.store_settings (
  id integer primary key default 1 check (id = 1),
  is_open boolean not null default true,
  closed_message text not null default 'İşletmemiz şu anda kapalıdır. Açılış saatlerimizde tekrar bekleriz.' check (char_length(closed_message) <= 300),
  updated_at timestamptz not null default now()
);

insert into public.store_settings (id, is_open, closed_message)
values (1, true, 'İşletmemiz şu anda kapalıdır. Açılış saatlerimizde tekrar bekleriz.')
on conflict (id) do nothing;

-- Müşteri değerlendirmeleri (her sipariş için en fazla 1 değerlendirme)
create table if not exists public.order_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete cascade,
  order_number text not null,
  table_number integer not null,
  rating integer not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists idx_order_reviews_created on public.order_reviews(created_at desc);

-- Performans indeksleri
create index if not exists idx_menu_items_category on public.menu_items(category_id, sort_order);
create index if not exists idx_menu_items_available on public.menu_items(is_available);
create index if not exists idx_orders_status on public.orders(status);
create index if not exists idx_orders_table on public.orders(table_number, created_at desc);
create index if not exists idx_orders_created on public.orders(created_at desc);
create index if not exists idx_order_items_order on public.order_items(order_id);

-- ----------------------------------------------------------------------------
-- 2. YARDIMCI FONKSİYONLAR VE TETİKLEYİCİLER
-- ----------------------------------------------------------------------------

-- updated_at otomatik güncelleme
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_menu_items_updated_at on public.menu_items;
create trigger trg_menu_items_updated_at
  before update on public.menu_items
  for each row execute function public.set_updated_at();

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

-- Yönetici yetki kontrolü (RLS içinde güvenle kullanılır)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users au
    where au.user_id = auth.uid()
      and au.is_active = true
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- Müşteriye özel sipariş durumu Realtime Broadcast bildirimi
-- (Sipariş tablosu anon kullanıcılara kapalı olduğu için takip token'ı kanalına push gönderir)
create or replace function public.broadcast_order_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (tg_op = 'UPDATE' and old.status is distinct from new.status) then
    begin
      perform realtime.send(
        jsonb_build_object(
          'order_number', new.order_number,
          'status', new.status,
          'updated_at', new.updated_at
        ),
        'status_changed',
        'order:' || new.tracking_token,
        false
      );
    exception when others then
      -- Eski Supabase sürümlerinde realtime.send yoksa sipariş güncellemesi bozulmasın;
      -- müşteri takip ekranı get_order_by_token fallback senkronizasyonunu otomatik kullanır.
      null;
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_orders_broadcast_status on public.orders;
create trigger trg_orders_broadcast_status
  after update of status on public.orders
  for each row execute function public.broadcast_order_status();

-- ----------------------------------------------------------------------------
-- 3. GÜVENLİ SUNUCU TARAFLI RPC FONKSİYONLARI
-- ----------------------------------------------------------------------------

-- A) Müşteri sipariş oluşturma: TÜM fiyatlar ve toplamlar sunucuda menu_items tablosundan hesaplanır!
--    İstemciden gelen fiyat bilgilerine ASLA güvenilmez.
create or replace function public.create_cafe_order(
  p_table_number integer,
  p_guest_count integer,
  p_note text,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_order_id uuid;
  v_order_number text;
  v_tracking_token text;
  v_subtotal numeric(10, 2) := 0;
  v_elem jsonb;
  v_item_id uuid;
  v_qty integer;
  v_menu_row public.menu_items%rowtype;
  v_line_total numeric(10, 2);
  v_note text := left(coalesce(trim(p_note), ''), 500);
  v_item_count integer := 0;
  v_attempt integer := 0;
  v_order_items_json jsonb := '[]'::jsonb;
  v_created_at timestamptz;
  v_is_open boolean;
  v_closed_msg text;
begin
  -- İşletme açık/kapalı kontrolü (sunucu tarafında kesin doğrulama)
  select is_open, closed_message
    into v_is_open, v_closed_msg
  from public.store_settings
  where id = 1;

  if coalesce(v_is_open, true) = false then
    raise exception '%', coalesce(nullif(trim(v_closed_msg), ''), 'İşletmemiz şu anda kapalıdır. Yeni sipariş alınmamaktadır.');
  end if;

  -- Temel doğrulamalar
  if p_table_number is null or not exists (
    select 1 from public.cafe_tables where table_number = p_table_number and is_active = true
  ) then
    raise exception 'Geçersiz veya pasif masa numarası.';
  end if;

  if p_guest_count is null or p_guest_count < 1 or p_guest_count > 20 then
    raise exception 'Kişi sayısı 1 ile 20 arasında olmalıdır.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Sepetiniz boş olamaz.';
  end if;

  if jsonb_array_length(p_items) > 40 then
    raise exception 'Tek siparişte en fazla 40 farklı ürün eklenebilir.';
  end if;

  -- Benzersiz sipariş numarası (MP-YYYYMMDD-XXXX) ve takip anahtarı üret
  v_tracking_token := encode(extensions.gen_random_bytes(16), 'hex');

  loop
    v_attempt := v_attempt + 1;
    v_order_number := 'MP-' || to_char(now() at time zone 'Europe/Istanbul', 'YYYYMMDD') || '-' ||
      upper(substring(encode(extensions.gen_random_bytes(3), 'hex') from 1 for 4));
    exit when not exists (select 1 from public.orders where order_number = v_order_number) or v_attempt >= 10;
  end loop;

  insert into public.orders (
    order_number,
    tracking_token,
    table_number,
    guest_count,
    note,
    status,
    subtotal_amount,
    total_amount
  )
  values (
    v_order_number,
    v_tracking_token,
    p_table_number,
    p_guest_count,
    v_note,
    'yeni',
    0,
    0
  )
  returning id, created_at into v_order_id, v_created_at;

  -- Ürünleri doğrula ve sunucu fiyatıyla ekle
  for v_elem in select * from jsonb_array_elements(p_items)
  loop
    begin
      v_item_id := (v_elem->>'menu_item_id')::uuid;
      v_qty := (v_elem->>'quantity')::integer;
    exception when others then
      raise exception 'Geçersiz ürün veya adet formatı.';
    end;

    if v_qty is null or v_qty < 1 or v_qty > 50 then
      raise exception 'Ürün adedi 1 ile 50 arasında olmalıdır.';
    end if;

    select * into v_menu_row
    from public.menu_items
    where id = v_item_id
      and is_available = true;

    if not found then
      raise exception 'Sepetteki bir ürün şu anda satışta değil veya bulunamadı.';
    end if;

    v_line_total := round(v_menu_row.price * v_qty, 2);
    v_subtotal := round(v_subtotal + v_line_total, 2);
    v_item_count := v_item_count + v_qty;

    insert into public.order_items (
      order_id,
      menu_item_id,
      item_name,
      unit_price,
      quantity,
      line_total
    )
    values (
      v_order_id,
      v_menu_row.id,
      v_menu_row.name,
      v_menu_row.price,
      v_qty,
      v_line_total
    );

    v_order_items_json := v_order_items_json || jsonb_build_array(
      jsonb_build_object(
        'item_name', v_menu_row.name,
        'unit_price', v_menu_row.price,
        'quantity', v_qty,
        'line_total', v_line_total
      )
    );
  end loop;

  if v_item_count = 0 then
    raise exception 'En az bir ürün seçmelisiniz.';
  end if;

  update public.orders
  set subtotal_amount = v_subtotal,
      total_amount = v_subtotal
  where id = v_order_id;

  return jsonb_build_object(
    'id', v_order_id,
    'order_number', v_order_number,
    'tracking_token', v_tracking_token,
    'table_number', p_table_number,
    'guest_count', p_guest_count,
    'note', v_note,
    'status', 'yeni',
    'subtotal_amount', v_subtotal,
    'total_amount', v_subtotal,
    'created_at', v_created_at,
    'updated_at', v_created_at,
    'items', v_order_items_json
  );
end;
$$;

revoke all on function public.create_cafe_order(integer, integer, text, jsonb) from public;
grant execute on function public.create_cafe_order(integer, integer, text, jsonb) to anon, authenticated;

-- B) Müşteri sipariş takip: YALNIZCA doğru sipariş numarası + takip anahtarı ile kendi siparişini görebilir!
create or replace function public.get_order_by_token(
  p_order_number text,
  p_tracking_token text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_items jsonb;
  v_review jsonb;
begin
  if p_order_number is null or p_tracking_token is null or char_length(p_tracking_token) < 16 then
    return null;
  end if;

  select * into v_order
  from public.orders
  where order_number = upper(trim(p_order_number))
    and tracking_token = trim(p_tracking_token);

  if not found then
    return null;
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'item_name', oi.item_name,
      'unit_price', oi.unit_price,
      'quantity', oi.quantity,
      'line_total', oi.line_total
    ) order by oi.created_at asc
  ), '[]'::jsonb)
  into v_items
  from public.order_items oi
  where oi.order_id = v_order.id;

  select jsonb_build_object(
    'rating', r.rating,
    'comment', r.comment,
    'created_at', r.created_at
  )
  into v_review
  from public.order_reviews r
  where r.order_id = v_order.id;

  return jsonb_build_object(
    'order_number', v_order.order_number,
    'table_number', v_order.table_number,
    'guest_count', v_order.guest_count,
    'note', v_order.note,
    'status', v_order.status,
    'subtotal_amount', v_order.subtotal_amount,
    'total_amount', v_order.total_amount,
    'created_at', v_order.created_at,
    'updated_at', v_order.updated_at,
    'items', v_items,
    'review', v_review
  );
end;
$$;

revoke all on function public.get_order_by_token(text, text) from public;
grant execute on function public.get_order_by_token(text, text) to anon, authenticated;

-- C) Yönetici sipariş durumu güncelleme (yetki kontrollü)
create or replace function public.update_order_status(
  p_order_id uuid,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Bu işlem için yönetici yetkisi gereklidir.' using errcode = '42501';
  end if;

  if p_status not in ('yeni', 'alindi', 'hazirlaniyor', 'hazirlandi', 'tamamlandi', 'iptal') then
    raise exception 'Geçersiz sipariş durumu: %', p_status;
  end if;

  update public.orders
  set status = p_status,
      updated_at = now()
  where id = p_order_id
  returning * into v_order;

  if not found then
    raise exception 'Sipariş bulunamadı.';
  end if;

  return jsonb_build_object(
    'id', v_order.id,
    'order_number', v_order.order_number,
    'status', v_order.status,
    'updated_at', v_order.updated_at
  );
end;
$$;

revoke all on function public.update_order_status(uuid, text) from public;
grant execute on function public.update_order_status(uuid, text) to authenticated;

-- D) Müşteri sipariş iptali (YALNIZCA doğru sipariş numarası + takip anahtarı ile
--    ve yalnızca sipariş henüz hazırlanmaya başlamadıysa: 'yeni' veya 'alindi')
create or replace function public.cancel_order_by_token(
  p_order_number text,
  p_tracking_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
begin
  if p_order_number is null or p_tracking_token is null or char_length(trim(p_tracking_token)) < 16 then
    raise exception 'Geçersiz sipariş numarası veya takip anahtarı.';
  end if;

  select * into v_order
  from public.orders
  where order_number = upper(trim(p_order_number))
    and tracking_token = trim(p_tracking_token)
  for update;

  if not found then
    raise exception 'Sipariş bulunamadı veya doğrulama anahtarı geçersiz.';
  end if;

  if v_order.status = 'iptal' then
    return jsonb_build_object(
      'order_number', v_order.order_number,
      'status', v_order.status,
      'updated_at', v_order.updated_at
    );
  end if;

  if v_order.status not in ('yeni', 'alindi') then
    raise exception 'Siparişiniz hazırlanmaya başlandığı veya tamamlandığı için iptal edilemez. Lütfen personelimizle iletişime geçin.';
  end if;

  update public.orders
  set status = 'iptal',
      updated_at = now()
  where id = v_order.id
  returning * into v_order;

  return jsonb_build_object(
    'order_number', v_order.order_number,
    'status', v_order.status,
    'updated_at', v_order.updated_at
  );
end;
$$;

revoke all on function public.cancel_order_by_token(text, text) from public;
grant execute on function public.cancel_order_by_token(text, text) to anon, authenticated;

-- E) Müşteri sipariş değerlendirme (YALNIZCA tamamlanmış sipariş + doğru tracking_token + tek değerlendirme)
create or replace function public.submit_order_review(
  p_order_number text,
  p_tracking_token text,
  p_rating integer,
  p_comment text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_comment text := left(coalesce(trim(p_comment), ''), 500);
  v_review public.order_reviews%rowtype;
begin
  if p_order_number is null or p_tracking_token is null or char_length(trim(p_tracking_token)) < 16 then
    raise exception 'Geçersiz sipariş numarası veya takip anahtarı.';
  end if;

  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'Lütfen 1 ile 5 arasında bir puan seçin.';
  end if;

  select * into v_order
  from public.orders
  where order_number = upper(trim(p_order_number))
    and tracking_token = trim(p_tracking_token);

  if not found then
    raise exception 'Sipariş bulunamadı veya doğrulama anahtarı geçersiz.';
  end if;

  if v_order.status <> 'tamamlandi' then
    raise exception 'Yalnızca tamamlanmış siparişler değerlendirilebilir.';
  end if;

  if exists (select 1 from public.order_reviews where order_id = v_order.id) then
    raise exception 'Bu sipariş için zaten değerlendirme yaptınız.';
  end if;

  insert into public.order_reviews (order_id, order_number, table_number, rating, comment)
  values (v_order.id, v_order.order_number, v_order.table_number, p_rating, v_comment)
  returning * into v_review;

  return jsonb_build_object(
    'rating', v_review.rating,
    'comment', v_review.comment,
    'created_at', v_review.created_at
  );
end;
$$;

revoke all on function public.submit_order_review(text, text, integer, text) from public;
grant execute on function public.submit_order_review(text, text, integer, text) to anon, authenticated;

-- F) Yönetici işletme açık/kapalı güncelleme (yetki kontrollü)
create or replace function public.set_store_status(
  p_is_open boolean,
  p_closed_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.store_settings%rowtype;
  v_msg text;
begin
  if not public.is_admin() then
    raise exception 'Bu işlem için yönetici yetkisi gereklidir.' using errcode = '42501';
  end if;

  v_msg := left(coalesce(nullif(trim(p_closed_message), ''), 'İşletmemiz şu anda kapalıdır. Açılış saatlerimizde tekrar bekleriz.'), 300);

  insert into public.store_settings (id, is_open, closed_message, updated_at)
  values (1, coalesce(p_is_open, true), v_msg, now())
  on conflict (id) do update
    set is_open = excluded.is_open,
        closed_message = case
          when p_closed_message is not null then excluded.closed_message
          else public.store_settings.closed_message
        end,
        updated_at = now()
  returning * into v_row;

  return jsonb_build_object(
    'is_open', v_row.is_open,
    'closed_message', v_row.closed_message,
    'updated_at', v_row.updated_at
  );
end;
$$;

revoke all on function public.set_store_status(boolean, text) from public;
grant execute on function public.set_store_status(boolean, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (RLS) POLİTİKALARI
-- ----------------------------------------------------------------------------

alter table public.admin_users enable row level security;
alter table public.cafe_tables enable row level security;
alter table public.menu_categories enable row level security;
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

-- admin_users: kullanıcı yalnızca kendi satırını okuyabilir
drop policy if exists "admin_users_read_self" on public.admin_users;
create policy "admin_users_read_self"
  on public.admin_users for select
  to authenticated
  using (user_id = auth.uid());

-- cafe_tables: herkes aktif masaları okuyabilir, yöneticiler yönetebilir
drop policy if exists "cafe_tables_public_read" on public.cafe_tables;
create policy "cafe_tables_public_read"
  on public.cafe_tables for select
  to anon, authenticated
  using (is_active = true or public.is_admin());

drop policy if exists "cafe_tables_admin_all" on public.cafe_tables;
create policy "cafe_tables_admin_all"
  on public.cafe_tables for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- menu_categories: herkes aktif kategorileri okuyabilir, yöneticiler yönetebilir
drop policy if exists "menu_categories_public_read" on public.menu_categories;
create policy "menu_categories_public_read"
  on public.menu_categories for select
  to anon, authenticated
  using (is_active = true or public.is_admin());

drop policy if exists "menu_categories_admin_all" on public.menu_categories;
create policy "menu_categories_admin_all"
  on public.menu_categories for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- menu_items: anon yalnızca satışta olan ürünleri görür; yöneticiler tüm ürünleri yönetir
drop policy if exists "menu_items_public_read" on public.menu_items;
create policy "menu_items_public_read"
  on public.menu_items for select
  to anon, authenticated
  using (is_available = true or public.is_admin());

drop policy if exists "menu_items_admin_insert" on public.menu_items;
create policy "menu_items_admin_insert"
  on public.menu_items for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "menu_items_admin_update" on public.menu_items;
create policy "menu_items_admin_update"
  on public.menu_items for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "menu_items_admin_delete" on public.menu_items;
create policy "menu_items_admin_delete"
  on public.menu_items for delete
  to authenticated
  using (public.is_admin());

-- orders & order_items: ANON HİÇBİR DOĞRUDAN ERİŞİME SAHİP DEĞİLDİR!
-- Müşteriler yalnızca create_cafe_order ve get_order_by_token RPC'lerini kullanır.
drop policy if exists "orders_admin_select" on public.orders;
create policy "orders_admin_select"
  on public.orders for select
  to authenticated
  using (public.is_admin());

drop policy if exists "orders_admin_update" on public.orders;
create policy "orders_admin_update"
  on public.orders for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "orders_admin_delete" on public.orders;
create policy "orders_admin_delete"
  on public.orders for delete
  to authenticated
  using (public.is_admin());

drop policy if exists "order_items_admin_select" on public.order_items;
create policy "order_items_admin_select"
  on public.order_items for select
  to authenticated
  using (public.is_admin());

-- store_settings: herkes işletme durumunu okuyabilir; yalnızca yöneticiler değiştirebilir
alter table public.store_settings enable row level security;

drop policy if exists "store_settings_public_read" on public.store_settings;
create policy "store_settings_public_read"
  on public.store_settings for select
  to anon, authenticated
  using (true);

drop policy if exists "store_settings_admin_update" on public.store_settings;
create policy "store_settings_admin_update"
  on public.store_settings for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "store_settings_admin_insert" on public.store_settings;
create policy "store_settings_admin_insert"
  on public.store_settings for insert
  to authenticated
  with check (public.is_admin());

-- order_reviews: ANON doğrudan okuyamaz/yazamaz (submit_order_review RPC kullanır);
-- yöneticiler tüm değerlendirmeleri görüntüleyebilir veya silebilir.
alter table public.order_reviews enable row level security;

drop policy if exists "order_reviews_admin_select" on public.order_reviews;
create policy "order_reviews_admin_select"
  on public.order_reviews for select
  to authenticated
  using (public.is_admin());

drop policy if exists "order_reviews_admin_delete" on public.order_reviews;
create policy "order_reviews_admin_delete"
  on public.order_reviews for delete
  to authenticated
  using (public.is_admin());

-- ----------------------------------------------------------------------------
-- 5. REALTIME YAYINI
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'store_settings'
  ) then
    alter publication supabase_realtime add table public.store_settings;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'order_reviews'
  ) then
    alter publication supabase_realtime add table public.order_reviews;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table public.orders;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'order_items'
  ) then
    alter publication supabase_realtime add table public.order_items;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'menu_items'
  ) then
    alter publication supabase_realtime add table public.menu_items;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'menu_categories'
  ) then
    alter publication supabase_realtime add table public.menu_categories;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 6. STORAGE BUCKET (ÜRÜN FOTOĞRAFLARI)
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('menu-images', 'menu-images', true)
on conflict (id) do nothing;

drop policy if exists "menu_images_public_read" on storage.objects;
create policy "menu_images_public_read"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'menu-images');

drop policy if exists "menu_images_admin_insert" on storage.objects;
create policy "menu_images_admin_insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'menu-images' and public.is_admin());

drop policy if exists "menu_images_admin_update" on storage.objects;
create policy "menu_images_admin_update"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'menu-images' and public.is_admin())
  with check (bucket_id = 'menu-images' and public.is_admin());

drop policy if exists "menu_images_admin_delete" on storage.objects;
create policy "menu_images_admin_delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'menu-images' and public.is_admin());

-- ----------------------------------------------------------------------------
-- 7. BAŞLANGIÇ VERİLERİ (MASALAR, KATEGORİLER VE MEVCUT MOREPESOKCOFFEE MENÜSÜ)
-- ----------------------------------------------------------------------------

insert into public.cafe_tables (table_number, label, capacity, is_active) values
  (1, 'Masa 1', 2, true),
  (2, 'Masa 2', 2, true),
  (3, 'Masa 3', 4, true),
  (4, 'Masa 4', 4, true),
  (5, 'Masa 5', 6, true),
  (6, 'Masa 6', 4, true)
on conflict (table_number) do update
  set label = excluded.label,
      capacity = excluded.capacity;

insert into public.menu_categories (id, title, sort_order, is_active) values
  ('sicak-kahveler', 'Sıcak Kahveler', 1, true),
  ('soguk-kahveler', 'Soğuk Kahveler', 2, true),
  ('diger-icecekler', 'Diğer İçecekler', 3, true),
  ('tatlilar', 'Tatlılar', 4, true),
  ('pastalar-atistirmaliklar', 'Pastalar ve Atıştırmalıklar', 5, true)
on conflict (id) do update
  set title = excluded.title,
      sort_order = excluded.sort_order;

-- Menü ürünlerini yalnızca tablo boşsa ekle (tekrar çalıştırıldığında yöneticinin fiyat/ürün değişikliklerini ezmez)
do $$
begin
  if not exists (select 1 from public.menu_items) then
    insert into public.menu_items (category_id, name, description, price, tag, sort_order) values
      -- Sıcak Kahveler
      ('sicak-kahveler', 'Espresso', 'Yoğun gövdeli, fındık ve bitter çikolata notalı tek shot espresso.', 85.00, null, 1),
      ('sicak-kahveler', 'Double Espresso', 'Daha güçlü bir kahve deneyimi için çift shot taze çekim espresso.', 105.00, null, 2),
      ('sicak-kahveler', 'Americano', 'Sıcak su ile dengelenmiş yumuşak içimli klasik espresso.', 110.00, null, 3),
      ('sicak-kahveler', 'Cappuccino', 'Zengin espresso üzerine kadifemsi ve yoğun süt köpüğü.', 125.00, 'Popüler', 4),
      ('sicak-kahveler', 'Cafe Latte', 'Bol buharlanmış süt ve dengeli espresso uyumu.', 130.00, null, 5),
      ('sicak-kahveler', 'Flat White', 'Çift ristretto üzerine ince mikro köpüklü ipeksi süt.', 135.00, null, 6),
      ('sicak-kahveler', 'Cortado', 'Eşit oranda espresso ve ılık sütün zarif dengesi.', 120.00, null, 7),
      ('sicak-kahveler', 'Türk Kahvesi', 'Ağır ateşte köz tadında pişirilmiş, lokum ve su eşliğinde.', 95.00, 'Klasik', 8),
      ('sicak-kahveler', 'Mocha', 'Gerçek çikolata sosu, espresso ve sıcak sütün buluşması.', 145.00, null, 9),
      ('sicak-kahveler', 'Caramel Macchiato', 'Vanilya aromalı sıcak süt, espresso ve ev yapımı karamel gezdirmesi.', 150.00, null, 10),
      ('sicak-kahveler', 'V60 Pour Over', 'Tek kökenli çekirdeklerle sipariş üzerine demlenen berrak filtre.', 145.00, 'İmza', 11),
      ('sicak-kahveler', 'Filtre Kahve', 'Günlük taze demlenmiş dengeli ve aromatik filtre kahve.', 105.00, null, 12),

      -- Soğuk Kahveler
      ('soguk-kahveler', 'Iced Latte', 'Kristal buz, soğuk süt ve taze espresso katmanları.', 135.00, 'Popüler', 1),
      ('soguk-kahveler', 'Iced Americano', 'Soğuk su ve buz üzerinde ferahlatıcı espresso lezzeti.', 115.00, null, 2),
      ('soguk-kahveler', 'Cold Brew', '18 saat soğuk demlenmiş, düşük asiditeli yumuşak kahve.', 145.00, 'İmza', 3),
      ('soguk-kahveler', 'Iced Spanish Latte', 'Karamelize süt reçeli, soğuk süt ve yoğun espresso.', 155.00, null, 4),
      ('soguk-kahveler', 'Iced Caramel Latte', 'Ev yapımı karamel şurubuyla tatlandırılmış serinletici latte.', 150.00, null, 5),
      ('soguk-kahveler', 'Iced Mocha', 'Bitter çikolata, soğuk süt ve buzlu espresso buluşması.', 150.00, null, 6),
      ('soguk-kahveler', 'Espresso Tonic', 'Buzlu tonik suyu, taze portakal kabuğu ve espresso uyumu.', 145.00, null, 7),
      ('soguk-kahveler', 'Affogato', 'Bir top vanilyalı dondurma üzerine dökülen sıcak espresso.', 155.00, null, 8),

      -- Diğer İçecekler
      ('diger-icecekler', 'Chai Tea Latte', 'Tarçın, kakule ve karanfil notalı baharatlı sütlü çay.', 140.00, 'Popüler', 1),
      ('diger-icecekler', 'Matcha Latte', 'Seremonik kalite Japon matcha çayı ve ipeksi sıcak/soğuk süt.', 160.00, 'Yeni', 2),
      ('diger-icecekler', 'Sıcak Çikolata', 'Yoğun Belçika çikolatası ve kadifemsi sıcak süt.', 140.00, null, 3),
      ('diger-icecekler', 'Beyaz Çikolata', 'Kremamsı beyaz çikolata ve ipeksi sıcak süt keyfi.', 135.00, null, 4),
      ('diger-icecekler', 'Bitki Çayı Seçkisi', 'Papatya, adaçayı, ıhlamur veya yeşil çay — cam demlikte.', 95.00, null, 5),
      ('diger-icecekler', 'Taze Nane Limonata', 'Günlük sıkılmış limon ve taze nane yapraklarıyla ev yapımı.', 115.00, null, 6),
      ('diger-icecekler', 'Ev Yapımı Soğuk Çay', 'Şeftali ve bergamot notalarıyla katkısız serinletici çay.', 110.00, null, 7),
      ('diger-icecekler', 'Zencefil & Bal İnfüzyon', 'Taze zencefil, limon dilimi ve doğal çiçek balı.', 115.00, null, 8),

      -- Tatlılar
      ('tatlilar', 'San Sebastian Cheesecake', 'Karamelize üst kabuğu ve akışkan iç dokusuyla imza tatlımız.', 195.00, 'İmza', 1),
      ('tatlilar', 'Limonlu Cheesecake', 'Taze limon kabuğu sosu ve çıtır bisküvi tabanlı hafif lezzet.', 185.00, null, 2),
      ('tatlilar', 'Fındıklı Brownie', 'Yoğun bitter çikolatalı, dışı hafif çıtır içi ıslak brownie.', 175.00, null, 3),
      ('tatlilar', 'Çilekli Magnolia', 'İpeksi muhallebi, taze çilek dilimleri ve kavrulmuş bisküvi.', 165.00, null, 4),
      ('tatlilar', 'Muzlu Magnolia', 'Vanilyalı pastacı kreması ve taze muz ile günlük hazırlanır.', 160.00, null, 5),
      ('tatlilar', 'Fırınlanmış Sütlaç', 'Hafif karamelize yüzeyiyle klasik sütlü tatlı yorumumuz.', 150.00, null, 6),
      ('tatlilar', 'Profiterol', 'Pastacı kreması dolgulu şu hamurları ve ılık çikolata sos.', 175.00, null, 7),

      -- Pastalar ve Atıştırmalıklar
      ('pastalar-atistirmaliklar', 'Klasik Tiramisu', 'Espresso ile ıslatılmış kedidili ve mascarpone kreması.', 195.00, 'Popüler', 1),
      ('pastalar-atistirmaliklar', 'Çikolatalı Yaş Pasta', 'Yumuşak kakao pandispanya ve ipeksi ganaj katmanları.', 190.00, null, 2),
      ('pastalar-atistirmaliklar', 'Frambuazlı Pasta', 'Mayhoş frambuaz püresi ve hafif vanilya kremalı dilim pasta.', 195.00, null, 3),
      ('pastalar-atistirmaliklar', 'Fıstıklı Pasta', 'Antep fıstıklı krema ve çıtır kadayıf dokunuşlu özel dilim.', 215.00, 'Özel', 4),
      ('pastalar-atistirmaliklar', 'Havuçlu Cevizli Kek', 'Tarçın aromalı, bol cevizli ve krem peynir soslu ev keki.', 145.00, null, 5),
      ('pastalar-atistirmaliklar', 'Tereyağlı Kruvasan', 'Her sabah taze pişirilen çıtır katmanlı klasik kruvasan.', 125.00, null, 6),
      ('pastalar-atistirmaliklar', 'Bademli Kruvasan', 'Badem kreması dolgulu ve file badem kaplı sıcak lezzet.', 150.00, null, 7),
      ('pastalar-atistirmaliklar', 'Ekşi Mayalı Tost', 'Eski kaşar, cheddar ve tereyağlı kızarmış ekşi maya ekmek.', 170.00, null, 8),
      ('pastalar-atistirmaliklar', 'Mozzarella & Pesto Sandviç', 'Taze mozzarella, fesleğen pesto ve kurutulmuş domates.', 185.00, null, 9),
      ('pastalar-atistirmaliklar', 'Zeytinli & Kekikli Focaccia', 'Zeytinyağlı, siyah zeytinli ve taze kekikli yumuşak focaccia.', 135.00, null, 10);
  end if;
end $$;

-- ============================================================================
-- İLK YÖNETİCİ HESABINI EKLEMEK İÇİN:
-- 1. Supabase Dashboard -> Authentication -> Users -> Add User (E-posta & Şifre)
-- 2. Aşağıdaki SQL'i kendi yönetici e-posta adresinizle düzenleyip çalıştırın:
--
-- insert into public.admin_users (user_id, email, role, is_active)
-- select id, email, 'owner', true
-- from auth.users
-- where email = 'BURAYA_YONETICI_EPOSTA_YAZIN'
-- on conflict (user_id) do update set is_active = true, role = 'owner';
-- ============================================================================
