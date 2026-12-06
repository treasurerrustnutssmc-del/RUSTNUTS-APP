export interface MinutesEditor {
  latest: string;
  draft: string | null;
  conflict: boolean;
}

export function readMinutes(latest: string, previous?: MinutesEditor): MinutesEditor {
  if (previous?.latest === latest) return previous;
  if (previous && previous.draft !== null && previous.draft !== latest) {
    return { latest, draft: previous.draft, conflict: true };
  }
  return { latest, draft: null, conflict: false };
}

export function editMinutes(editor: MinutesEditor, text: string): MinutesEditor {
  return text === editor.latest ? readMinutes(editor.latest) : { ...editor, draft: text };
}

export function keepMinutesDraft(editor: MinutesEditor): MinutesEditor {
  return { ...editor, conflict: false };
}
