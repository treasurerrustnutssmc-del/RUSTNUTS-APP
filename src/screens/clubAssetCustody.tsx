import React, { useLayoutEffect, useRef, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { randomUUID } from 'expo-crypto';
import { useClubAssets } from '../data/clubAssets/ClubAssetsProvider';
import {
  BUS_ID,
  uuid,
  type AssetDetail,
  type AssetDraft,
  type AssetKind,
  type Person,
} from '../data/clubAssets/clubAssetContract';
import type { RootScreen } from '../navigation/types';
import { Body, Button, Card, Choices, ConfirmButton, Field, H1, Screen, Small, Stack } from '../ui/primitives';
import { AssetStatus, custodyLabels, custodyOps, parseEquipmentDate, readPageSet, useAssetView, type CustodyAction } from './clubAssets';

export function ClubAssetCustodyScreen(props: RootScreen<'ClubAssetCustody'>) {
  const api = useClubAssets(),
    focused = useIsFocused();
  return focused ? <Custody key={JSON.stringify([api.scope, props.route.key, props.route.params])} {...props} /> : null;
}
function Custody({ route, navigation }: RootScreen<'ClubAssetCustody'>) {
  const { id, action } = route.params ?? {};
  const valid = Object.hasOwn(custodyOps, action) && (action === 'register' ? id === null : uuid(id) && id !== BUS_ID);
  const [searchState, setSearchState] = useState({ query: '', count: 1, viewVersion: 0 }),
    [due, setDue] = useState(''),
    [finishing, setFinishing] = useState(false);
  const picker = action === 'appoint' || action === 'offer';
  const committedSearch = useRef(searchState);
  const v = useAssetView(
    route.key,
    id,
    JSON.stringify([action, searchState.viewVersion]),
    async (port, read, g) => {
      if (id === null) {
        const page = await port.page('all', { read, cursor: null, limit: 1 }, g);
        return { allowed: page.canAdd, asset: null, people: null, day: page.day };
      }
      const detail = await port.detail(id, read, g),
        a = detail.asset;
      const allowed = !!a && a.actions.includes(custodyOps[action]);
      const { query, count } = committedSearch.current;
      const people =
        allowed && (action === 'appoint' || action === 'offer')
          ? await readPageSet(count, read, g, (q) =>
              port.people(id, action === 'appoint' ? 'custodian' : 'handover', query, q, g),
            )
          : null;
      return { allowed, asset: a, people, day: detail.day };
    },
    { valid, captureReadGuard: picker
      ? (bindingGuard) => {
          const search = committedSearch.current;
          return () => {
            bindingGuard();
            if (committedSearch.current !== search) throw new Error('VIEW_CHANGED');
          };
        }
      : undefined },
  );
  const done = (assetId: string) => {
    if (action === 'register') navigation.replace('ClubAsset', { id: assetId });
    else navigation.popTo('ClubAsset', { id: assetId });
  };
  const pickerAllowed = picker && !!(v.data?.allowed || v.continuingInput);
  const retainPicker = picker && !!(v.draftData?.allowed || v.continuingInput);
  useLayoutEffect(() => {
    // Each committed search and permission lifetime owns its pages, even when a
    // later search has the same text. The handover command keeps its own binding.
    committedSearch.current = { ...searchState };
  }, [searchState, retainPicker]);
  if (picker && !retainPicker) {
    if (due) setDue('');
    if (searchState.query || searchState.count !== 1) setSearchState({ ...searchState, query: '', count: 1 });
  }
  return (
    <Screen>
      <H1>{valid ? custodyLabels[action] : 'Equipment unavailable'}</H1>
      {v.data?.asset && <Body strong>{v.data.asset.label}</Body>}
      {valid && pickerAllowed && (
        <Field
          label="Find a member"
          value={searchState.query}
          maxLength={60}
          editable={!v.busy && !finishing}
          onChangeText={(s) => {
            if (v.busy || finishing || s === searchState.query || !v.continueInput()) return;
            setSearchState((previous) => ({ query: s, count: 1, viewVersion: previous.viewVersion + 1 }));
          }}
        />
      )}
      {v.draftData?.allowed && (
        <Editor
          key={v.owner}
          visible={!!v.data?.allowed}
          action={action}
          due={due}
          setDue={(value) => {
            if (v.usable()) setDue(value);
          }}
          asset={v.draftData.asset}
          day={v.draftData.day}
          people={v.draftData.people?.items ?? []}
          busy={v.busy}
          submit={async (draft) => {
            setFinishing(true);
            try {
              await v.submit(draft, done);
            } finally {
              setFinishing(false);
            }
          }}
        />
      )}
      {v.data?.people?.nextCursor && (
        <Button
          kind="secondary"
          label="Show more members"
          disabled={v.busy || finishing}
          onPress={() => {
            if (v.usable() && v.continueInput())
              setSearchState((previous) => ({
                ...previous,
                count: previous.count + 1,
                viewVersion: previous.viewVersion + 1,
              }));
          }}
        />
      )}
      {v.data && !v.data.allowed && <Body>This action is unavailable on the current record.</Body>}
      <AssetStatus view={v} done={action === 'register' ? done : undefined} />
      <Button kind="quiet" label="Back to equipment" onPress={() => navigation.goBack()} />
    </Screen>
  );
}
function Editor({
  visible,
  action,
  due,
  setDue,
  asset,
  day,
  people,
  busy,
  submit,
}: {
  visible: boolean;
  action: CustodyAction;
  due: string;
  setDue: (value: string) => void;
  asset: AssetDetail | null;
  day: string;
  people: Person[];
  busy: boolean;
  submit: (draft: AssetDraft) => void;
}) {
  const [label, setLabel] = useState<string>(),
    [kind, setKind] = useState<AssetKind>('equipment');
  const [selected, setSelected] = useState<string | null>();
  const [newId] = useState(randomUUID);
  const name = label ?? asset?.label ?? '',
    date = due.trim() ? parseEquipmentDate(due) : null;
  const person = people.find((p) => p.id === selected);
  if (visible && selected && !person) setSelected(undefined);
  const problem =
    (action === 'register' || action === 'rename') && (!name.trim() || [...name.trim()].length > 80)
      ? 'Enter an equipment label of 1 to 80 characters.'
      : action === 'offer' && due.trim() && (!date || date < day)
        ? 'Use today or a later return date, written DD/MM/YYYY.'
        : null;
  const hasPerson = !!person || (action === 'appoint' && selected === null);
  const confirm = {
    register: 'Add to register',
    rename: 'Save equipment name',
    appoint: selected === null ? 'Remove custodian' : 'I’ve checked this person will look after it',
    offer: 'Send handover offer',
    receive: 'Yes, it is in storage',
    hold: asset?.held ? 'Release hold' : 'Place on hold',
    retire: 'Yes, retire equipment',
  }[action];
  function save() {
    if (busy || problem) return;
    if (action === 'register') {
      submit({ op: 'register', assetId: newId, expected: null, input: { label: name.trim(), kind } });
      return;
    }
    if (!asset || !asset.actions.includes(custodyOps[action])) return;
    const base = { assetId: asset.id, expected: asset.revision };
    switch (action) {
      case 'rename':
        submit({ ...base, op: 'rename', input: { label: name.trim() } });
        break;
      case 'appoint':
        if (hasPerson) submit({ ...base, op: 'appoint', input: { memberId: person?.id ?? null } });
        break;
      case 'offer':
        if (person) submit({ ...base, op: 'offer', input: { recipientId: person.id, dueOn: date } });
        break;
      case 'receive':
        submit({ ...base, op: 'receive_store', input: {} });
        break;
      case 'hold':
        submit({ ...base, op: 'set_hold', input: { held: !asset.held } });
        break;
      case 'retire':
        submit({ ...base, op: 'retire', input: {} });
        break;
    }
  }
  if (!visible) return null;
  return (
    <Stack>
      {(action === 'register' || action === 'rename') && (
        <Field label="Equipment name" value={name} onChangeText={setLabel} />
      )}
      {action === 'register' && (
        <Choices
          minChoiceHeight={48}
          label="Kind"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'equipment', label: 'Equipment' },
            { value: 'vehicle', label: 'Vehicle' },
          ]}
        />
      )}
      {(action === 'appoint' || action === 'offer') && (
        <Card>
          <Choices
            minChoiceHeight={48}
            label={action === 'appoint' ? 'Choose custodian' : 'Choose recipient'}
            options={people.map((p) => ({ value: p.id, label: p.label }))}
            value={person?.id ?? null}
            onChange={setSelected}
          />
          {!people.length && <Body>No eligible members match.</Body>}
          {action === 'appoint' && <Button kind="secondary" label="Choose no custodian" onPress={() => setSelected(null)} />}
          {selected === null && action === 'appoint' && <Small>The appointment will be cleared.</Small>}
        </Card>
      )}
      {action === 'offer' && (
        <>
          <Field label="Return by (optional, DD/MM/YYYY)" value={due} onChangeText={setDue} />
          <Body>The recipient confirms after taking physical possession.</Body>
        </>
      )}
      {action === 'receive' && <Body>Confirm only after physically checking the item is in club storage.</Body>}
      {action === 'appoint' && (
        <Small>An appointment changes who looks after the item. Its physical holder stays recorded separately.</Small>
      )}
      {action === 'hold' && (
        <Body>
          {asset?.held
            ? 'The equipment can be offered again once released.'
            : 'A hold cancels any pending offer and prevents new handovers.'}
        </Body>
      )}
      {action === 'retire' && <Body>The item leaves the active register. Operators can still open its history.</Body>}
      {problem && <Small aria-live="polite">{problem}</Small>}
      <ConfirmButton
        key={JSON.stringify([asset?.revision, selected])}
        label={custodyLabels[action]}
        confirmLabel={confirm}
        kind={action === 'retire' ? 'danger' : 'primary'}
        disabled={busy || !!problem || ((action === 'appoint' || action === 'offer') && !hasPerson)}
        onConfirm={save}
      />
    </Stack>
  );
}
