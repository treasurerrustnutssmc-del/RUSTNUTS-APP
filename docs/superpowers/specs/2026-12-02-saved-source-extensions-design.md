# Saved documents, pictures and Swap listings

2 December 2026. Architectural extension of the approved private Saved model (D08). Jeff has authorised the autonomous full dream build and routine design approval; root reviews this design before product edits and owns commits, combined verification and release. No hosted migration, real record, message, public publication or new service is included.

## Intent and selected approach

Members keep a document, one photo or video, or a Swap and sell listing alongside their saved routes and messages. Saved remains private. Open returns them to the existing source reader, with current source permissions checked again. A lost source leaves a generic removable reference, never copied text, pictures or seller information.

Approaches considered: a separate media scrapbook duplicates Saved and access rules; storing preview snapshots defeats revocation; extending the existing typed-reference resolver preserves privacy and the familiar flow. The third is selected under the existing autonomous design authority. Collections and export are separate work.

The interface stays in Impeccable Operate mode, using PRODUCT.md, DESIGN.md, existing stencil controls, colours and list spacing. No new artwork, provider, bookmark store, top-level destination or native dependency is needed.

## Audited current behaviour

- `member_saved_items` has owner/kind/UUID/time only. Its desired-state RPC is idempotent, list/open share a current-source resolver, and account/session and mutation guards have independent regression coverage. Preserve them.
- Documents are identified by document ID, with immutable numbered versions. The reader chooses the in-force version or newest version when none is in force. There is no board-only document visibility in the current library. Live `private.reads_document` excludes Family through `private.is_approved_member`; the old TypeScript `readsDocument` helper still accepts approved Family, and Family navigation has no library. This extension follows the live restriction and does not expand Family's access.
- Chat attachments have their own media UUID and parent message UUID. Gallery rows have separate UUIDs. `photoItemKey` already distinguishes origins. A shared UUID across those tables must never resolve to the other source.
- Direct gallery access requires an approved non-Family member, a nonremoved row, and no viewer block of its uploader. Website approval is not a Saved entitlement. Chat media follows its actual chat, including private/Family chats when readable, parent/topic/group membership, message removal, viewer block and unresolved message report.
- Listing RLS excludes Family, removed rows and unapproved sellers. The UI additionally hides either-direction blocks and unresolved reports. Sold entries are shown for 30 days in the browse feed; that is a presentation window, not source deletion. An explicitly saved sold listing may still open while the source is otherwise readable.
- The existing MediaViewer receives item snapshots and currently calls download "Save". Saved entry must use reference-only route parameters and revalidate before displaying media. Existing Document and Listing readers are reused, with optional Saved entry mode; no additional parallel reader is created.

## Reference and source contracts

Extend `BookmarkKind` and the existing table constraint with `document`, `listing`, `gallery_media`, `chat_media`; retain `route` and `message`. The primary key remains `(member_id, kind, target_id)`. Document targets use document ID; listing targets listing ID; media targets the exact attachment/gallery UUID. No source content is stored in the bookmark row.

All saves/list/open use the shared source resolver. Valid kinds have generic unavailable failures when source checks fail; malformed kinds are rejected with `Choose an item to save.` Existing clients retain their route/message RPC signatures and response fields. New target metadata may add current document version ID and listing/media state without embedding bodies, signed URLs or image data in the Saved list.

- **Document:** require approved non-Family account and `reads_document`. Resolve the current shown version and its label, with no document body in list metadata. Saving from an older version saves the document; quiet copy says `Saved opens the current version.` Opening freshly reads the library metadata/body under current permission, never silently substitutes a different document or an inaccessible version. Once reading, the existing pinned-version and newer-version banner behaviours remain authoritative.
- **Listing:** require approved non-Family reader, existing nonremoved listing, approved seller, no block either direction and no unresolved report by this viewer. Return current title, price/kind, and `Sold` or `Found` for completed wanted listings. Closed listings have no misleading available-for-sale state. Removal, seller suspension, report or block produces a null target. Do not apply the feed's 30-day cutoff to the saved detail.
- **Gallery media:** exact gallery UUID, photo/video only, approved non-Family reader, row not removed and uploader not blocked by viewer. Resolve current caption/album and media kind. Null/deleted uploader remains handled as existing gallery does. Website approval cannot bypass these checks.
- **Chat media:** exact media UUID of a photo/video in a readable nonremoved parent message. Reuse the message permission resolver and reports/blocks. A save of one attachment never changes to another attachment or the entire message. Family may save only media in already-readable chats; voice/GIF stay with message saves. Parent message deletion or attachment deletion makes the reference unavailable.

Use root's reserved migration `20271101140000_saved_source_extensions.sql`. Keep existing RPC names and ownership rules. A narrow source media read helper may be added for exact attachment lookup; it uses the same current-source resolver. Saved content reads additionally require the caller's own matching reference. Every security-definer function has an empty search path and explicit grants. No general direct table grant is added.

## Source opening and freshness

Existing Document, Listing and MediaViewer routes accept optional Saved entry metadata consisting of IDs/kind only. A focused Saved source read is request-owned, resets on blur/account change, clears content on error or revocation, and ignores stale completions. Use one reusable read lifecycle instead of per-screen race implementations. Recheck reference ownership/source permission after dependent content reads, as the existing exact-message helper does.

Exact media lookup lives within the current chat adapter/provider, with demo and live implementations; this is a method addition, not a new provider. Shared pure source validation and feed mapping prevent chat/gallery origin confusion. The Saved provider can request current document/listing detail through its existing adapter when the normal cached provider cannot guarantee a fresh read. Reuse the established document/listing mappings and existing screen content; do not mutate source caches merely to make a Saved detail appear loaded.

Document content reads use fresh library metadata plus the shown immutable version body. Listing content reads return the current listing, not the social provider's possibly stale copy. Media content reads return one current `FeedItem`, with its actual origin. Data lives only in focused screen state, not navigation parameters, device storage or a copied Saved cache. Load/error/unavailable states reveal no former title, caption, body, author, photo or destination. Remove remains available even when access is lost.

Source changes already observed in club/chat/social state invalidate relevant Saved previews and focused reads. Re-entering/focusing or retrying performs a new read. Do not promise instant server-side revocation of media already displayed between reads or change existing signed-URL lifetime policy in this slice.

## Interface

- Saved remains under Me, newest first, with wrapping `All`, `Routes`, `Messages`, `Documents`, `Pictures`, `Swap` choices. Pictures covers chat/gallery photos and videos, with a clear Photo/Video type label. Family offers only All/Messages/Pictures for permitted chat sources.
- Rows show type/current title/current short summary, any Archived/Sold/Found status, one source-specific Open action and Remove from Saved. Unavailable rows show `Item unavailable` and `It was removed or you can no longer access it.` No disabled stale preview remains.
- Existing document, listing and media detail screens get the standard SaveItemButton. No saved action is offered to pending/unapproved users or Family document/listing/gallery views. Their failure states remain inline and retryable.
- Media download is labelled `Save to phone`; the bookmark remains `Save for later` / `Remove from Saved`. The viewer's control region must measure available space rather than covering media when actions wrap at 320px or large text.
- Existing source action rules stay authoritative: a saved listing grants no seller/moderator power; a saved document grants no publisher/sign-off power; saved media grants no upload/website/take-down power. Source actions continue through their existing APIs.
- Empty copy teaches the new sources without an exhaustive paragraph. All actions retain at least the project's 44pt target, existing focus/screen-reader semantics and readable 320px/390px layout. No colour-only status.

## Verification and boundaries

Red tests cover each new kind's allowed/refused read and desired-state behaviour, exact media origin/UUID collisions, attachment deletion, two-photo messages, Family chat media, private/group/topic revocation, reported/blocked sources, website-approved gallery refusal, document version advancement, seller suspension, old sold/found listings, current detail data, stale responses, account reset and failed refresh clearing. SQL assertions exercise the same cases, direct grants and ownership using synthetic transactions on a cloned local PostgreSQL database. Existing Saved route/message tests remain green.

Focused tests and local SQL are this lane's responsibility. Shared parity registration, combined app/typecheck/lint/database/export, independent review and phone screenshots are coordinated with root. Root has reserved migration 140 and authorised narrow navigation/chat integration; coordinate `src/navigation/types.ts` with repeat_ride before editing. Do not touch the host-photo/repeat-ride migrations, shared RootNavigator or App wiring. Root owns commits and runner registration.

## Assumptions and review focus

The document follows current version by design; it is not a saved quotation of a historical version. Old sold listings retain access because they remain readable source records. Family gains only exact attachments from chats it already reads. Website consent does not expose a private gallery source. These are explicit builder choices grounded in current source rules, shown to root for approval; no product code precedes that checkpoint.
