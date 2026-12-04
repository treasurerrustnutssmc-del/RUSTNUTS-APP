import { NO_CYCLE, NO_DOCUMENT, NO_SIGN_OFF, NO_VERSION, NOTHING_IN_FORCE, NOT_ASKED, NOT_IN_FORCE,
  type DocumentBanner, type ReviewState, type SignStatus, type VersionState } from './documents';
import { AGREE_FIRST } from './postingRules';
import type { ContentReport } from './reports';
import type { ApprovingBody, DocumentKind } from './types';

/** Opaque source IDs. The live adapter validates UUIDs at its boundary. */
export type KnowledgeKey =
  | { kind: 'document'; documentId: string; versionId: string }
  | { kind: 'board_file'; fileId: string }
  | { kind: 'tip' | 'reference'; entryId: string; revision: number };
export type KnowledgeKind = KnowledgeKey['kind'];
export const KNOWLEDGE_KIND_LABELS: Record<KnowledgeKind, string> = {
  document: 'Club document', board_file: 'Board file', tip: 'Member tip', reference: 'Member reference',
};

export interface KnowledgeSearch {
  scope: 'shelf' | 'mine';
  query: string;
  kind: KnowledgeKind | 'all';
  cursor: string | null;
  limit: number;
}
export type KnowledgeSearchInput = Omit<KnowledgeSearch, 'limit' | 'cursor'> & Partial<Pick<KnowledgeSearch, 'limit' | 'cursor'>>;
type DocumentState =
  | { state: 'upcoming'; stateCommencesOn: string }
  | { state: Exclude<VersionState, 'upcoming'>; stateCommencesOn: null };
export type KnowledgeDocumentRow = Extract<KnowledgeKey, { kind: 'document' }> & DocumentState & {
  documentKind: DocumentKind; title: string; label: string; publishedAt: string;
};
export type KnowledgeFileRow = Extract<KnowledgeKey, { kind: 'board_file' }> & { title: string; folder: string; addedAt: string };
export type KnowledgeEntryRow = Extract<KnowledgeKey, { kind: 'tip' | 'reference' }> & {
  title: string; authorLabel: string; sharedAt: string; correctedAt: string | null;
};
export type KnowledgeRow = KnowledgeDocumentRow | KnowledgeFileRow | KnowledgeEntryRow;
export interface KnowledgePage extends Pick<KnowledgeSearch, 'scope' | 'query' | 'kind'> {
  clubDay: string;
  canReadBoardFiles: boolean;
  rows: KnowledgeRow[];
  nextCursor: string | null;
}
export type KnowledgeRead<T> =
  | { status: 'ready'; value: T }
  | { status: 'unavailable' }
  | { status: 'club_day_changed' };

export type KnowledgeDraft =
  | { kind: 'tip'; title: string; note: string }
  | { kind: 'reference'; title: string; sourceLabel: string; url: string; note?: string; sourceDate?: string | null };
export type KnowledgeWords =
  | Extract<KnowledgeDraft, { kind: 'tip' }>
  | Required<Extract<KnowledgeDraft, { kind: 'reference' }>>;
export type KnowledgeAttributedEntry = KnowledgeWords & {
  entryId: string; revision: number; authorLabel: string; sharedAt: string; correctedAt: string | null; latestExplanation: string | null;
};
export type KnowledgeEntryDetail = KnowledgeAttributedEntry & {
  actions: { canCorrect: boolean; canWithdraw: boolean; canReport: boolean };
};
export type KnowledgeEntryRead = KnowledgeRead<KnowledgeEntryDetail> | { status: 'changed' };
export interface KnowledgeFileDetail {
  fileId: string; folder: string; name: string; addedAt: string; path: string;
}

export interface KnowledgeVersion {
  id: string; number: number; label: string; publishedAt: string;
  approvingBody: ApprovingBody | null; approvedOn: string | null; commencesOn: string | null;
}
export interface KnowledgeDocumentDetail {
  clubDay: string; documentId: string; documentKind: DocumentKind; title: string;
  /** Null denotes club-wide. */
  chapterLabel: string | null;
  asksSignOff: boolean; reviewMonths: number | null; reviewedOn: string | null;
  selected: KnowledgeVersion & { body: string; whatChanged: string; freshSignOff: boolean; publisherLabel: string | null };
  state: VersionState; inForceId: string | null;
  versions: (KnowledgeVersion & { state: VersionState })[];
  banner: { kind: DocumentBanner['kind']; targetId: string; state: VersionState } | null;
  signStatus: SignStatus; signedAt: string | null; canSave: boolean; canSign: boolean;
  publisher: {
    currentVersionId: string | null; reviewDueOn: string | null; reviewStatus: ReviewState | null;
    asked: number; signed: number; canPublish: boolean; canRecordApproval: boolean; canReview: boolean; canShowSignoffs: boolean;
  } | null;
}
export type KnowledgeDocumentRead = KnowledgeRead<KnowledgeDocumentDetail>;

export const KNOWLEDGE_CONCERNS = ['Incorrect or out of date', 'Posting rules concern'] as const;
export type KnowledgeConcern = (typeof KNOWLEDGE_CONCERNS)[number];
export type KnowledgeCommand =
  | { operation: 'create'; requestId: string; draft: KnowledgeDraft }
  | { operation: 'correct'; requestId: string; entryId: string; expectedRevision: number; draft: KnowledgeDraft; explanation: string }
  | { operation: 'withdraw'; requestId: string; entryId: string; expectedRevision: number }
  | { operation: 'report'; entryId: string; expectedRevision: number; concern: KnowledgeConcern }
  | { operation: 'dismiss'; reportId: string }
  | { operation: 'remove'; reportId: string; expectedRevision: number }
  | { operation: 'sign'; documentId: string; versionId: string }
  | { operation: 'review'; documentId: string; versionId: string };

/** Closed set of canonical posting, sign-off and review refusals allowed across the wire. */
export const KNOWLEDGE_REFUSALS = [
  AGREE_FIRST, 'Sign in first.', 'Only approved members can do that.', NO_DOCUMENT, NO_VERSION,
  'Only the NEC can do that.', 'Only that chapter’s board can do that.',
  NO_CYCLE, NOTHING_IN_FORCE, NO_SIGN_OFF, NOT_ASKED, NOT_IN_FORCE,
] as const;
export type KnowledgeCommandResult =
  | { status: 'applied' | 'unavailable' | 'conflict' | 'invalid' | 'club_day_changed' }
  | { status: 'refused'; reason: (typeof KNOWLEDGE_REFUSALS)[number] };
export type KnowledgeClientCommandResult = KnowledgeCommandResult | { status: 'unconfirmed' };

export interface KnowledgeReportSummary {
  id: string; kind: 'knowledge_entry'; reportedRevision: number; concern: KnowledgeConcern; createdAt: string;
}
export type KnowledgeReportReview =
  | { state: 'active'; reportId: string; reportedRevision: number; currentRevision: number; entry: KnowledgeAttributedEntry; actions: ['dismiss', 'remove'] }
  | { state: 'entry_unavailable'; reportId: string; actions: ['dismiss'] };
export interface KnowledgeQueue<OrdinaryRow> {
  ordinary: OrdinaryRow[];
  knowledge:
    | { status: 'ready'; rows: KnowledgeReportSummary[] }
    | { status: 'unavailable' | 'club_day_changed'; rows: [] };
}

export interface KnowledgeShelfApi {
  searchKnowledge(input: KnowledgeSearchInput): Promise<KnowledgeRead<KnowledgePage>>;
  openKnowledgeDocument(documentId: string, versionId: string): Promise<KnowledgeDocumentRead>;
  resolveKnowledgeFile(fileId: string): Promise<KnowledgeRead<KnowledgeFileDetail>>;
  openKnowledgeEntry(entryId: string, expectedRevision: number | null): Promise<KnowledgeEntryRead>;
  reviewKnowledgeReport(reportId: string): Promise<KnowledgeRead<KnowledgeReportReview>>;
  runKnowledgeCommand(command: KnowledgeCommand): Promise<KnowledgeClientCommandResult>;
  readKnowledgeQueue(): Promise<KnowledgeQueue<ContentReport>>;
}

export const KNOWLEDGE_RPC = {
  page: 'knowledge_shelf_page', document: 'knowledge_shelf_document', file: 'knowledge_shelf_file', entry: 'knowledge_shelf_entry',
  reviewReport: 'knowledge_shelf_review_report', command: 'knowledge_shelf_command', queue: 'content_reports_v2',
} as const;
export interface KnowledgeRpcArgs {
  knowledge_shelf_page: { p_request: KnowledgeSearchInput };
  knowledge_shelf_document: { p_document: string; p_version: string };
  knowledge_shelf_file: { p_file: string };
  knowledge_shelf_entry: { p_entry: string; p_revision: number | null };
  knowledge_shelf_review_report: { p_report: string };
  knowledge_shelf_command: { p_request: KnowledgeCommand };
  content_reports_v2: Record<string, never>;
}
