-- golfswing: Supabase 설정 (SQL Editor에 붙여 넣고 Run)
-- 사람마다 자기 영상·작업만 보고 쓸 수 있게 한다(행 수준 보안).

create table if not exists public.swings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,                 -- 원래 파일 이름
  path text not null,                 -- 저장소 안 경로: <user_id>/<id>.mp4
  size_bytes bigint,
  duration real,
  analysis jsonb,                     -- 자세 지점·확대 범위·관절 좌표
  settings jsonb,                     -- 보정·각도·좌우 반전·그림
  created_at timestamptz not null default now()
);
alter table public.swings enable row level security;
-- 프로젝트 생성 때 "새 표 자동 API 공개"를 끄므로, 로그인한 사람에게만 직접 연다(익명 anon은 접근 불가)
revoke all on public.swings from anon;
grant select, insert, update, delete on public.swings to authenticated;
-- TRUNCATE는 행 수준 보안을 거치지 않아 남의 데이터까지 지울 수 있으므로 뺀다
revoke truncate, references, trigger on public.swings from authenticated;
drop policy if exists "own swings" on public.swings;
create policy "own swings" on public.swings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 영상 저장소(비공개). 파일 하나 최대 50MB(무료 플랜 상한)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('swings', 'swings', false, 52428800, array['video/mp4', 'video/webm', 'video/quicktime'])
on conflict (id) do nothing;

drop policy if exists "own files read" on storage.objects;
drop policy if exists "own files insert" on storage.objects;
drop policy if exists "own files delete" on storage.objects;
create policy "own files read" on storage.objects for select
  using (bucket_id = 'swings' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own files insert" on storage.objects for insert
  with check (bucket_id = 'swings' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own files delete" on storage.objects for delete
  using (bucket_id = 'swings' and (storage.foldername(name))[1] = auth.uid()::text);
