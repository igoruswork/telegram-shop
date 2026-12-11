-- Legacy rows and clients may omit checkout_id. A retry with the same
-- checkout_id cannot create another order, even if the first response was lost.
alter table public.orders add column if not exists checkout_id uuid;
create unique index if not exists orders_checkout_id_uidx
  on public.orders (checkout_id) where checkout_id is not null;
