import type { ServiceReminder, ServiceReminderSnapshot } from '../domain/serviceReminders';
import { formatAuDate } from '../domain/dates';

export function serviceReminderLines({ book, task, due }: ServiceReminder): string[] {
  const lines: string[] = [];
  if (task.dueOn && due.daysRemaining !== null) {
    const date = formatAuDate(task.dueOn);
    const days = Math.abs(due.daysRemaining);
    const count = `${days} ${days === 1 ? 'day' : 'days'}`;
    lines.push(due.daysRemaining === 0 ? `Due today · ${date}` :
      due.daysRemaining < 0 ? `Due ${date} · ${count} overdue` : `Due ${date} · ${count} remaining`);
  }
  if (task.dueKm !== null) {
    lines.push(`Due at ${task.dueKm.toLocaleString('en-AU')} km`);
    if (due.readingMissing) lines.push('Add an odometer reading to check the kilometre threshold.');
    else if (book.odometerKm !== null && due.kmRemaining !== null) {
      lines.push(`${book.odometerKm.toLocaleString('en-AU')} km recorded${book.odometerOn ? ` on ${formatAuDate(book.odometerOn)}` : ''}`);
      const km = Math.abs(due.kmRemaining).toLocaleString('en-AU');
      lines.push(due.kmRemaining === 0 ? 'At the due kilometres in that reading' :
        due.kmRemaining < 0 ? `${km} km past due at that reading` : `${km} km to due at that reading`);
    }
  }
  return lines;
}

export function serviceReminderTarget(snapshot: ServiceReminderSnapshot, current: () => boolean, bookId: string, taskId: string): { bookId: string } | null {
  if (!current()) return null;
  const source = snapshot.find(row => row.book.id === bookId && !row.book.archivedAt);
  return source?.tasks.some(task => task.id === taskId && task.bookId === bookId && !task.completedAt) ? { bookId } : null;
}
