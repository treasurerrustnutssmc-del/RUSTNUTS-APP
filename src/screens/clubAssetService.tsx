import React, { useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { useClubAssets } from '../data/clubAssets/ClubAssetsProvider';
import {
  dismissals,
  flagTypes,
  resolutions,
  serviceTypes,
  uuid,
  validKm,
  type AssetDetail,
  type AssetDraft,
  type AssetEvent,
  type AssetRecord,
  type FlagType,
  type Op,
  type ServiceType,
} from '../data/clubAssets/clubAssetContract';
import { formatAuDate } from '../domain/dates';
import { formatCents, parseDollars } from '../domain/fees';
import { melbourneDate } from '../domain/rides';
import type { RootScreen } from '../navigation/types';
import { Body, Button, Card, Choices, ConfirmButton, Field, H1, Screen, SectionTitle, Small, Stack } from '../ui/primitives';
import { AssetStatus, cueLabels, parseEquipmentDate, readPageSet, streamLabels, useAssetView } from './clubAssets';

const formLabels = {
  flag: 'Flag a problem',
  add_task: 'Schedule service',
  edit_task: 'Edit schedule',
  finish_task: 'Finish service',
  resolve_flag: 'Resolve flag',
  dismiss: 'Dismiss item',
  reopen: 'Reopen item',
  log_work: 'Record service',
  set_meter: 'Record odometer',
  correct_meter: 'Correct odometer',
  set_work_cost: 'Change recorded cost',
  void_work: 'Void service record',
} as const;
type Form = keyof typeof formLabels;
const words = (value: string) => value.replaceAll('_', ' ').replace(/^./, (s) => s.toUpperCase());
const options = <T extends string>(values: readonly T[]) => values.map((value) => ({ value, label: words(value) }));
const amount = (cents: number | null) => (cents === null ? 'Cost not recorded' : 'AUD ' + formatCents(cents));
const kmText = (km: number) => km.toLocaleString('en-AU') + ' km';
function recordActions(row: AssetRecord, asset: AssetDetail): Form[] {
  if (row.tag === 'work')
    return row.voided ? [] : row.cost.visibility === 'operator' ? ['set_work_cost', 'void_work'] : ['void_work'];
  if (row.tag === 'event') return [];
  if (row.state !== 'open') return row.state === 'done' && asset.source === 'managed' ? [] : ['reopen'];
  return row.kind === 'flag' ? ['resolve_flag', 'dismiss'] : ['edit_task', 'finish_task', 'dismiss'];
}
function eventText(event: AssetEvent) {
  const c = event.change;
  switch (c.kind) {
    case 'assignment':
      return (c.fromLabel ?? 'Unassigned') + ' â†’ ' + (c.toLabel ?? 'Unassigned');
    case 'position':
      return (c.fromLabel ?? words(c.fromPlace)) + ' â†’ ' + (c.toLabel ?? words(c.toPlace));
    case 'offer':
      return 'Offered to ' + c.recipientLabel;
    case 'hold':
      return c.held ? 'On hold' : 'Hold released';
    case 'cancel':
    case 'decision':
    case 'work':
      return words(c.reason);
    case 'flag':
      return words(c.type);
    case 'reading':
    case 'schedule':
      return [c.toOn && formatAuDate(c.toOn), c.toKm !== null && kmText(c.toKm)].filter(Boolean).join(' Â· ') || 'Cleared';
    default:
      return null;
  }
}
function RecordFacts({ row }: { row: AssetRecord }) {
  if (row.tag === 'event')
    return (
      <>
        <Body strong>{words(row.action)}</Body>
        <Body>
          {formatAuDate(melbourneDate(row.at))} Â· {row.actorLabel ?? 'Member unavailable'}
        </Body>
        {eventText(row) && <Small>{eventText(row)}</Small>}
      </>
    );
  if (row.tag === 'work')
    return (
      <>
        <Body strong>
          {words(row.kind)} Â· {formatAuDate(row.performedOn)}
        </Body>
        {row.voided && <Body>Voided</Body>}
        {row.note && <Body>{row.note}</Body>}
        {row.cost.visibility === 'operator' && <Small>{amount(row.cost.cents)}</Small>}
      </>
    );
  return (
    <>
      <Body strong>
        {words(row.type)} Â· {row.kind === 'flag' ? 'Flag' : 'Service'}
      </Body>
      <Body>
        {row.cue
          ? { due: 'Due now', scheduled: 'Scheduled', needs_reading: 'Odometer reading needed' }[row.cue]
          : words(row.state)}
      </Body>
      {row.dueOn && <Small>Due {formatAuDate(row.dueOn)}</Small>}
      {row.dueKm !== null && <Small>Due at {kmText(row.dueKm)}</Small>}
      {row.instruction && <Body>{row.instruction}</Body>}
      {row.finishedOn && <Small>Closed {formatAuDate(row.finishedOn)}</Small>}
      {row.disposition && <Small>{words(row.disposition)}</Small>}
      {row.completionNote && <Body>{row.completionNote}</Body>}
    </>
  );
}
export function ClubAssetServiceScreen(props: RootScreen<'ClubAssetService'>) {
  const api = useClubAssets(),
    focused = useIsFocused();
  return focused ? <Service key={JSON.stringify([api.scope, props.route.key, props.route.params])} {...props} /> : null;
}
function Service({ route, navigation }: RootScreen<'ClubAssetService'>) {
  const { id, stream } = route.params ?? {};
  const [count, setCount] = useState(1);
  const valid = uuid(id) && Object.hasOwn(streamLabels, stream);
  const v = useAssetView(
    route.key,
    id,
    JSON.stringify([stream, count]),
    async (p, read, g) => {
      const d = await p.detail(id, read, g);
      const page = d.asset?.streams.includes(stream)
        ? await readPageSet(count, read, g, (q) => p.records(id, stream, q, g))
        : null;
      return { asset: d.asset, page, day: d.day };
    },
    { valid },
  );
  const a = v.data?.asset,
    page = v.data?.page;
  return (
    <Screen>
      <H1>{valid ? streamLabels[stream] : 'Equipment unavailable'}</H1>
      {a && page && (
        <>
          <Body strong>{a.label}</Body>
          {a.leadCue && <Body>{cueLabels[a.leadCue]}</Body>}
          {a.kind === 'vehicle' && (
            <Small>
              {a.meter
                ? 'Odometer ' + kmText(a.meter.km) + ' on ' + formatAuDate(a.meter.on)
                : 'No current odometer reading'}
            </Small>
          )}
        </>
      )}
      {v.draftData?.asset && v.draftData.page && (
        <ServiceList
          key={v.owner}
          visible={!!page}
          asset={v.draftData.asset}
          rows={v.draftData.page.items}
          open={stream === 'open'}
          work={stream === 'work'}
          day={v.draftData.day}
          busy={v.busy}
          usable={v.usable}
          submit={v.submit}
        />
      )}
      {a && page && (
        <>
          {page.nextCursor && (
            <Button
              label="Show more records"
              kind="secondary"
              onPress={() => {
                if (v.usable()) setCount((n) => n + 1);
              }}
            />
          )}
          <Choices
            minChoiceHeight={48}
            label="View records"
            options={a.streams.map((value) => ({ value, label: streamLabels[value] }))}
            value={stream}
            onChange={(s) => {
              if (v.usable() && s !== stream) navigation.replace('ClubAssetService', { id, stream: s });
            }}
          />
        </>
      )}
      {v.data && !page && <Body>These records are unavailable.</Body>}
      <AssetStatus view={v} />
    </Screen>
  );
}
type ListProps = {
  visible: boolean;
  asset: AssetDetail;
  rows: AssetRecord[];
  open: boolean;
  work: boolean;
  day: string;
  busy: boolean;
  usable: () => boolean;
  submit: (d: AssetDraft, done?: () => void) => Promise<void>;
};
function ServiceList({ visible, asset, rows, open, work, day, busy, usable, submit }: ListProps) {
  const [choice, choose] = useState<{ form: Form; rowId: string | null } | null>(null);
  const globals: Form[] = open ? ['flag', 'add_task', 'log_work', 'set_meter', 'correct_meter'] : work ? ['log_work'] : [];
  const row = choice?.rowId ? rows.find((r) => r.id === choice.rowId) : undefined;
  const allowed = (ops: Form[]) => ops.filter((op) => asset.actions.includes(op));
  if (choice && allowed(row ? recordActions(row, asset) : globals).includes(choice.form) && (!choice.rowId || row)) {
    return (
      <FormEditor
        key={JSON.stringify(choice)}
        {...{ visible, asset, row, day, busy, submit }}
        form={choice.form}
        cancel={() => choose(null)}
      />
    );
  }
  if (choice) choose(null);
  if (!visible) return null;
  const buttons = (ops: Form[], r?: AssetRecord) =>
    allowed(ops).map((op) => (
      <Button
        key={op}
        kind="secondary"
        label={formLabels[op]}
        onPress={() => {
          if (usable()) choose({ form: op, rowId: r?.id ?? null });
        }}
      />
    ));
  return (
    <Stack>
      {buttons(globals)}
      {rows.length ? (
        rows.map((r) => (
          <Card key={r.id}>
            <RecordFacts row={r} />
            {buttons(recordActions(r, asset), r)}
          </Card>
        ))
      ) : (
        <Body>{open ? 'No open service tasks or flags.' : 'No records in this view.'}</Body>
      )}
    </Stack>
  );
}
type EditorProps = Pick<ListProps, 'visible' | 'asset' | 'day' | 'busy' | 'submit'> & {
  row?: AssetRecord;
  form: Form;
  cancel: () => void;
};
function FormEditor({ visible, asset: a, row, day, busy, form, cancel, submit }: EditorProps) {
  const task = row?.tag === 'task' ? row : undefined,
    work = row?.tag === 'work' ? row : undefined;
  const schedule = form === 'add_task' || form === 'edit_task',
    meter = form === 'set_meter' || form === 'correct_meter';
  const performed = form === 'finish_task' || form === 'log_work',
    dated = performed || meter || form === 'resolve_flag' || schedule;
  const costVisible =
    (performed && a.viewer.operator && a.source === 'managed') ||
    (form === 'set_work_cost' && work?.cost.visibility === 'operator');
  const [type, setType] = useState<ServiceType>(),
    [flag, setFlag] = useState<FlagType>('damaged');
  const [resolution, setResolution] = useState<(typeof resolutions)[number]>('checked'),
    [dismiss, setDismiss] = useState<(typeof dismissals)[number]>('duplicate');
  // Defaults come straight from current projection; only the person's keystrokes enter draft state.
  const [when, setWhen] = useState<string>(),
    [kilometres, setKilometres] = useState<string>(),
    [note, setNote] = useState<string>(),
    [cost, setCost] = useState<string>();
  const [clear, setClear] = useState(false);
  if (!costVisible && cost !== undefined) setCost(undefined);
  const dateText = when ?? formatAuDate(schedule ? task?.dueOn : day),
    date = dateText.trim() ? parseEquipmentDate(dateText) : null;
  const kmInput =
    kilometres ?? (schedule && task?.dueKm != null ? String(task.dueKm) : meter && a.meter ? String(a.meter.km) : '');
  const km = kmInput.trim() && /^\d+$/u.test(kmInput.trim()) ? Number(kmInput) : null;
  const text = note ?? (schedule ? (task?.instruction ?? '') : ''),
    category = type ?? (task?.kind === 'service' ? task.type : 'routine');
  const costInput =
    cost ??
    (form === 'set_work_cost' && work?.cost.visibility === 'operator' && work.cost.cents !== null
      ? (work.cost.cents / 100).toFixed(2)
      : '');
  const cents = costVisible && costInput.trim() ? parseDollars(costInput) : null;
  const problem =
    dated && !(meter && clear) && ((dateText.trim() && !date) || (!schedule && !date) || (!schedule && date && date > day))
      ? 'Enter a valid date in DD/MM/YYYY. Recorded events must be today or earlier.'
      : (schedule || meter) && !clear && ((kmInput.trim() && !validKm(km)) || (meter && km === null))
        ? 'Enter a whole odometer reading from 0 to 2,000,000 km.'
        : schedule && !date && km === null
          ? 'Choose a due date, an odometer reading, or both.'
          : [...text].length > 240
            ? 'Keep the note to 240 characters.'
            : costVisible &&
                costInput.trim() &&
                (!/^\d+(\.\d{1,2})?$/u.test(costInput.trim()) || cents === null || cents > 10000000)
              ? 'Enter up to AUD 100,000 with at most two decimal places.'
              : null;
  function save() {
    if (busy || problem || !a.actions.includes(form as Op)) return;
    const base = { assetId: a.id, expected: a.revision },
      workInput = { performedOn: date!, note: text, costCents: cents };
    let draft: AssetDraft;
    switch (form) {
      case 'set_meter':
        draft = { ...base, op: form, input: { on: date!, km: km! } };
        break;
      case 'correct_meter':
        draft = { ...base, op: form, input: clear ? { on: null, km: null } : { on: date!, km: km! } };
        break;
      case 'flag':
        draft = { ...base, op: form, input: { type: flag } };
        break;
      case 'add_task':
      case 'edit_task': {
        const input = {
          type: category,
          instruction: text,
          ...(date ? { dueOn: date, dueKm: km } : { dueOn: null, dueKm: km! }),
        };
        draft =
          form === 'add_task' ? { ...base, op: form, input } : { ...base, op: form, input: { ...input, taskId: task!.id } };
        break;
      }
      case 'log_work':
        draft = { ...base, op: form, input: { ...workInput, type: category } };
        break;
      case 'finish_task':
        draft = { ...base, op: form, input: { ...workInput, taskId: task!.id } };
        break;
      case 'resolve_flag':
        draft = { ...base, op: form, input: { taskId: task!.id, reason: resolution, on: date! } };
        break;
      case 'dismiss':
        draft = { ...base, op: form, input: { taskId: task!.id, reason: dismiss } };
        break;
      case 'reopen':
        draft = { ...base, op: form, input: { taskId: task!.id } };
        break;
      case 'set_work_cost':
        if (work?.cost.visibility !== 'operator') return;
        draft = {
          assetId: a.id,
          expected: null,
          op: form,
          input: { workId: work.id, expectedCostVersion: work.cost.costVersion, costCents: cents },
        };
        break;
      case 'void_work':
        draft = { ...base, op: form, input: { workId: work!.id } };
        break;
    }
    void submit(draft, cancel);
  }
  if (!visible) return null;
  return (
    <Stack>
      <SectionTitle title={formLabels[form]} />
      {row && (
        <Card>
          <RecordFacts row={row} />
        </Card>
      )}
      {form === 'flag' && (
        <Choices minChoiceHeight={48} label="Problem" value={flag} options={options(flagTypes)} onChange={setFlag} />
      )}
      {(schedule || form === 'log_work') && (
        <Choices
          minChoiceHeight={48}
          label="Service type"
          value={category}
          options={options(serviceTypes)}
          onChange={setType}
        />
      )}
      {form === 'resolve_flag' && (
        <Choices
          minChoiceHeight={48}
          label="Outcome"
          value={resolution}
          options={options(resolutions)}
          onChange={setResolution}
        />
      )}
      {form === 'dismiss' && (
        <Choices minChoiceHeight={48} label="Reason" value={dismiss} options={options(dismissals)} onChange={setDismiss} />
      )}
      {form === 'correct_meter' && (
        <Choices
          minChoiceHeight={48}
          label="Correction"
          options={[
            { value: 'set', label: 'Replace reading' },
            { value: 'clear', label: 'Clear reading' },
          ]}
          value={clear ? 'clear' : 'set'}
          onChange={(c) => setClear(c === 'clear')}
        />
      )}
      {dated && !clear && (
        <Field
          label={(schedule ? 'Due date (optional)' : meter ? 'Reading date' : 'Recorded date') + ' (DD/MM/YYYY)'}
          value={dateText}
          onChangeText={setWhen}
        />
      )}
      {(schedule || meter) && !clear && (meter || a.kind === 'vehicle') && (
        <Field
          label={schedule ? 'Due at km (optional)' : 'Odometer km'}
          value={kmInput}
          keyboardType="number-pad"
          onChangeText={setKilometres}
        />
      )}
      {(schedule || performed) && (
        <Field
          label={schedule ? 'Service instructions' : 'Work note'}
          hint={String([...text].length) + ' of 240 characters'}
          multiline
          value={text}
          onChangeText={setNote}
        />
      )}
      {costVisible && (
        <Field
          label="Recorded cost (AUD)"
          hint="Recorded cost · club accounts are handled separately. Leave blank for unknown. Enter 0 for no cost."
          keyboardType="decimal-pad"
          value={costInput}
          onChangeText={setCost}
        />
      )}
      {form === 'void_work' && <Body>The record stays visible as voided. A linked completed task will reopen.</Body>}
      {problem && <Small aria-live="polite">{problem}</Small>}
      <ConfirmButton
        key={JSON.stringify([a.revision, work?.cost.visibility === 'operator' ? work.cost.costVersion : null])}
        label={formLabels[form]}
        confirmLabel={'Confirm ' + formLabels[form].toLowerCase()}
        kind={form === 'void_work' ? 'danger' : 'primary'}
        onConfirm={save}
        disabled={busy || !!problem}
      />
      <Button kind="quiet" label="Back to records" onPress={cancel} />
    </Stack>
  );
}
