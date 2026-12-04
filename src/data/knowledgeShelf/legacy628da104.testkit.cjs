// Frozen from 628da104cc756382e87f04b01cfc1b2eeca026b3. Compiled unchanged decoder and ChatReportsContent post card / action excerpts.
// LiveSocialProvider.tsx blob 86ace9ed0314722b036748cee6952f887a5a3fc0; chat.tsx blob 7ff1cc38a39df1b37e7a66569e2a1bf91ad48539.
// React host elements expose the original card's props/children and action. Route and hook lifecycle are outside this fixture.
require('tsx/cjs');
const React = require('react');
const {chatMemberName} = require('../../domain/chatMemberIdentity');
const {formatAuDate} = require('../../domain/dates');
const {melbourneDate} = require('../../domain/rides');
// Keep the installed client's label vocabulary frozen when the live provider gains G06.
const REPORT_KIND_LABEL = Object.freeze({
  gallery_media: 'Gallery photo or video', lost_property: 'Lost-property notice', lending_item: 'Lending item',
  listing: 'Listing', build_update: 'Build update', nomination: 'Nomination', mechanic: 'Workshop',
  profile: 'Profile', help_post: 'Help post', informal_plan: 'Catch-up',
});
const [Card,Row,Text,Small,Stack,Body,ConfirmButton,Button] = ['Card','Row','Text','Small','Stack','Body','ConfirmButton','Button'];
const type = {}, colors = {};
const toContentReport = (r) => ({
    id: r.id, kind: r.kind, targetId: r.target_id, authorId: r.author_id ?? '', reporterId: r.reporter_id, reason: r.reason,
    snapshot: r.snapshot, createdAt: r.created_at, resolvedAt: null, resolvedBy: null, outcome: null,
});
function renderLegacy(raw, data, social) {
    const posts = raw.map(toContentReport), deciding = { current: false }, busy = false;
    const failures = [];
    const setError = e => failures.push(e), queueGuard = () => { }, setBusy = () => { }, load = async () => { }, navigation = { navigate: () => { } };
    const name = (id) => chatMemberName(data.members.find((m) => m.id === id) ?? { roadName: null, fullName: 'Former member' });
    const dealPost = async (id, remove) => {
        if (deciding.current)
            return;
        deciding.current = true;
        setBusy(true);
        try {
            queueGuard();
            await social.resolveContentReport(id, remove);
            queueGuard();
            await load();
        }
        catch (e) {
            try {
                queueGuard();
                setError(e.message);
            }
            catch { /* stale queue */ }
        }
        finally {
            deciding.current = false;
            setBusy(false);
        }
    };
    const openPost = (r) => {
        if (r.kind === 'gallery_media')
            return () => { try {
                queueGuard();
                navigation.navigate('ReviewGalleryRemoval', { reportId: r.id });
            }
            catch { /* stale queue */ } };
        if (r.kind === 'listing')
            return () => navigation.navigate('Listing', { listingId: r.targetId });
        if (r.kind === 'mechanic')
            return () => navigation.navigate('Mechanic', { mechanicId: r.targetId });
        if (r.kind === 'profile')
            return () => navigation.navigate('MemberDetail', { memberId: r.targetId });
        if (r.kind === 'build_update') {
            const u = social.buildUpdates.find((x) => x.id === r.targetId);
            return u ? () => navigation.navigate('BuildThread', { bikeId: u.bikeId }) : null;
        }
        if (r.kind !== 'nomination')
            return null;
        const n = social.nominations.find((x) => x.id === r.targetId);
        return n ? () => navigation.navigate('Award', { awardId: n.awardId }) : null;
    };
    return { failures, cards: posts?.map((r) => {
            const open = openPost(r);
            const what = r.kind === 'profile' ? 'Profile' : REPORT_KIND_LABEL[r.kind];
            return (React.createElement(Card, { key: r.id },
                React.createElement(Row, { style: { justifyContent: 'space-between' } },
                    React.createElement(Text, { style: type.name }, what),
                    React.createElement(Small, null, formatAuDate(melbourneDate(r.createdAt)))),
                React.createElement(Stack, { gap: 4 },
                    React.createElement(Small, null, r.kind === 'profile' ? `${name(r.authorId)}’s profile` : `${name(r.authorId)} posted`),
                    React.createElement(Body, { style: { color: colors.bone } }, r.snapshot || '(nothing)')),
                React.createElement(Small, null,
                    "Reported by ",
                    name(r.reporterId),
                    r.reason ? `: “${r.reason}”` : ''),
                React.createElement(ConfirmButton, { label: "Remove it", confirmLabel: "Yes, remove it", icon: "trash-outline", confirmNote: r.kind === 'gallery_media' ? 'It leaves the gallery, and the website if it’s there.' : r.kind === 'profile' ? 'Clears their bio. Suspending their access is under Manage member.' : 'Takes it down for everyone.', disabled: busy, onConfirm: () => dealPost(r.id, true) }),
                React.createElement(Button, { label: "Leave it up", kind: "secondary", disabled: busy, onPress: () => dealPost(r.id, false) }),
                open ? React.createElement(Button, { label: r.kind === 'gallery_media' ? 'View item' : `Open the ${what.toLowerCase()}`, kind: "quiet", icon: "open-outline", disabled: busy, onPress: open }) : null));
        }) };
}
module.exports = { renderLegacy };
