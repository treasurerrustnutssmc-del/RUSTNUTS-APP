import type { Working } from './clubAssetContract';

export function referencesServiceAuthor(w: Working, id: string): boolean {
  return w.tasks.some(t => t.authorId === id || t.instructionAuthorId === id || t.completionAuthorId === id) ||
    w.work.some(row => row.authorId === id);
}

export function scrubServiceAuthor(w: Working, id: string): Pick<Working, 'tasks' | 'work'> {
  const tasks = w.tasks.map(t => ({
    ...t,
    authorId: t.authorId === id ? null : t.authorId,
    ...(t.instructionAuthorId === id && { instruction: null, instructionAuthorId: null }),
    ...(t.completionAuthorId === id && { completionNote: null, completionAuthorId: null }),
  }));
  const work = w.work.map(row => row.authorId === id ? { ...row, authorId: null, note: null } : row);
  return { tasks, work };
}
