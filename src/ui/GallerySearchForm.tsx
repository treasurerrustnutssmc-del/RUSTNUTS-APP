import React, { useState } from 'react';
import { View } from 'react-native';
import { contributorChoices, GALLERY_QUERY_MAX, type GallerySearch } from '../domain/gallerySearch';
import type { Member } from '../domain/types';
import type { GallerySearchOptions } from '../data/chat/gallerySearch';
import { formatAuDate } from '../domain/dates';
import { melbourneDate } from '../domain/rides';
import { space } from '../theme';
import { Button, Field, ListRow, Small } from './primitives';

type Choice = { id: string; name: string };
function FilterChoice({ label, anyLabel, choices, value, onChange }: {
  label: string; anyLabel: string; choices: Choice[]; value: string | null; onChange: (id: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(8);
  const matches = choices.filter((choice) => choice.name.toLowerCase().includes(query.trim().toLowerCase()));
  const choose = (id: string | null) => { onChange(id); setOpen(false); setQuery(''); setLimit(8); };
  return (
    <View style={{ gap: space.sm }}>
      <ListRow title={label} subtitle={choices.find((choice) => choice.id === value)?.name ?? (value ? 'Selected filter' : anyLabel)}
        onPress={() => setOpen(!open)} last />
      {open ? <View style={{ gap: space.sm }}>
        {choices.length > 8 ? <Field label={`Find ${label.toLowerCase()}`} value={query} onChangeText={(text) => { setQuery(text); setLimit(8); }} autoCapitalize="none" /> : null}
        <ListRow title={anyLabel} checked={value === null} onPress={() => choose(null)} />
        {matches.slice(0, limit).map((choice) => <ListRow key={choice.id} title={choice.name} checked={value === choice.id} onPress={() => choose(choice.id)} />)}
        {!matches.length ? <Small>No matching choices.</Small> : null}
        {matches.length > limit ? <Button label="More choices" kind="secondary" onPress={() => setLimit(limit + 12)} /> : null}
      </View> : null}
    </View>
  );
}

export function GallerySearchForm({ mode, value, onChange, onSearch, onClear, busy, options, members }: {
  mode: 'photos' | 'albums'; value: GallerySearch; onChange: (value: GallerySearch) => void;
  onSearch: () => void; onClear: () => void; busy: boolean; options: GallerySearchOptions | null; members: Member[];
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterCount = Number(value.year !== null) + (mode === 'photos' ? Number(value.rideId !== null) + Number(value.authorId !== null) : 0);
  const years = mode === 'photos' ? options?.postedYears : options?.rideYears;
  const submit = () => { setFiltersOpen(false); onSearch(); };
  return (
    <View style={{ gap: space.sm }}>
      <Field label={mode === 'photos' ? 'Find photos and videos' : 'Find a ride album'} value={value.query}
        placeholder={mode === 'photos' ? 'Caption, ride or place' : 'Ride name or place'} maxLength={GALLERY_QUERY_MAX}
        onChangeText={(query) => onChange({ ...value, query })} returnKeyType="search" onSubmitEditing={submit} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button label="Search" kind="secondary" icon="search-outline" onPress={submit} busy={busy} />
        <Button label={`${filtersOpen ? 'Hide filters' : 'Filters'}${filterCount ? ` (${filterCount})` : ''}`} kind="secondary"
          icon="options-outline" onPress={() => setFiltersOpen(!filtersOpen)} />
        {value.query || filterCount ? <Button label="Clear" kind="secondary" onPress={onClear} /> : null}
      </View>
      {filtersOpen ? <View style={{ gap: space.sm }}>
        <Small>{mode === 'photos' ? 'Posted year is when it was added, not when the ride happened.' : 'Ride year is when the ride started.'}</Small>
        <FilterChoice label={mode === 'photos' ? 'Posted year' : 'Ride year'} anyLabel="All years"
          choices={(years ?? []).map((year) => ({ id: String(year), name: String(year) }))} value={value.year === null ? null : String(value.year)}
          onChange={(year) => onChange({ ...value, year: year === null ? null : Number(year) })} />
        {mode === 'photos' ? <>
          <FilterChoice label="Ride" anyLabel="All rides and Club life" value={value.rideId}
            choices={(options?.rides ?? []).map((ride) => ({ id: ride.id, name: `${ride.title} · ${formatAuDate(melbourneDate(ride.startsAt))}` }))}
            onChange={(rideId) => onChange({ ...value, rideId })} />
          <FilterChoice label="Added by" anyLabel="Everyone" value={value.authorId}
            choices={contributorChoices(options?.authorIds ?? [], members)} onChange={(authorId) => onChange({ ...value, authorId })} />
        </> : null}
        <Button label="Apply filters" kind="secondary" onPress={submit} busy={busy} />
      </View> : null}
    </View>
  );
}
