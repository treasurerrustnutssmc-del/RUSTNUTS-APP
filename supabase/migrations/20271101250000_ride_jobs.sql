-- Optional member-only ride checklist; crew and briefing remain their existing sources.
create table private.ride_jobs (
 id uuid primary key,
 ride_id uuid not null references public.rides(id) on delete cascade,
 description text not null check (char_length(description) between 1 and 300),
 assignee_id uuid references public.members(id) on delete set null,
 due_on date,
 state text not null check (state in ('open','done','cancelled')),
 version integer not null check (version>0),
 created_by uuid references public.members(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_by uuid references public.members(id) on delete set null,
 updated_at timestamptz not null default now(),
 completed_by uuid references public.members(id) on delete set null,
 completed_at timestamptz,
 check ((state='done') = (completed_at is not null))
);
create index ride_jobs_ride on private.ride_jobs(ride_id,created_at,id);
create index ride_jobs_assignee on private.ride_jobs(assignee_id) where assignee_id is not null;
create index ride_jobs_created_by on private.ride_jobs(created_by) where created_by is not null;
create index ride_jobs_updated_by on private.ride_jobs(updated_by) where updated_by is not null;
create index ride_jobs_completed_by on private.ride_jobs(completed_by) where completed_by is not null;
alter table private.ride_jobs enable row level security;
revoke all on private.ride_jobs from public,anon,authenticated;

create function private.ride_job_json(j private.ride_jobs) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_build_object('id',j.id,'rideId',j.ride_id,'description',j.description,
  'assigneeId',j.assignee_id,'dueOn',j.due_on,'state',j.state,'version',j.version,
  'createdBy',j.created_by,'createdAt',j.created_at,'updatedBy',j.updated_by,'updatedAt',j.updated_at,
  'completedBy',j.completed_by,'completedAt',j.completed_at);
$$;
revoke all on function private.ride_job_json(private.ride_jobs) from public,anon,authenticated;

create function private.ride_jobs_list(p_ride uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.is_approved_member() or not exists(select 1 from public.rides where id=p_ride)
 then raise exception using errcode='42501',message='These ride jobs are unavailable.';end if;
 return coalesce((select jsonb_agg(private.ride_job_json(j) order by j.created_at,j.id) from private.ride_jobs j where j.ride_id=p_ride),'[]'::jsonb);
end $$;

-- One implementation owns locks, version checks, input checks and truthful completion evidence.
create function private.ride_jobs_write(p_ride uuid,p_job uuid,p_expected_version integer,
 p_description text,p_assignee uuid,p_due_on text,p_state text,p_complete boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();j private.ride_jobs%rowtype;new_description text;new_due date;at_time timestamptz;manager boolean;
begin
 if me is null then raise exception using errcode='42501',message='These ride jobs are unavailable.';end if;
 -- Locking the held view recursively SHARE-locks its positions storage, including rows outside
 -- the view. Revocations finish before this write, or wait for it; manages_ride below still
 -- decides authority through the held/duty/club-wide views (including acting expiry).
 lock table private.held_positions in share mode;
 perform id from public.rides where id=p_ride for share;
 if not found then raise exception using errcode='42501',message='These ride jobs are unavailable.';end if;
 -- Serializes creations using the same client UUID as well as edits to an existing job.
 perform pg_advisory_xact_lock(hashtextextended('ride-job:'||coalesce(p_job::text,''),0));
 select * into j from private.ride_jobs where id=p_job for update;
 perform id from public.members where id in (me,p_assignee,j.assignee_id) order by id for share;
 if not private.is_approved_member() then raise exception using errcode='42501',message='These ride jobs are unavailable.';end if;
 manager:=private.manages_ride(p_ride);
 if p_complete is not true and not manager then raise exception using errcode='42501',message='Only this ride’s managers can change jobs.';end if;
 if p_job is null or p_expected_version is null or p_expected_version<0
  or (j.id is null and p_expected_version<>0) or (j.id is not null and (j.ride_id<>p_ride or j.version<>p_expected_version))
 then raise exception using errcode='40001',message='This job changed. Refresh the list before trying again.';end if;
 at_time:=clock_timestamp();
 if p_complete then
  if j.id is null or j.state<>'open' or (not manager and j.assignee_id is distinct from me)
  then raise exception using errcode='42501',message='Only the current assignee or a ride manager can complete an open job.';end if;
  update private.ride_jobs set state='done',version=version+1,updated_by=me,updated_at=at_time,completed_by=me,completed_at=at_time where id=p_job;
  return p_job;
 end if;
 new_description:=private.trim_like_app(coalesce(p_description,''));
 if char_length(new_description) not between 1 and 300 or p_description ~ U&'[\0001-\001F\007F-\009F]'
 then raise exception using errcode='22023',message='Enter a description of 1–300 characters without control characters.';end if;
 if p_assignee is not null and not exists(select 1 from public.members where id=p_assignee and approval='approved' and status<>'family')
  and not (p_state is not distinct from 'cancelled' and j.id is not null and j.assignee_id is not distinct from p_assignee)
 then raise exception using errcode='22023',message='Choose a current approved member or leave the job unassigned.';end if;
 if p_due_on is not null then
  begin
   if p_due_on !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise invalid_datetime_format;end if;
   new_due:=p_due_on::date;
   if to_char(new_due,'YYYY-MM-DD')<>p_due_on then raise invalid_datetime_format;end if;
  exception when invalid_datetime_format or datetime_field_overflow then
   raise exception using errcode='22023',message='Enter a real due date or leave it blank.';
  end;
 end if;
 if p_state is null or p_state not in ('open','done','cancelled') then raise exception using errcode='22023',message='Choose Open, Done or Cancelled.';end if;
 if j.state='done' and p_state='done' and (j.description is distinct from new_description or j.assignee_id is distinct from p_assignee or j.due_on is distinct from new_due)
 then raise exception using errcode='22023',message='Reopen this job before changing its completed details.';end if;
 if j.id is null then
  insert into private.ride_jobs(id,ride_id,description,assignee_id,due_on,state,version,created_by,created_at,updated_by,updated_at,completed_by,completed_at)
  values(p_job,p_ride,new_description,p_assignee,new_due,p_state,1,me,at_time,me,at_time,case when p_state='done' then me end,case when p_state='done' then at_time end);
 else
  update private.ride_jobs set description=new_description,assignee_id=p_assignee,due_on=new_due,state=p_state,version=version+1,updated_by=me,updated_at=at_time,
   completed_by=case when p_state='done' then case when j.state='done' then j.completed_by else me end end,
   completed_at=case when p_state='done' then case when j.state='done' then j.completed_at else at_time end end where id=p_job;
 end if;
 return p_job;
end $$;

create function public.list_ride_jobs(p_ride uuid) returns jsonb language sql security invoker set search_path='' as $$select private.ride_jobs_list(p_ride)$$;
create function public.save_ride_job(p_ride uuid,p_job uuid,p_expected_version integer,p_description text,p_assignee uuid,p_due_on text,p_state text)
returns uuid language sql security invoker set search_path='' as $$select private.ride_jobs_write(p_ride,p_job,p_expected_version,p_description,p_assignee,p_due_on,p_state,false)$$;
create function public.complete_ride_job(p_ride uuid,p_job uuid,p_expected_version integer)
returns uuid language sql security invoker set search_path='' as $$select private.ride_jobs_write(p_ride,p_job,p_expected_version,null,null,null,null,true)$$;
revoke all on function private.ride_jobs_list(uuid),private.ride_jobs_write(uuid,uuid,integer,text,uuid,text,text,boolean),
 public.list_ride_jobs(uuid),public.save_ride_job(uuid,uuid,integer,text,uuid,text,text),public.complete_ride_job(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function private.ride_jobs_list(uuid),private.ride_jobs_write(uuid,uuid,integer,text,uuid,text,text,boolean),
 public.list_ride_jobs(uuid),public.save_ride_job(uuid,uuid,integer,text,uuid,text,text),public.complete_ride_job(uuid,uuid,integer) to authenticated;
