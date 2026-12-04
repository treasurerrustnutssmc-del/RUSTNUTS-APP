import { maintenanceBikeLabel, maintenanceDueState, type MaintenanceBook, type MaintenanceTask, type MaintenanceDueState } from './bikeMaintenance';
import { isRealIsoDate } from './dates';

export type ServiceReminderSnapshot = { book: MaintenanceBook; tasks: MaintenanceTask[] }[];
export type ServiceReminder = { book: MaintenanceBook; task: MaintenanceTask; due: MaintenanceDueState };
export type ServiceReminderGroups = { due: ServiceReminder[]; readingNeeded: ServiceReminder[]; upcoming: ServiceReminder[] };

export function serviceRemindersFor(ownerId: string, snapshot: ServiceReminderSnapshot, today: string): ServiceReminderGroups {
  if (!isRealIsoDate(today)) throw new Error('Choose a real club date for service reminders.');
  const groups: ServiceReminderGroups = { due: [], readingNeeded: [], upcoming: [] };
  for (const { book, tasks } of snapshot) {
    if (book.ownerId !== ownerId || book.archivedAt) continue;
    for (const task of tasks) {
      if (task.bookId !== book.id || task.completedAt) continue;
      const due = maintenanceDueState(task, book, today);
      const row = { book, task, due };
      if (due.state === 'due') groups.due.push(row);
      else if (due.state === 'reading_needed') groups.readingNeeded.push(row);
      else if (due.state === 'upcoming') groups.upcoming.push(row);
    }
  }
  const order = (a: ServiceReminder, b: ServiceReminder) =>
    (a.task.dueOn ?? '9999').localeCompare(b.task.dueOn ?? '9999') ||
    maintenanceBikeLabel(a.book).localeCompare(maintenanceBikeLabel(b.book)) ||
    a.task.title.localeCompare(b.task.title) || a.book.id.localeCompare(b.book.id) || a.task.id.localeCompare(b.task.id);
  Object.values(groups).forEach(rows => rows.sort(order));
  return groups;
}
