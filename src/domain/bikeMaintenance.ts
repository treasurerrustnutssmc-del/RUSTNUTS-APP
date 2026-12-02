import type { Bike } from './types';
import { isRealIsoDate } from './dates';
export type MaintenanceWorkInput = { performedOn: string; kind: 'service'|'repair'|'parts'|'inspection'|'other'; summary: string; odometerKm: number|null; parts: string; notes: string };
export type MaintenanceTaskInput = { title: string; dueOn: string|null; dueKm: number|null };
export type MaintenanceReadingInput = { odometerKm: number; observedOn: string; correction: boolean };
export type MaintenanceBook = { id: string; ownerId: string; bikeId: string|null; make: string; model: string; year: number|null; nickname: string|null; archivedAt: string|null; odometerKm: number|null; odometerOn: string|null; revision: number; createdAt: string; updatedAt: string; taskSummary: { open: number; due: number; readingNeeded: number } };
export type MaintenanceEntry = MaintenanceWorkInput & { id: string; bookId: string; revision: number; createdAt: string; updatedAt: string };
export type MaintenanceTask = MaintenanceTaskInput & { id: string; bookId: string; completedAt: string|null; revision: number; createdAt: string; updatedAt: string };
export type MaintenancePage<T> = { items: T[]; nextCursor: string|null };
export type MaintenanceReceipt = { requestId: string; outcome: 'saved'|'removed'; entryId: string|null; taskId: string|null };
export type MaintenanceDueState = { state: 'completed'|'paused'|'due'|'reading_needed'|'upcoming'; daysRemaining: number|null; kmRemaining: number|null; readingMissing: boolean };
export const MAINTENANCE_KINDS = ['service','repair','parts','inspection','other'] as const;
export const MAINTENANCE_GONE = 'This service history is unavailable.';
export const MAINTENANCE_WRITE = 'Only approved owners can add or change service history.';
export const MAINTENANCE_ARCHIVED = 'This bike was removed. You can read or delete its history.';
export const MAINTENANCE_CHANGED = 'This record changed. Refresh it and try again.';
export const MAINTENANCE_CONFLICT = 'This request was already used. Check your service history.';
export const MAINTENANCE_ACCOUNT = 'Your account changed. Open Service history again.';
export const MAINTENANCE_CURSOR = 'That page is no longer valid. Refresh the list.';
export type MaintenanceErrorCode = 'invalid'|'unavailable'|'changed'|'retry_conflict'|'removed'|'uncertain'|'account_changed';
export class MaintenanceError extends Error { constructor(message: string, readonly code: MaintenanceErrorCode) { super(message); } }
export const maintenanceKm = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 2000000;
const clean = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
const length = (value: string) => Array.from(value).length;
export const cleanMaintenanceWork = (i: MaintenanceWorkInput): MaintenanceWorkInput => ({performedOn:i.performedOn,kind:i.kind,summary:clean(i.summary),odometerKm:i.odometerKm,parts:clean(i.parts),notes:clean(i.notes)});
export const cleanMaintenanceTask = (i: MaintenanceTaskInput): MaintenanceTaskInput => ({title:clean(i.title),dueOn:i.dueOn,dueKm:i.dueKm});
export function maintenanceWorkProblem(i: MaintenanceWorkInput, today: string): string|null {
  if (!isRealIsoDate(i.performedOn) || i.performedOn > today) return 'Choose a work date today or earlier.';
  if (!MAINTENANCE_KINDS.includes(i.kind)) return 'Choose a kind of work.';
  if (length(clean(i.summary)) < 1 || length(clean(i.summary)) > 120) return 'Describe the work in 1 to 120 characters.';
  if (i.odometerKm !== null && !maintenanceKm(i.odometerKm)) return 'Enter whole kilometres from 0 to 2,000,000.';
  if (length(clean(i.parts)) > 1000) return 'Keep the parts to 1,000 characters at most.';
  if (length(clean(i.notes)) > 2000) return 'Keep the notes to 2,000 characters at most.';
  return null;
}
export function maintenanceTaskProblem(i: MaintenanceTaskInput): string|null {
  if (length(clean(i.title)) < 1 || length(clean(i.title)) > 120) return 'Name the task in 1 to 120 characters.';
  if (i.dueOn === null && i.dueKm === null) return 'Choose a due date, kilometres, or both.';
  if (i.dueOn !== null && !isRealIsoDate(i.dueOn)) return 'Choose a real due date.';
  if (i.dueKm !== null && !maintenanceKm(i.dueKm)) return 'Enter whole kilometres from 0 to 2,000,000.';
  return null;
}
export function maintenanceReadingProblem(i: MaintenanceReadingInput, b: MaintenanceBook, today: string): string|null {
  if (!maintenanceKm(i.odometerKm)) return 'Enter whole kilometres from 0 to 2,000,000.';
  if (!isRealIsoDate(i.observedOn) || i.observedOn > today) return 'Choose a reading date today or earlier.';
  if (!i.correction && (b.odometerKm !== null && i.odometerKm < b.odometerKm || b.odometerOn !== null && i.observedOn < b.odometerOn)) return 'Confirm that you are correcting the current reading.';
  return null;
}
export function maintenanceDueState(t: MaintenanceTask, b: MaintenanceBook, today: string): MaintenanceDueState {
  const daysRemaining = t.dueOn === null ? null : Math.round((Date.parse(`${t.dueOn}T00:00:00Z`)-Date.parse(`${today}T00:00:00Z`))/86400000);
  const kmRemaining = t.dueKm === null || b.odometerKm === null ? null : t.dueKm-b.odometerKm;
  const readingMissing = t.dueKm !== null && b.odometerKm === null;
  return {state:t.completedAt?'completed':b.archivedAt?'paused':daysRemaining!==null&&daysRemaining<=0||kmRemaining!==null&&kmRemaining<=0?'due':readingMissing?'reading_needed':'upcoming',daysRemaining,kmRemaining,readingMissing};
}
export const maintenanceBikeLabel = (bike: Pick<Bike,'make'|'model'|'year'|'nickname'>): string => bike.nickname || [bike.year,bike.make,bike.model].filter(Boolean).join(' ');
export function canonicalMaintenanceInput(operation: 'work'|'task', bookId: string, input: MaintenanceWorkInput|MaintenanceTaskInput, completion?: {taskId:string;revision:number}): string {
  return JSON.stringify({operation,bookId,input:operation==='work'?cleanMaintenanceWork(input as MaintenanceWorkInput):cleanMaintenanceTask(input as MaintenanceTaskInput),completion:completion??null});
}
export interface MaintenanceApi {
  listBooks(): Promise<MaintenanceBook[]>;
  openBike(bikeId: string): Promise<MaintenanceBook>;
  book(bookId: string): Promise<MaintenanceBook|null>;
  entries(bookId: string, cursor?: string): Promise<MaintenancePage<MaintenanceEntry>>;
  tasks(bookId: string, cursor?: string): Promise<MaintenancePage<MaintenanceTask>>;
  recordWork(bookId: string, requestId: string, input: MaintenanceWorkInput, complete?: {taskId:string;revision:number}): Promise<MaintenanceReceipt>;
  editWork(entryId: string, revision: number, input: MaintenanceWorkInput): Promise<MaintenanceEntry>;
  createTask(bookId: string, requestId: string, input: MaintenanceTaskInput): Promise<MaintenanceReceipt>;
  editTask(taskId: string, revision: number, input: MaintenanceTaskInput): Promise<MaintenanceTask>;
  setReading(bookId: string, revision: number, input: MaintenanceReadingInput): Promise<MaintenanceBook>;
  removeEntry(entryId: string, revision: number): Promise<void>;
  removeTask(taskId: string, revision: number): Promise<void>;
  eraseBook(bookId: string, revision: number): Promise<void>;
}
