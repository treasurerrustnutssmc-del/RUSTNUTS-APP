/** A mutation invalidates older reads before I/O, including failed local forget operations. */
export function createGuestPassReadGate() {
  let generation = 0; let mutating = false;
  return {
    read: (): number | null => mutating ? null : ++generation,
    accept: (request: number) => !mutating && request === generation,
    invalidate: () => { generation++; },
    beginMutation: () => { if (mutating) return false; mutating = true; generation++; return true; },
    finishMutation: () => { mutating = false; generation++; },
  };
}
