'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, FolderPlus, Loader2, Plus } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { messageOf } from '@/lib/api/call';
import { ws, type Member } from '@/lib/workspace/client';
import { cn } from '@/lib/utils';
import { Empty, Field, Note, PageHead, selectClass, useWsT, type T } from './ui';

type Project = { id: string; name: string; status: string; due_date: string | null; total?: number; done?: number; overdue?: number };
type Task = {
  id: string; title: string; status: string; priority: string; assignee_id: number | null; start_date: string | null; due_date: string | null;
  overdue: boolean; source: string; project: { id: string; name: string } | null; subtasks: { total: number; done: number }; blocked_by: number;
};

const COLUMNS = ['todo', 'in_progress', 'review', 'done'] as const;
const colLabel = (s: string, t: T) => ({ todo: t('للعمل', 'To do'), in_progress: t('قيد التنفيذ', 'In progress'), review: t('مراجعة', 'Review'), done: t('منجزة', 'Done'), cancelled: t('ملغاة', 'Cancelled') })[s] ?? s;
const prioLabel = (p: string, t: T) => ({ low: t('منخفضة', 'Low'), normal: t('عادية', 'Normal'), high: t('عالية', 'High'), urgent: t('عاجلة', 'Urgent') })[p] ?? p;

/** Projects and tasks: a board per project, "my tasks", overdue, and a simple timeline. */
export function ProjectsApp() {
  const { t, en } = useWsT();
  const [projects, setProjects] = useState<Project[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [view, setView] = useState<string>('mine'); // a project id, or mine / overdue / timeline
  const [tasks, setTasks] = useState<Task[]>([]);
  const [newProject, setNewProject] = useState('');
  const [form, setForm] = useState({ title: '', assignee_id: '', due_date: '', priority: 'normal' });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const loadProjects = useCallback(async () => {
    const data = await ws<{ projects: Project[]; members: Member[] }>('projects');
    setProjects(data.projects); setMembers(data.members);
  }, []);

  const loadTasks = useCallback(async (v: string) => {
    try {
      const path = ['mine', 'overdue', 'timeline'].includes(v) ? `projects/tasks?view=${v}` : `projects/${v}`;
      setTasks((await ws<{ tasks: Task[] }>(path)).tasks);
    } catch (e) { setNote({ ok: false, text: messageOf(e) }); }
  }, []);

  useEffect(() => { loadProjects().catch((e) => setNote({ ok: false, text: messageOf(e) })); }, [loadProjects]);
  useEffect(() => { void loadTasks(view); }, [view, loadTasks]);

  const run = async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true); setNote(null);
    try { await work(); if (done) setNote({ ok: true, text: done }); await Promise.all([loadTasks(view), loadProjects()]); } catch (e) { setNote({ ok: false, text: messageOf(e) }); }
    setBusy(false);
  };

  const isProject = !['mine', 'overdue', 'timeline'].includes(view);
  const name = (id: number | null) => members.find((m) => m.id === id)?.name ?? t('غير مسندة', 'Unassigned');

  const card = (task: Task, withMove: boolean) => {
    const i = COLUMNS.indexOf(task.status as (typeof COLUMNS)[number]);
    return (
      <li key={task.id} className="flex flex-col gap-2 rounded-[14px] bg-glass p-3 shadow-raised-sm">
        <p className="text-sm font-medium leading-6">{task.title}</p>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-mist">
          <span className="min-w-0 flex-1 truncate">{name(task.assignee_id)}{!isProject && task.project ? ` · ${task.project.name}` : ''}</span>
          {task.due_date && <NeuroPill tone={task.overdue ? 'danger' : 'neutral'}>{task.due_date}</NeuroPill>}
          {task.priority !== 'normal' && <NeuroPill tone={task.priority === 'urgent' || task.priority === 'high' ? 'warning' : 'neutral'}>{prioLabel(task.priority, t)}</NeuroPill>}
          {task.blocked_by > 0 && <NeuroPill tone="warning">{t('بانتظار مهام أخرى', 'Waiting on other tasks')}</NeuroPill>}
          {task.subtasks.total > 0 && <span>{task.subtasks.done}/{task.subtasks.total}</span>}
          {task.source === 'automation' && <NeuroPill tone="info">{t('آلية', 'Automated')}</NeuroPill>}
        </div>
        {withMove && (
          <div className="flex justify-between gap-2">
            {/* RTL: the next column is to the left. */}
            <NeuroButton className="min-h-8 px-2" disabled={busy || i <= 0} aria-label={t('إلى العمود السابق', 'To the previous column')}
              onClick={() => void run(() => ws(`projects/tasks/${task.id}/move`, 'POST', { status: COLUMNS[i - 1], position: 0 }))}>{en ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</NeuroButton>
            <NeuroButton className="min-h-8 px-2" disabled={busy || i < 0 || i >= COLUMNS.length - 1} aria-label={t('إلى العمود التالي', 'To the next column')}
              onClick={() => void run(() => ws(`projects/tasks/${task.id}/move`, 'POST', { status: COLUMNS[i + 1], position: 0 }))}>{en ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}</NeuroButton>
          </div>
        )}
      </li>
    );
  };

  // Timeline: five weeks from this week's Monday, one bar per dated task.
  const timeline = () => {
    const start = new Date(); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    const days = 35;
    const pos = (iso: string) => Math.round((Date.parse(`${iso}T00:00:00`) - start.getTime()) / 86400000);
    const rows = tasks.filter((x) => x.due_date || x.start_date);
    if (rows.length === 0) return <Empty>{t('لا توجد مهام بتواريخ.', 'No tasks with dates.')}</Empty>;
    return (
      <div className="relative flex flex-col gap-1.5 overflow-x-auto">
        {rows.map((x) => {
          const from = Math.max(0, pos(x.start_date ?? x.due_date!));
          const to = Math.min(days - 1, pos(x.due_date ?? x.start_date!));
          const visible = to >= 0 && from <= days - 1;
          return (
            <div key={x.id} className="grid min-w-[36rem] grid-cols-[12rem_1fr] items-center gap-2 text-xs">
              <span className="truncate">{x.title}</span>
              <div className="relative h-6 rounded-full bg-tint/5">
                {visible && <span className={cn('absolute top-1 h-4 rounded-full', x.overdue ? 'bg-red-400/70' : x.status === 'done' ? 'bg-emerald-400/60' : 'bg-accent/70')}
                  style={{ insetInlineStart: `${(from / days) * 100}%`, width: `${(Math.max(1, to - from + 1) / days) * 100}%` }} title={`${x.start_date ?? ''} → ${x.due_date ?? ''}`} />}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHead title={t('المشاريع والمهام', 'Projects and tasks')} lead={t('لوحة لكل مشروع، ومهامك، والمتأخرة، والجدول الزمني. وكيل المشاريع ينشئ المهام من المحاضر ويتابع الاستحقاق.', 'A board per project, your tasks, overdue work and a timeline. The projects agent creates tasks from minutes and follows due dates.')} />
      <Note note={note} />
      <div className="grid gap-5 lg:grid-cols-[16rem_1fr]">
        <NeuroCard className="flex flex-col gap-2 self-start">
          {[['mine', t('مهامي', 'My tasks')], ['overdue', t('المتأخرة', 'Overdue')], ['timeline', t('الجدول الزمني', 'Timeline')]].map(([key, label]) => (
            <NeuroButton key={key} active={view === key} className="justify-start" onClick={() => setView(key)}>{label}</NeuroButton>
          ))}
          <h2 className="mt-2 text-sm font-semibold text-mist">{t('المشاريع', 'Projects')}</h2>
          <ul className="flex flex-col gap-1">
            {projects.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => setView(p.id)} className={cn('w-full rounded-[12px] px-3 py-2 text-start text-sm', view === p.id ? 'bg-accent/10 text-accent' : 'hover:bg-tint/5')}>
                  <span className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate">{p.name}</span><span className="shrink-0 text-xs text-mist">{p.total ? Math.round(((p.done ?? 0) / p.total) * 100) : 0}%</span></span>
                  {(p.overdue ?? 0) > 0 && <span className="text-xs text-red-300">{p.overdue} {t('متأخرة', 'overdue')}</span>}
                </button>
              </li>
            ))}
          </ul>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newProject.trim()) void run(async () => { const p = await ws<Project>('projects', 'POST', { name: newProject.trim() }); setNewProject(''); setView(p.id); }, t('أُنشئ المشروع.', 'Project created.')); }}>
            <NeuroInput value={newProject} onChange={(e) => setNewProject(e.target.value)} placeholder={t('مشروع جديد', 'New project')} aria-label={t('اسم المشروع الجديد', 'New project name')} />
            <NeuroButton type="submit" disabled={busy} aria-label={t('إنشاء المشروع', 'Create project')}><FolderPlus className="h-4 w-4" aria-hidden /></NeuroButton>
          </form>
        </NeuroCard>

        <div className="flex min-w-0 flex-col gap-4">
          <NeuroCard>
            <form className="grid gap-3 sm:grid-cols-2 sm:items-end 2xl:grid-cols-[1fr_10rem_9rem_8rem_auto]" onSubmit={(e) => {
              e.preventDefault();
              if (!form.title.trim()) return;
              void run(async () => {
                await ws('projects/tasks', 'POST', { title: form.title.trim(), project: isProject ? view : null, assignee_id: form.assignee_id || (view === 'mine' ? 'me' : null), due_date: form.due_date || null, priority: form.priority });
                setForm({ ...form, title: '', due_date: '' });
              }, t('أُضيفت المهمة.', 'Task added.'));
            }}>
              <Field className="sm:col-span-2 2xl:col-span-1" label={t('مهمة جديدة', 'New task')}><NeuroInput value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
              <Field label={t('المسؤول', 'Assignee')}>
                <select className={selectClass} value={form.assignee_id} onChange={(e) => setForm({ ...form, assignee_id: e.target.value })}>
                  <option value="">{view === 'mine' ? t('أنا', 'Me') : t('غير مسندة', 'Unassigned')}</option>
                  {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </Field>
              <Field label={t('الاستحقاق', 'Due')}><NeuroInput type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></Field>
              <Field label={t('الأولوية', 'Priority')}>
                <select className={selectClass} value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                  {['low', 'normal', 'high', 'urgent'].map((p) => <option key={p} value={p}>{prioLabel(p, t)}</option>)}
                </select>
              </Field>
              <NeuroButton type="submit" tone="primary" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}{t('إضافة', 'Add')}</NeuroButton>
            </form>
          </NeuroCard>

          {view === 'timeline' ? <NeuroCard>{timeline()}</NeuroCard> : isProject ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {COLUMNS.map((col) => (
                <section key={col} className="flex flex-col gap-2 rounded-[18px] p-3 shadow-well">
                  <h3 className="flex items-center justify-between text-sm font-semibold"><span>{colLabel(col, t)}</span><span className="text-mist">{tasks.filter((x) => x.status === col).length}</span></h3>
                  <ul className="flex flex-col gap-2">{tasks.filter((x) => x.status === col).map((x) => card(x, true))}</ul>
                </section>
              ))}
            </div>
          ) : (
            <NeuroCard>
              {tasks.length === 0 ? <Empty>{view === 'mine' ? t('لا توجد مهام مفتوحة لك.', 'You have no open tasks.') : t('لا توجد مهام متأخرة.', 'Nothing is overdue.')}</Empty>
                : <ul className="grid gap-2 md:grid-cols-2">{tasks.map((x) => card(x, true))}</ul>}
            </NeuroCard>
          )}
        </div>
      </div>
    </div>
  );
}
