import { parseYearbookRequest, yearbookEdition, yearbookSelectionDigest } from '../domain/archiveYearbook';
import { demoAnnualReport } from './clubYearReportDemoSource';
import { createContext } from 'react';
import { applyArchivePlacement, applyArchiveSave, archiveActorFor, archiveCheck, archiveDetail, archivePage, archivePending, archiveStops, archiveTargets, forgetArchiveSource, type ArchiveCursor, type ArchivePageScope, type ArchivePlacement, type ArchiveRef, type ArchiveSave, type ArchiveSelectionRef, type ArchiveSource, type ArchiveState } from '../domain/archiveMaterial';
import type { HistoryEntry, Honour } from '../domain/social/history';
import type { ClubData, Member } from '../domain/types';
import type { ChatData } from './chat/demoChatActions';
import { ArchiveMutationRefused, type ArchiveBackend } from './archiveRepository';
export const DemoArchiveContext = createContext<ReturnType<typeof createDemoArchiveStore> | null>(null);
/** One mounted demo chat owns these same-session records across persona changes. */
export function createDemoArchiveStore(freshVersion: () => string) {
  let materials: ArchiveState['materials'] = {},
    placements: ArchiveState['placements'] = {};
  return {
    forget(id: string) {
      const current = forgetArchiveSource({
        today: '',
        freshVersion,
        sources: {},
        history: {},
        materials,
        placements
      }, id);
      materials = current.materials;
      placements = current.placements;
    },
    bind(read: () => [ChatData, ClubData, Member | null], history: () => HistoryEntry[], today: () => string, annual?:()=>{history:HistoryEntry[];honours:Honour[]}): ArchiveBackend {
      return {
        async call(name, args, s) {
          s.throwIfAborted();
          const [chat, club, member] = read();
          const me =
            name === 'archive_yearbook_check'
              ? (club.members.find((m) => m.id === member?.id) ?? null)
              : member;
          const social = name === 'archive_yearbook_check' ? annual?.() : undefined;
          const gallery = chat.gallery ?? [],
            day = today();
          const actor = archiveActorFor({
            today: day,
            me,
            positions: club.positions,
            authExists: !!me && club.members.some(m => m.id === me.id),
            gallery: id => gallery.find(g => g.id === id),
            blocks: chat.blocks,
            ownOpenReports: (chat.reportedGalleryIds ?? []).map(targetId => ({
              kind: 'gallery_media',
              targetId
            }))
          });
          const sources: Record<string, ArchiveSource> = {};
          for (const row of gallery) {
            if (row.removedAt || !row.uploadedBy) continue;
            const ride = club.rides.find(r => r.id === row.rideId),
              plan = club.ridePlans?.find(p => p.rideId === row.rideId);
            sources[row.id] = {
              galleryId: row.id,
              uploadedBy: row.uploadedBy,
              kind: row.kind,
              path: row.path,
              postedAt: row.createdAt,
              rideId: row.rideId,
              rideTitle: ride?.title ?? null,
              caption: row.caption,
              stops: plan?.stops.map((p, index) => ({
                rideId: plan.rideId,
                planVersion: plan.updatedAt,
                index,
                name: p.name,
                kind: p.kind
              })) ?? []
            };
          }
          const state: ArchiveState = {
            today: day,
            freshVersion,
            materials,
            placements,
            sources,
            history: Object.fromEntries((social?.history??history()).map(h => [h.id, {
              id: h.id,
              title: h.title,
              happenedOn: h.happenedOn,
              archived: h.archivedAt !== null
            }]))
          };
          const id = args.p_gallery as string,
            expected = args.p_expected as string | null,
            change = args.p_change as string;
          switch (name) {
            case 'archive_detail':
              return args.p_pending
                ? archivePending(
                    state,
                    actor,
                    args.p_ref as ArchiveRef,
                    args.p_pending as ArchiveSave | ArchivePlacement,
                  )
                : archiveDetail(state, actor, args.p_ref as ArchiveRef);
            case 'archive_yearbook_check': {
              if (!social || !me || Object.keys(args).length !== 1) return null;
              const r = parseYearbookRequest(args.p_request, 'demo', day);
              if (!r) return null;
              const rows = archiveCheck(state, actor, r.year, r.pairs);
              if (!rows || yearbookSelectionDigest(r.year, rows) !== r.selection) return null;
              try {
                const report = demoAnnualReport(
                  me.id,
                  { history: social.history, honours: social.honours, me, members: club.members, positions: club.positions, ready: true },
                  r.year,
                  day,
                  day,
                  true,
                );
                if (yearbookEdition(report, social.history).digest !== r.edition) return null;
              } catch {
                return null;
              }
              s.throwIfAborted();
              return { v: 1, year: r.year, edition: r.edition, selection: r.selection };
            }
            case 'archive_check':
              return archiveCheck(state, actor, args.p_year as number, args.p_pairs as ArchiveSelectionRef[]);
            case 'archive_page':
              return archivePage(
                state,
                actor,
                args.p_scope as Exclude<ArchivePageScope, 'targets'>,
                args.p_target as string | null,
                args.p_year as number | null,
                args.p_after as ArchiveCursor | null,
                args.p_limit as number,
              );
            case 'archive_targets':
              return archiveTargets(
                state,
                actor,
                args.p_query as string,
                args.p_after as ArchiveCursor | null,
                args.p_limit as number,
              );
            case 'archive_stops':
              return archiveStops(state, actor, id);
            case 'archive_save':
            case 'archive_place': {
              try {
                const next =
                  name === 'archive_save'
                    ? applyArchiveSave(state, actor, {
                        galleryId: id,
                        expected,
                        change,
                        command: args.p_command as ArchiveSave['command'],
                      })
                    : applyArchivePlacement(state, actor, {
                        galleryId: id,
                        expected,
                        change,
                        ownerVersion: args.p_owner_version as string,
                        historyId: args.p_history as string | null,
                      });
                materials = next.state.materials;
                placements = next.state.placements;
                return next.version;
              } catch {
                throw new ArchiveMutationRefused();
              }
            }
            default:
              throw new Error('Unknown archive request.');
          }
        }
      };
    }
  };
}
export const DemoArchiveReadContext = createContext<(() => [ChatData, ClubData, Member | null]) | null>(null);
