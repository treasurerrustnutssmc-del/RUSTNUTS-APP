# Solid Rusty chat heads

**Ask:** one solid member colour across the approved Rusty head, with initials inside. Initials must agree with the displayed chat name: road name when present, otherwise full name.

**Latest visual correction:** Jeff found the black initials difficult to read, then requested the letters one above the other so more of the skull sits behind them. Initials now use white consistently, stacked down the centre of the coloured Rusty head. The actual component preview is the visual review surface; the supplied artwork and member-colour assignments are unchanged.

**Size:** bounded and self-approved under `AGENTS.md`; Jeff can veto. Chat-only presentation; shared defaults elsewhere remain unchanged.

## Design

- Render the unmodified `assets/skull.png` with React Native `Image`, `resizeMode="contain"` and `tintColor=personColour.bg`. Colour the whole existing shape at display time, preserving proportions and alpha. No redraw, robot or replacement asset.
- Centre initials inside the broad face using `personColour.fg`. No badge or outside lettering. Compact receipt heads may grow to 36px with a 9px lettering floor; regular lettering is at least 11px. Verify the actual source shape and wide `WW` before final sizing.
- One chat identity helper trims/collapses whitespace and prefers a nonblank road name, otherwise full name. Multiword names use first/last initials; one-word names retain first-two-letters convention. Uppercase initials; empty identity uses `?`.
- The component derives initials and its accessible name from the same identity. Chat names, author lines, direct-chat titles, mentions, selectors and receipts agree. Optional shared presentation props preserve non-chat defaults.
- Seen-by and People-in-chat rows opt into the same names/avatars. Published first-name mentions retain their legacy aliases and own-mention highlighting; new mention choices use the current chat identity.
- Preserve stable member colours, president red/blue, NEC gold, unknown `?`, receipt wrapping, `+N`, navigation and touch targets.
- Do not change source assets, shared `Avatar`, global profile naming, dependencies or app configuration. The scoped mention-resolution migration below is authorized.

## Approaches

1. **Selected:** native Image tint of the whole PNG with inside initials. Matches the requested solid shape without custom colour math.
2. **Rejected:** beard-only colour and an outside badge. Does not match the requested appearance.
3. **Rejected:** original head on a coloured circle. Colours the surround rather than Rusty.

## Proof

Test road/full names, blank names, whitespace, case, Unicode and multiword initials. Existing accessibility helpers retain their defaults and honour a supplied chat name. Inspect actual avatars with wide initials, all role colours, unknown members and crowded receipts at 320/390px. Root owns browser review; native rendering and VoiceOver/TalkBack remain device checks.

**API:** current [React Native Image Style Props](https://reactnative.dev/docs/image-style-props#tintcolor) documents tinting every nontransparent pixel and `contain` preserving proportions. Installed React Native Web implements tint with a source-alpha composite. The old colour matrix is removed.

**Size evidence:** the original head is 143×192. At 28px high its entire width is 20.85px, while 11px RustnutsStencil `WW` advances 20.98px and the face is narrower than the full image. Prototype uses 36px heads for messages/mentions (11px letters), 36px compact receipts (9px letters), and 44px list heads (12px letters), centred over the broad face. Root's actual-size visual review confirms or corrects the final positioning.

## Mention recipient correction

Full-name chat labels exposed a prefix collision: `@John Smith` formerly tagged every legacy `John`. Resolve each occurrence against all eligible readers' normalized current names and legacy aliases. The longest valid name wins; at equal length current identity wins over legacy aliases. Equal legacy aliases retain their historical ambiguous recipients. Separate occurrences contribute their own recipients. Offline readers participate so a shorter online alias cannot steal a longer name. Blocking, preferences, chat access, `@everyone`, and push error handling remain unchanged. The global `short_name` function stays unchanged. The app uses the same member-ID resolution for own-mention highlighting.

This bounded correction is approved by root. Add only a private resolver and replace the trigger's per-person name predicate. Test collisions, whitespace, punctuation/email boundaries, legacy messages, offline members, blocks and nonreaders in an isolated synthetic local database.
