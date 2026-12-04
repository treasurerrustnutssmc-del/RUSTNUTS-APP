import React from 'react';
import type { GalleryDuplicateReport } from '../domain/galleryDuplicates';
import type { GalleryFile } from '../domain/gallerySubmission';
import { space } from '../theme';
import { Button, Notice, Small, Stack } from './primitives';

/** Acknowledgement only. The ordinary selected-file Remove controls remain the only removal. */
export function GalleryDuplicateNotice({ files, report, reviewed, onKeepAll, disabled = false, unavailable = false }: {
  files: readonly GalleryFile[];
  report: GalleryDuplicateReport | null;
  reviewed: boolean;
  onKeepAll: () => void;
  disabled?: boolean;
  unavailable?: boolean;
}) {
  if (!report || report.selectedFiles < 2) return null;
  const incomplete = report.checkedContentFiles < report.selectedFiles;
  if (!report.groups.length) return incomplete ? <Small>{unavailable ? 'The duplicate check is unavailable. ' : 'Some file contents could not be compared. '}Review your selection before adding it. Your existing gallery was not checked.</Small> : null;
  const labels = new Map(files.map(file => [file.id, file.label]));
  return <Stack gap={space.sm}>
    <Notice tone="warn" title="Possible duplicates in this selection">
      <Stack gap={space.sm}>
        {report.groups.map(group => <Small key={`${group.evidence}:${group.ids.join(',')}`}>
          {group.ids.map(id => labels.get(id) ?? 'Selected file').join(' · ')}{': '}
          {group.evidence === 'matching-content' ? 'matching local contents.' : 'same selected source; contents may differ.'}
        </Small>)}
        <Small>Every file is still selected. Use its Remove button above if you don’t want to add it.</Small>
        <Small>{incomplete ? 'Some contents could not be compared. ' : ''}Only this selection was checked, not your existing gallery.</Small>
      </Stack>
    </Notice>
    {reviewed ? <Small>Keeping all selected files. Add them when you’re ready.</Small> : <Button kind="secondary" label="Keep all selected" onPress={onKeepAll} disabled={disabled} />}
  </Stack>;
}
