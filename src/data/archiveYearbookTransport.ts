import { YEARBOOK_TITLE, type YearbookIssue } from '../domain/archiveYearbook';
import { createTitledReportTransport } from './clubYearReportTransport';
import type { MaintenanceExportArtifact, MaintenanceExportTransport } from './maintenanceExportController';

export interface YearbookTransport {
  assets: MaintenanceExportTransport['assets'];
  prepareIssue(
    issue: YearbookIssue,
    fileName: string,
    guard: () => void,
    authorize: () => Promise<void>,
    signal: AbortSignal,
  ): Promise<MaintenanceExportArtifact>;
}
const titled = createTitledReportTransport(YEARBOOK_TITLE);
export const archiveYearbookTransport: YearbookTransport = {
  assets: titled.assets,
  prepareIssue: (issue, fileName, guard, authorize, signal) =>
    titled.prepare(issue.html, fileName, guard, authorize, signal),
};
