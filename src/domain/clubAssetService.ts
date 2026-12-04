import { canReopenTask, changed, commandProblem, hasOpenFlag, refused } from './clubAssets';
import type { Decision, EventDraft, Result, ServiceCommand, ServiceType, TaskRow, Working, WorkRow } from '../data/clubAssets/clubAssetContract';

function replaceTask(w: Working, task: TaskRow): Working {
  return { ...w, tasks: w.tasks.map(row => row.id === task.id ? task : row) };
}
function reopenTask(w: Working, task: TaskRow, d: Decision): Working {
  return replaceTask(w, { ...task, state: 'open', finishedOn: null, disposition: null, completionNote: null, completionAuthorId: null, updatedAt: d.at });
}
function recordedWork(w: Working, d: Decision, taskId: string | null, kind: ServiceType, input: {
  performedOn: string;
  note: string;
  costCents: number | null;
}): WorkRow {
  return {
    id: d.newId(), assetId: w.subject!.id, taskId, kind, performedOn: input.performedOn, note: input.note || null, authorId: d.actorId,
    costCents: input.costCents, costVersion: 1, voidedAt: null
  };
}
export function serviceDecision(w: Readonly<Working>, c: ServiceCommand, d: Decision): Result {
  const problem = commandProblem(w, c, d);
  if (problem)
    return refused(problem);
  const s = w.subject!, p = w.position;
  switch (c.op) {
    case 'set_meter':
    case 'correct_meter': {
      const { on, km } = c.input;
      if (s.kind !== 'vehicle' || !p || p.assetId !== s.id)
        return refused('STATE');
      if (on !== null && on > d.day)
        return refused('INVALID');
      if (p.meterOn === on && p.meterKm === km)
        return refused('STATE');
      if (c.op === 'set_meter' && p.meterOn !== null && (c.input.on < p.meterOn || c.input.km < p.meterKm))
        return refused('STATE');
      const pair = on !== null && km !== null ? { meterOn: on, meterKm: km } : { meterOn: null, meterKm: null };
      return changed({ ...w, position: { ...p, ...pair } }, {
        action: c.op, relatedId: null,
        change: { kind: 'reading', fromOn: p.meterOn, fromKm: p.meterKm, toOn: on, toKm: km }
      });
    }
    case 'flag': {
      if (hasOpenFlag(w, d.actorId, c.input.type))
        return refused('STATE');
      const t: TaskRow = {
        id: d.newId(), assetId: s.id, kind: 'flag', type: c.input.type, dueOn: null, dueKm: null, state: 'open', finishedOn: null,
        disposition: null, instruction: null, instructionAuthorId: null, completionNote: null, completionAuthorId: null,
        authorId: d.actorId, createdAt: d.at, updatedAt: d.at
      };
      return changed({ ...w, tasks: [...w.tasks, t] }, { action: 'flag', relatedId: t.id, change: { kind: 'flag', type: t.type } });
    }
    case 'add_task':
    case 'edit_task': {
      const { type, instruction, dueOn, dueKm } = c.input;
      if (dueKm !== null && s.kind !== 'vehicle')
        return refused('INVALID');
      const old = c.op === 'edit_task' ? w.tasks.find(t => t.assetId === s.id && t.id === c.input.taskId) : undefined;
      if (c.op === 'edit_task' && (old?.kind !== 'service' || old.state !== 'open'))
        return refused('STATE');
      const text = instruction || null;
      if (old && old.type === type && old.dueOn === dueOn && old.dueKm === dueKm && old.instruction === text)
        return refused('STATE');
      // Editing thresholds alone preserves the original instruction's erasure attribution.
      const author = text === null ? null : old?.instruction === text ? old.instructionAuthorId : d.actorId;
      const triggers = dueOn === null ? { dueOn: null, dueKm } : { dueOn, dueKm };
      const t: TaskRow = {
        id: old?.id ?? d.newId(), assetId: s.id, kind: 'service', type, ...triggers, instruction: text, instructionAuthorId: author,
        state: 'open', finishedOn: null, disposition: null, completionNote: null, completionAuthorId: null, authorId: old ? old.authorId : d.actorId,
        createdAt: old?.createdAt ?? d.at, updatedAt: d.at
      };
      const next = old ? replaceTask(w, t) : { ...w, tasks: [...w.tasks, t] };
      return changed(next, { action: c.op, relatedId: t.id, change: { kind: 'schedule', fromOn: old?.dueOn ?? null, fromKm: old?.dueKm ?? null, toOn: dueOn, toKm: dueKm } });
    }
    case 'log_work': {
      if (c.input.performedOn > d.day)
        return refused('INVALID');
      const row = recordedWork(w, d, null, c.input.type, c.input);
      return changed({ ...w, work: [...w.work, row] }, { action: 'log_work', relatedId: row.id, change: { kind: 'work', on: row.performedOn, reason: 'logged' } });
    }
    case 'set_work_cost':
    case 'void_work': {
      const row = w.work.find(r => r.assetId === s.id && r.id === c.input.workId);
      if (!row || row.voidedAt !== null)
        return refused('STATE');
      if (c.op === 'set_work_cost') {
        const { costCents, expectedCostVersion } = c.input;
        if (row.costVersion !== expectedCostVersion)
          return refused('STALE');
        if (row.costCents === costCents)
          return refused('STATE');
        const costVersion = row.costVersion + 1;
        if (!Number.isSafeInteger(costVersion))
          return refused('STATE');
        const work = w.work.map(r => r === row ? { ...r, costCents, costVersion } : r);
        return { kind: 'cost', workId: row.id, costVersion, next: { ...w, work } };
      }
      const next = { ...w, work: w.work.map(r => r === row ? { ...r, voidedAt: d.at } : r) };
      const event: EventDraft = { action: 'void_work', relatedId: row.id, change: { kind: 'work', on: row.performedOn, reason: 'voided' } };
      if (row.taskId === null)
        return changed(next, event);
      const task = w.tasks.find(t => t.id === row.taskId && t.assetId === s.id);
      if (task?.kind !== 'service' || task.state !== 'done')
        return refused('STATE');
      return changed(reopenTask(next, task, d), event, { action: 'reopen', relatedId: task.id, change: { kind: 'decision', on: d.day, reason: 'corrected' } });
    }
    default: {
      const task = w.tasks.find(t => t.assetId === s.id && t.id === c.input.taskId);
      if (!task)
        return refused('STATE');
      if (c.op === 'reopen') {
        if (!canReopenTask(w, task))
          return refused('STATE');
        return changed(reopenTask(w, task, d), { action: 'reopen', relatedId: task.id, change: { kind: 'decision', on: d.day, reason: 'corrected' } });
      }
      if (task.state !== 'open')
        return refused('STATE');
      if (c.op === 'dismiss') {
        const disposition = c.input.reason;
        return changed(replaceTask(w, { ...task, state: 'dismissed', finishedOn: null, disposition, updatedAt: d.at }), { action: 'dismiss', relatedId: task.id, change: { kind: 'decision', on: d.day, reason: disposition } });
      }
      if (c.op === 'resolve_flag') {
        if (task.kind !== 'flag')
          return refused('STATE');
        const { on, reason } = c.input;
        if (on > d.day)
          return refused('INVALID');
        return changed(replaceTask(w, { ...task, state: 'resolved', finishedOn: on, disposition: reason, updatedAt: d.at }), { action: 'resolve_flag', relatedId: task.id, change: { kind: 'decision', on, reason } });
      }
      if (task.kind !== 'service' || w.work.some(r => r.taskId === task.id && r.voidedAt === null))
        return refused('STATE');
      if (c.input.performedOn > d.day)
        return refused('INVALID');
      const note = s.source === 'rusty_bus' ? c.input.note || null : null;
      const completed = replaceTask(w, {
        ...task, state: 'done', finishedOn: c.input.performedOn, disposition: null, completionNote: note,
        completionAuthorId: note === null ? null : d.actorId, updatedAt: d.at
      });
      const next = s.source === 'managed' ? { ...completed, work: [...w.work, recordedWork(w, d, task.id, task.type, c.input)] } : completed;
      return changed(next, { action: 'finish_task', relatedId: task.id, change: { kind: 'decision', on: c.input.performedOn, reason: 'service_done' } });
    }
  }
}
