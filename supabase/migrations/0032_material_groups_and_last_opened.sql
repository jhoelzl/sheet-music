-- Share a teaching material with one or more lesson groups, and track when it was last opened.
create table public.sm_material_groups (
  material_id uuid not null references public.sm_teaching_materials(id) on delete cascade,
  group_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  primary key (material_id, group_id),
  foreign key (group_id, user_id) references public.sm_lesson_groups (id, user_id) on delete cascade
);

create index on public.sm_material_groups (group_id);

alter table public.sm_material_groups enable row level security;
create policy "own material groups" on public.sm_material_groups for all
  using (exists (select 1 from public.sm_teaching_materials m where m.id = material_id and m.user_id = auth.uid())
    and exists (select 1 from public.sm_lesson_groups g where g.id = group_id and g.user_id = auth.uid()))
  with check (exists (select 1 from public.sm_teaching_materials m where m.id = material_id and m.user_id = auth.uid())
    and exists (select 1 from public.sm_lesson_groups g where g.id = group_id and g.user_id = auth.uid()));

-- Recently used documents: opening a material records the time it was last opened.
alter table public.sm_teaching_materials add column last_opened_at timestamptz;
