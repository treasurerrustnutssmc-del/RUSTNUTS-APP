import { safeReportAsset } from '../domain/clubYearReport';
import { YEARBOOK_TITLE } from '../domain/archiveYearbook';
import { frameForReport } from './clubYearReportTransport.web';
import { createMaintenanceExportBrowserTransport } from './maintenanceExportBrowserTransport';
import { reportAssets } from './reportPdf';
import type { YearbookTransport } from './archiveYearbookTransport';

export const archiveYearbookTransport: YearbookTransport = {
  assets: reportAssets,
  async prepareIssue(issue, fileName, guard, authorize, signal) {
    guard();
    const { logoSrc } = await reportAssets();
    guard();
    const approvedLogo = safeReportAsset(logoSrc, 'image/png');
    const transport = createMaintenanceExportBrowserTransport({
      assets: reportAssets,
      frame: (html) => frameForReport(html, YEARBOOK_TITLE, { manifest: issue.manifest, approvedLogo, guard }),
    });
    return transport.prepare(issue.html, fileName, guard, authorize, signal);
  },
};
