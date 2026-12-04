/** A transfer, local IO, or resource cleanup failed. Retry starts with fresh private reads. */
export class AlbumTransferFailure extends Error {
  readonly name = 'AlbumTransferFailure';
  constructor() { super('The private album file could not be processed. Try again.'); }
}

/** Only the pre-invocation lease expired. A current, uninvoked artifact can undergo a new sweep. */
export class AlbumAdmissionExpired extends Error {
  readonly name = 'AlbumAdmissionExpired';
  constructor() { super('Check album access again before sharing or downloading.'); }
}

/** The closed artifact or platform cannot currently perform the requested handoff. */
export class AlbumHandoffUnavailable extends Error {
  readonly name = 'AlbumHandoffUnavailable';
  constructor() { super('The album ZIP could not be handed off on this device.'); }
}

/** The browser needs an active member gesture or blocked the download action. */
export class AlbumDownloadBlocked extends Error {
  readonly name = 'AlbumDownloadBlocked';
  constructor() { super('The browser blocked the album download. Try the download action again.'); }
}
