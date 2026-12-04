import { reportAssets } from './reportPdf';
import {
  createMaintenanceExportBrowserTransport,
  type MaintenanceExportFrame,
} from './maintenanceExportBrowserTransport';

import type { MaintenanceExportTransport } from './maintenanceExportController';

import type { FigureManifest } from '../domain/archiveYearbook';

type YearbookFrameCheck = { manifest: FigureManifest; approvedLogo: string | null; guard: () => void };
function matchImages(doc: Document, { manifest, approvedLogo }: YearbookFrameCheck): HTMLImageElement[] {
  const fail = () =>
    new Error('The print preview could not verify every selected photograph. Prepare the yearbook again.');
  const figures = Array.from(doc.querySelectorAll('figure'));
  if (!manifest.length || figures.length !== manifest.length) throw fail();
  const selected = figures.map((figure, index) => {
    const entry = manifest[index],
      images = figure.querySelectorAll('img'),
      image = images[0];
    if (
      entry.slot !== index + 1 ||
      figure.getAttribute('data-yearbook-slot') !== String(entry.slot) ||
      images.length !== 1 ||
      image.getAttribute('src') !== entry.src
    )
      throw fail();
    return image;
  });
  const all = Array.from(doc.images);
  // The print stylesheet must not select a different resource after readiness.
  if (all.some((image) => image.srcset || image.parentElement?.tagName === 'PICTURE')) throw fail();
  const offset = approvedLogo === null ? 0 : 1;
  if (all.length !== selected.length + offset || selected.some((image, i) => all[offset + i] !== image))
    throw fail();
  if (
    approvedLogo !== null &&
    (all[0].getAttribute('class') !== 'logo' || all[0].getAttribute('src') !== approvedLogo)
  )
    throw fail();
  return all;
}
export function frameForReport(html: string, title: string, strict?: YearbookFrameCheck): MaintenanceExportFrame {
  let verified: HTMLImageElement[] = [];
  const verify = (doc: Document) => {
    if (!strict) return;
    strict.guard();
    const offset = strict.approvedLogo === null ? 0 : 1;
    matchImages(doc, strict).forEach((img, i) => {
      const figure = i < offset ? null : strict.manifest[i - offset];
      if (
        img !== verified[i] ||
        img.currentSrc !== (figure ? figure.src : strict.approvedLogo) ||
        !img.complete ||
        img.naturalWidth <= 0 ||
        img.naturalHeight <= 0 ||
        (figure && (img.naturalWidth !== figure.width || img.naturalHeight !== figure.height))
      )
        throw new Error('A selected photograph could not be verified in the print preview.');
    });
  };
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('title', `${title} print preview`);
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
  let removed = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let printTimeout: ReturnType<typeof setTimeout> | undefined;
  let printed: (() => void) | undefined;
  const ready = new Promise<void>((resolve, reject) => {
    timeout = setTimeout(
      () => reject(new Error('The print preview took too long to load. Refresh the preview.')),
      15000,
    );
    frame.onload = async () => {
      try {
        const doc = frame.contentDocument;
        if (!doc) throw new Error('The browser could not open this report.');
        await doc.fonts?.ready;
        if (strict) {
          verified = matchImages(doc, strict);
          await Promise.all(verified.map((img) => img.decode()));
          verify(doc);
        } else
          await Promise.all(
            Array.from(doc.images).map((img) =>
              img.complete
                ? Promise.resolve()
                : new Promise<void>((done) => {
                    img.onload = img.onerror = () => done();
                  }),
            ),
          );
        if (!removed) resolve();
      } catch (error) {
        reject(error);
      } finally {
        clearTimeout(timeout);
      }
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
  const remove = () => {
    if (removed) return;
    removed = true;
    clearTimeout(timeout);
    clearTimeout(printTimeout);
    frame.onload = null;
    frame.remove();
    printed?.();
  };
  return {
    ready,
    remove,
    print: () =>
      new Promise<void>((resolve, reject) => {
        try {
          const win = frame.contentWindow;
          if (!win || removed) throw new Error('The report was closed. Refresh the preview.');
          printed = resolve;
          win.addEventListener('afterprint', () => resolve(), { once: true });
          win.focus();
          if (strict) {
            if (!frame.contentDocument) throw new Error('The yearbook preview closed.');
            verify(frame.contentDocument);
          }
          win.print();
          printTimeout = setTimeout(resolve, 60000);
        } catch (error) {
          reject(error);
        }
      }),
  };
}
export function createTitledReportTransport(title: string): MaintenanceExportTransport {
  return createMaintenanceExportBrowserTransport({
    assets: reportAssets,
    frame: (html) => frameForReport(html, title),
  });
}
export const clubYearReportTransport = createTitledReportTransport('Club year report');
