-- =====================================================================
-- Benni Cafés · 04 · Fotos (Storage)
-- Bucket público: qualquer um vê a foto pelo endereço (é o site).
-- Só o dono envia, troca ou apaga. Só imagem, até 5 MB.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "fotos: dono envia" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fotos' and (select privado.e_admin()));

create policy "fotos: dono troca" on storage.objects
  for update to authenticated
  using (bucket_id = 'fotos' and (select privado.e_admin()))
  with check (bucket_id = 'fotos' and (select privado.e_admin()));

create policy "fotos: dono apaga" on storage.objects
  for delete to authenticated
  using (bucket_id = 'fotos' and (select privado.e_admin()));

-- O painel lista as fotos já enviadas para reaproveitar.
-- (Bucket público dispensa policy de leitura para abrir a foto pelo link.)
create policy "fotos: dono lista" on storage.objects
  for select to authenticated
  using (bucket_id = 'fotos' and (select privado.e_admin()));
