import { MAINTENANCE_ACCOUNT, MAINTENANCE_GONE, MaintenanceError, type MaintenanceApi, type MaintenanceTask } from '../domain/bikeMaintenance';
import type { ServiceReminderSnapshot } from '../domain/serviceReminders';

export async function loadServiceReminders(api: MaintenanceApi, ownerId: string, current: () => boolean): Promise<ServiceReminderSnapshot> {
  const guard = () => { if (!current()) throw new MaintenanceError(MAINTENANCE_ACCOUNT, 'account_changed'); };
  const changed = () => new MaintenanceError('The task list changed. Refresh Service reminders and try again.', 'changed');
  guard();
  const books = await api.listBooks();
  guard();
  const bookIds = new Set<string>();
  for (const book of books) {
    if (book.ownerId !== ownerId) throw new MaintenanceError(MAINTENANCE_GONE, 'unavailable');
    if (bookIds.has(book.id)) throw changed();
    bookIds.add(book.id);
  }
  const result: ServiceReminderSnapshot = [];
  for (const book of books) {
    if (book.archivedAt) continue;
    const tasks: MaintenanceTask[] = [];
    const taskIds = new Set<string>();
    const cursors = new Set<string>();
    let cursor: string | undefined;
    do {
      guard();
      const page = await api.tasks(book.id, cursor);
      guard();
      for (const task of page.items) {
        if (task.bookId !== book.id) throw new MaintenanceError(MAINTENANCE_GONE, 'unavailable');
        if (taskIds.has(task.id)) throw changed();
        taskIds.add(task.id);
        tasks.push(task);
      }
      if (!page.nextCursor) break;
      if (cursors.has(page.nextCursor)) throw changed();
      if (cursors.size >= 100) throw new MaintenanceError('This task list is too large to load together. Open each bike in Service history.', 'invalid');
      cursors.add(page.nextCursor);
      cursor = page.nextCursor;
    } while (cursor);
    guard();
    const fresh = await api.book(book.id);
    guard();
    if (!fresh || fresh.id !== book.id || fresh.ownerId !== ownerId) throw new MaintenanceError(MAINTENANCE_GONE, 'unavailable');
    if (fresh.archivedAt) continue;
    // Task writes, completion and odometer changes bump the parent revision in both backends.
    // Do not combine an earlier page with a later book summary, even if the owner is unchanged.
    if (fresh.revision !== book.revision) throw changed();
    result.push({ book: fresh, tasks });
  }
  guard();
  return result;
}
