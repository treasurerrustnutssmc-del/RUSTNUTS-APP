import { useBikeMaintenance } from '../data/BikeMaintenanceProvider';
import React, { useEffect, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { useClub } from '../data/ClubStore';
import { validateAdult, validateApplicationBike } from '../data/clubContext';
import { useToast } from '../ui/Toast';
import { JOIN_FIELDS, JOIN_STEPS, shownError, stepProblems, type JoinField } from '../domain/joinSteps';
import { DEMO_PERSONAS } from '../data/demoData';
import { STATUS_LABEL } from '../domain/labels';
import { canUseCharityRiderHome } from '../domain/charityRiderHome';
import { displayName, initials } from '../domain/profile';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { RootParams, RootScreen } from '../navigation/types';
import { IntroProgressCard } from './fng'; // Stage 4
import { isReviewerEmail } from '../domain/reviewer'; // Store review demo
import { ClubLinksSection } from './clubLinks'; // Club links
import { SponsorsSection } from './sponsors'; // Sponsors
import { PrivacyPolicyRow } from './privacy'; // Privacy policy
import { PostingRulesRow } from './postingRules'; // Chat and posting rules
import { colors, space, type } from '../theme';
import {
  Avatar,
  Body,
  Button,
  Card,
  Choices,
  Disclosure,
  Display,
  Field,
  Flannel,
  H1,
  H2,
  IconBadge,
  Label,
  ListRow,
  Logo,
  Notice,
  Row,
  Screen,
  Small,
  Stack,
  Toggle,
} from '../ui/primitives';

export function WelcomeScreen({ navigation }: RootScreen<'Welcome'>) {
  const { data, isDemo, level, me, authEmail, loading, needsApplication, loadError } = useClub();
  const charityHome = canUseCharityRiderHome({
    level, signedIn: !!(me || authEmail), loading, needsApplication, hasLoadError: !!loadError,
  });
  const [linksOpen, setLinksOpen] = useState(true);
  return (
    <Screen padTop>
      <Flannel style={{ alignItems: 'center', paddingVertical: space.xl }}>
        <Logo width={280} />
      </Flannel>
      <Stack gap={space.sm}>
        <Display>Rust Till Dust</Display>
        <Body>
          Ride with us for a good cause, or sign in for club rides, chat and members’ business.
        </Body>
      </Stack>
      <Stack gap={space.sm}>
        <Button label={charityHome ? 'Charity Rider' : 'Charity rides & events'} icon="bicycle-outline"
          onPress={() => charityHome ? navigation.navigate('CharityRider') : navigation.navigate('GuestCharity')} />
        <Small>No club account needed to browse, book or help.</Small>
        <Button label="Member sign in" kind="secondary" icon="log-in-outline" onPress={() => navigation.navigate('SignIn')} />
        <Button
          label="Ask to join"
          kind="secondary"
          onPress={() => (isDemo ? navigation.navigate('Join') : navigation.navigate('SignIn', { joining: true }))}
        />
      </Stack>

      <Card style={{ padding: 0, gap: 0 }}>
        <View style={{ padding: space.lg, paddingBottom: space.sm }}>
          <H2>Our chapters</H2>
        </View>
        {data.chapters.map((c, i) => (
          <ListRow
            key={c.id}
            last={i === data.chapters.length - 1}
            left={<IconBadge icon="flag" tone="red" />}
            title={c.name}
            subtitle={`${c.area}, ${c.state}`}
          />
        ))}
      </Card>

      <Card>
        <Row style={{ gap: space.md, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
          <IconBadge icon="heart" />
          <View style={{ flex: 1, gap: 4 }}>
            <Body strong>No one rides alone</Body>
            <Small>
              Lifeline is there 24/7 on 13 11 14. Every 24/7 support line is one tap away in Support.
            </Small>
          </View>
        </Row>
        <Button
          label="Support"
          kind="secondary"
          icon="heart-outline"
          onPress={() => navigation.navigate('Support')}
        />
      </Card>

      {/* Club links: the website, shop, podcast and socials, folded so the first screen stays calm */}
      <Disclosure title="Find the club online" summary="Website, shops, podcast and socials" open={linksOpen} onToggle={() => setLinksOpen((o) => !o)}>
        <ClubLinksSection withoutSupport />
      </Disclosure>
      {/* Sponsors: anyone with the app sees them */}
      <SponsorsSection />
      <PrivacyPolicyRow />

      <Small style={{ textAlign: 'center' }}>Rustnuts Social Motorcycle Club Incorporated · Greater Melbourne</Small>
    </Screen>
  );
}

export function SignInScreen({ route, navigation }: RootScreen<'SignIn'>) {
  const { isDemo, signInAs, data, sendCode, verifyCode } = useClub();
  const toast = useToast();
  const joining = route.params?.joining ?? false;
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoNote, setDemoNote] = useState(false);
  const people = DEMO_PERSONAS.filter((p) => p.memberId !== null);
  const emailOk = /^\S+@\S+\.\S+$/.test(email.trim());

  const send = async () => {
    if (isDemo) {
      setDemoNote(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await sendCode(email);
      if (step === 'code') toast('New code sent');
      setStep('code');
      setCode('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError(null);
    try {
      await verifyCode(email, code);
      // Signing in switches the app over to the right screens by itself.
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Stack gap={space.sm}>
        <H1 level={1}>{joining ? 'First, your email' : 'Member sign in'}</H1>
        <Body>
          {step === 'code' && isReviewerEmail(email)
            ? 'Enter the code from the store review notes.'
            : step === 'code'
            ? `We've emailed a code to ${email.trim()}. It lasts an hour. Check your junk folder if it's not there.`
            : joining
              ? 'No passwords. Enter your email and we’ll send a code to confirm it’s you, then you can fill in your details.'
              : 'No passwords. Enter your email and we’ll send a code to sign in with.'}
        </Body>
      </Stack>

      <Button label="Just here for a charity event?" kind="secondary" onPress={() => navigation.navigate('GuestCharity')} />
      {step === 'email' ? (
        <>
          <Field
            label="Email"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            inputMode="email"
            onSubmitEditing={() => emailOk && send()}
          />
          <Button label="Email me a code" icon="mail-outline" onPress={send} disabled={!emailOk} busy={busy} />
        </>
      ) : (
        <>
          <Field
            label={isReviewerEmail(email) ? 'Review code' : 'Code from the email'}
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, ''))}
            placeholder="123456"
            keyboardType="number-pad"
            inputMode="numeric"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={10}
            onSubmitEditing={() => code.length >= 6 && verify()}
          />
          <Button label="Sign in" icon="log-in-outline" onPress={verify} disabled={code.length < 6} busy={busy} />
          <Row style={{ gap: space.sm }}>
            <Button label="Send a new code" kind="quiet" onPress={send} />
            <Button label="Different email" kind="quiet" onPress={() => { setStep('email'); setError(null); }} />
          </Row>
        </>
      )}

      {error ? <Notice tone="danger">{error}</Notice> : null}
      <PrivacyPolicyRow />

      {isDemo ? (
        <>
          {demoNote ? (
            <Notice tone="warn" title="This is the demo build">
              No emails go out. Pick someone below to see the app as them.
            </Notice>
          ) : null}
          <Card style={{ padding: 0, gap: 0 }}>
            <View style={{ padding: space.lg, paddingBottom: space.sm, gap: 4 }}>
              <Label>Demo: sign in as</Label>
              <Small>Made-up members, one for each access level.</Small>
            </View>
            {people.map((p, i) => {
              const m = data.members.find((x) => x.id === p.memberId)!;
              return (
                <ListRow
                  key={p.level}
                  last={i === people.length - 1}
                  left={<Avatar text={initials(m)} size={40} />}
                  title={`${displayName(m)} · ${p.label}`}
                  subtitle={p.blurb}
                  onPress={() => signInAs(p.memberId)}
                />
              );
            })}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

type JoinAs = 'introduced' | 'supporter' | 'family';

export function JoinScreen() {
  const { data, submitApplication, isDemo, authEmail, signOut, today } = useClub();
  const navigation = useNavigation<NavigationProp<RootParams>>(); // Delete my account
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [form, setForm] = useState({
    fullName: '',
    roadName: '',
    email: '',
    phone: '',
    introducedBy: '',
    note: '',
    make: '',
    model: '',
    year: '',
  });
  const [chapterId, setChapterId] = useState<string | null>(null);
  const [joinAs, setJoinAs] = useState<JoinAs>('introduced');
  const [adult, setAdult] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<JoinField, boolean>>>({});
  const [step, setStep] = useState(0);
  const touch = (...keys: JoinField[]) => setTouched((t) => ({ ...t, ...Object.fromEntries(keys.map((k) => [k, true])) }));
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const errors: Record<JoinField, string | null> = {
    fullName: form.fullName.trim() ? null : 'Add your full name.',
    email: !isDemo || /^\S+@\S+\.\S+$/.test(form.email.trim()) ? null : 'Add an email address we can send your code to.',
    phone: form.phone.replace(/\D/g, '').length >= 8 ? null : 'Add a mobile number.',
    chapter: chapterId ? null : 'Pick the chapter you ride with.',
    adult: validateAdult(adult),
    // Make and model go together; the year has its own rule. Same checks the database makes.
    bikeParts: validateApplicationBike({ make: form.make, model: form.model, year: null }, today),
    year: !form.year.trim()
      ? null
      : !/^\d{4}$/.test(form.year.trim())
        ? 'Use a four-digit year, like 2019.'
        : !form.make.trim() && !form.model.trim()
          ? validateApplicationBike({ make: '', model: '', year: Number(form.year) }, today)
          : validateApplicationBike({ make: 'any', model: 'any', year: Number(form.year) }, today),
  };
  const valid = Object.values(errors).every((e) => e === null);
  const err = (k: JoinField) => shownError(errors[k], !!touched[k]);
  // Next checks this step's own fields; a problem keeps the person here with the field marked.
  const next = () => {
    if (stepProblems(errors, step).length > 0) {
      touch(...JOIN_STEPS[step].fields);
      return;
    }
    setStep(step + 1);
  };

  const submit = async () => {
    if (!valid || !chapterId) {
      touch(...JOIN_FIELDS);
      const blocked = JOIN_STEPS.findIndex((_, i) => stepProblems(errors, i).length > 0);
      if (blocked >= 0) setStep(blocked);
      return;
    }
    setBusy(true);
    setSubmitError(null);
    try {
      await submitApplication({
      chapterId,
      fullName: form.fullName,
      roadName: form.roadName,
      email: isDemo ? form.email : authEmail ?? '',
      phone: form.phone,
      introducedBy: form.introducedBy,
      note: form.note,
      status: joinAs,
      bike: { make: form.make, model: form.model, year: form.year.trim() ? Number(form.year) : null },
      });
    } catch (e) {
      setSubmitError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scrollToTopKey={step}>
      <Stack gap={space.sm}>
        <H1 level={1}>Ask to join</H1>
        <Body>
          Your chapter’s board checks every request. Most people are introduced by a member and come along to a
          couple of meetings and a ride first.
        </Body>
      </Stack>

      <Button label="Charity events · no membership needed" kind="secondary" onPress={() => navigation.navigate('GuestCharity')} />
      <View accessibilityLiveRegion="polite">
        <Small>
          Step {step + 1} of {JOIN_STEPS.length}: {JOIN_STEPS[step].title}
        </Small>
      </View>

      {stepProblems(errors, step).some((f) => touched[f]) ? <Notice tone="danger" title="A few things to fix">Check the fields marked in red.</Notice> : null}

      {step === 0 ? (
        <>
          <Card>
            <Field label="Full name" value={form.fullName} onChangeText={set('fullName')} onBlur={() => touch('fullName')} autoComplete="name" error={err('fullName')} />
            <Field label="Road name (if you have one)" value={form.roadName} onChangeText={set('roadName')} hint="What everyone calls you on a ride." />
            {isDemo ? (
              <Field
                label="Email"
                value={form.email}
                onChangeText={set('email')}
                onBlur={() => touch('email')}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                inputMode="email"
                error={err('email')}
              />
            ) : (
              <View style={{ gap: 2 }}>
                <Label>Email</Label>
                <Body>{authEmail}</Body>
              </View>
            )}
            <Field label="Mobile" value={form.phone} onChangeText={set('phone')} onBlur={() => touch('phone')} keyboardType="phone-pad" autoComplete="tel" inputMode="tel" error={err('phone')} />
          </Card>

          <Card>
            <Toggle
              label="I’m 18 or over"
              description="The app is for adults, Family included."
              value={adult}
              onChange={(v) => {
                setAdult(v);
                touch('adult');
              }}
            />
            {err('adult') ? <Small style={{ color: colors.danger }}>{err('adult')}</Small> : null}
          </Card>
        </>
      ) : null}

      {step === 1 ? (
        <Card>
          <Choices
            label="Chapter"
            options={data.chapters.map((c) => ({ value: c.id, label: `${c.name} · ${c.area}` }))}
            value={chapterId}
            onChange={(v) => {
              setChapterId(v);
              touch('chapter');
            }}
          />
          {err('chapter') ? <Small style={{ color: colors.danger }}>{err('chapter')}</Small> : null}
          <Choices<JoinAs>
            label="I’m joining as"
            options={[
              { value: 'introduced', label: 'A rider' },
              { value: 'supporter', label: STATUS_LABEL.supporter },
              { value: 'family', label: 'Family of a member' },
            ]}
            value={joinAs}
            onChange={setJoinAs}
          />
          <Field label="Who introduced you?" value={form.introducedBy} onChangeText={set('introducedBy')} placeholder="A member’s name or road name" />
        </Card>
      ) : null}

      {step === 2 ? (
        <>
          <Card>
            <Label>Your bike (optional)</Label>
            <Row style={{ gap: space.sm, alignItems: 'flex-start' }}>
              <View style={{ flex: 1, minWidth: 140 }}>
                <Field label="Make" value={form.make} onChangeText={set('make')} onBlur={() => touch('bikeParts')} placeholder="Harley-Davidson" />
              </View>
              <View style={{ flex: 1, minWidth: 140 }}>
                <Field label="Model" value={form.model} onChangeText={set('model')} onBlur={() => touch('bikeParts')} placeholder="Street Bob" error={err('bikeParts')} />
              </View>
            </Row>
            <Field label="Year" value={form.year} onChangeText={set('year')} onBlur={() => touch('year')} keyboardType="number-pad" inputMode="numeric" maxLength={4} error={err('year')} />
          </Card>

          <Field
            label="Anything the board should know?"
            value={form.note}
            onChangeText={set('note')}
            multiline
            placeholder="How long you’ve been riding, who you ride with…"
          />
        </>
      ) : null}

      {submitError ? <Notice tone="danger">{submitError}</Notice> : null}
      <PrivacyPolicyRow />
      <Row style={{ gap: space.sm }}>
        {step > 0 ? <Button label="Back" kind="secondary" onPress={() => setStep(step - 1)} style={{ flex: 1 }} /> : null}
        {step < JOIN_STEPS.length - 1 ? (
          <Button label="Next" icon="arrow-forward" onPress={next} style={{ flex: 2 }} />
        ) : (
          <Button label="Send my request" icon="paper-plane-outline" onPress={submit} busy={busy} style={{ flex: 2 }} />
        )}
      </Row>
      {!isDemo ? <Button label="Sign out" kind="quiet" onPress={() => signOut()} /> : null}
      {/* Delete my account: signed in, but not asked to join yet */}
      {!isDemo && authEmail ? <Button label="Delete my account" kind="quiet" onPress={() => navigation.navigate('DeleteAccount')} /> : null}
    </Screen>
  );
}

export function PendingScreen({ navigation }: RootScreen<'Pending'>) {
  const { me, data, signOut, refresh, isDemo } = useClub();
  const maintenance = useBikeMaintenance();
  const [checking, setChecking] = useState(false);
  // Coming back to the app checks again, so an approval shows up without restarting.
  useEffect(() => {
    if (isDemo) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh().catch(() => {});
    });
    return () => sub.remove();
  }, [isDemo, refresh]);
  if (!me) return null;
  const chapter = data.chapters.find((c) => c.id === me.chapterId);
  const declined = me.approval === 'declined';
  // Member content rules: the chapter board paused their access
  const suspended = me.approval === 'suspended';
  const priv = data.privates.find((p) => p.memberId === me.id);

  return (
    <Screen padTop onRefresh={isDemo ? undefined : refresh}>
      <Flannel style={{ alignItems: 'center' }}>
        <Logo width={180} />
      </Flannel>
      {suspended ? (
        <Stack gap={space.sm}>
          <H1>Your app access is suspended</H1>
          <Body>
            The {chapter?.name} chapter board has paused your access to the club’s chats, posts and records. Talk to
            your chapter board about what happens next.
          </Body>
        </Stack>
      ) : declined ? (
        <Stack gap={space.sm}>
          <H1>Request not approved</H1>
          <Body>
            The {chapter?.name} board didn’t approve this request. If you think that’s a mistake, have a chat with
            the member who introduced you.
          </Body>
        </Stack>
      ) : (
        <Stack gap={space.sm}>
          <H1 level={1}>Thanks, {me.fullName.split(' ')[0]}</H1>
          <Body>
            The {chapter?.name} chapter board has your request. Once they approve it, the rest of the app opens up
            here.{isDemo ? '' : ' Pull down or tap Check again to see if it’s happened.'}
          </Body>
        </Stack>
      )}

      <Button label="Browse public charity events" kind="secondary" onPress={() => navigation.navigate('GuestCharity')} />
      {!maintenance.loading && !maintenance.error && maintenance.data.length > 0 ? <Button label="My service history" kind="secondary" icon="build-outline" onPress={() => navigation.navigate('BikeMaintenance')} /> : null}
      {!declined && !suspended && me.status === 'introduced' ? (
        <>
          <IntroProgressCard member={me} self />
          <Button label="Check in" kind="secondary" icon="hand-right-outline" onPress={() => navigation.navigate('CheckIn')} />
        </>
      ) : null}

      {!suspended ? (
        <Card>
          <Label>What you sent</Label>
          <Row style={{ gap: space.md, flexWrap: 'nowrap' }}>
            <Avatar text={initials(me)} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={type.name}>{me.fullName}{me.roadName ? ` · ${me.roadName}` : ''}</Text>
              <Small>
                {chapter?.name} chapter · joining as {me.status === 'introduced' ? 'a rider' : STATUS_LABEL[me.status].toLowerCase()}
              </Small>
              {priv?.introducedBy ? <Small>Introduced by {priv.introducedBy}</Small> : null}
            </View>
          </Row>
        </Card>
      ) : null}

      {/* Stage 5C: the Registered Rules and the Constitution are free to applicants (15.7) */}
      {!declined && !suspended ? (
        <Button label="Read the Constitution" kind="secondary" icon="library-outline" onPress={() => navigation.navigate('Documents')} />
      ) : null}

      {!declined && !suspended && !isDemo ? (
        <Button
          label="Check again"
          icon="refresh"
          busy={checking}
          onPress={async () => {
            setChecking(true);
            await refresh().catch(() => {});
            setChecking(false);
          }}
        />
      ) : null}
      {/* Sponsors: anyone with the app sees them */}
      <SponsorsSection />
      <PrivacyPolicyRow />
      <PostingRulesRow />
      <Button label="Sign out" kind="secondary" icon="log-out-outline" onPress={() => signOut()} />
      {/* Delete my account */}
      <Button label="Delete my account" kind="quiet" onPress={() => navigation.navigate('DeleteAccount')} />
    </Screen>
  );
}

/** Signed in, but the club data didn't come through (no signal, usually). */
export function LoadErrorScreen() {
  const { loadError, refresh, signOut } = useClub();
  const [busy, setBusy] = useState(false);
  return (
    <Screen padTop>
      <View style={{ alignItems: 'center' }}>
        <Logo width={160} />
      </View>
      <Stack gap={space.sm}>
        <H1>Couldn’t reach the club</H1>
        <Body>{loadError ?? 'Something went wrong.'} Nothing you’ve already sent is lost.</Body>
      </Stack>
      <Button
        label="Try again"
        icon="refresh"
        busy={busy}
        onPress={async () => {
          setBusy(true);
          await refresh().catch(() => {});
          setBusy(false);
        }}
      />
      <Button label="Sign out" kind="quiet" onPress={() => signOut()} />
    </Screen>
  );
}
