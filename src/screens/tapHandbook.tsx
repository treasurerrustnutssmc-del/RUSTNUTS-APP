import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import type { RootScreen } from '../navigation/types';
import { findHandbookTopics, handbookSections, handbookTopics, type HandbookAudience } from '../domain/tapHandbook';
import { handbookLinkForPage } from '../domain/handbookLinks';
import { handbookImages } from '../handbook/images';
import { Body, Button, Card, Field, H2, ListRow, Screen, SectionTitle, Skull, Small } from '../ui/primitives';

function Contents({ audience, eventTitle, open, close }: {
  audience: HandbookAudience; eventTitle?: string; open: (page: number) => void; close: () => void;
}) {
  const [query, setQuery] = useState('');
  const matches = findHandbookTopics(audience, query);
  return <Screen>
    {eventTitle ? <H2>{eventTitle}</H2> : null}
    <Body>{audience === 'charity' ? 'Book a place, sign for the ride or find your event pass. Choose the section for the person signing.' : 'Choose a topic to see where to tap. Your membership and office determine which tools appear in the app.'}</Body>
    <Small>Build 10 screenshots show a practice club. Use Back to return to your own screen.</Small>
    {audience === 'member' ? <Field label="Find a handbook topic" placeholder="Try fees, photos or handover" value={query} onChangeText={setQuery} /> : null}
    {handbookSections.map(section => {
      const entries = matches.filter(topic => topic.page >= section.first && topic.page <= section.last);
      if (!entries.length) return null;
      return <React.Fragment key={section.first}>
        <SectionTitle title={section.title} />
        <Card style={{ padding: 0, gap: 0 }}>{entries.map((topic, index) =>
          <ListRow key={topic.page} title={topic.title} last={index === entries.length - 1} onPress={() => open(topic.page)} />
        )}</Card>
      </React.Fragment>;
    })}
    <Button label="Close guide" kind="quiet" onPress={close} />
    {!matches.length ? <Body>No matching topics. Try another word.</Body> : null}
  </Screen>;
}

function Topic({ audience, page, next, back, openApp }: {
  audience: HandbookAudience; page: number; next: (page: number) => void; back: () => void; openApp: (key: string) => void;
}) {
  const topics = handbookTopics(audience);
  const index = topics.findIndex(topic => topic.page === page);
  const topic = topics[index];
  if (!topic) return <Screen><Body>This topic is unavailable in this guide.</Body><Button label="Back to topics" onPress={back} /></Screen>;
  const appLink = handbookLinkForPage(page);
  const chooseSigner = page === 9;
  const finishedSigning = page === 12 || page === 15 || page === 19;
  const following = finishedSigning ? topics.find(item => item.page === 20) : topics[index + 1];
  return <Screen scrollToTopKey={page}>
    <H2>{topic.title}</H2><Body>{topic.intro}</Body>
    {appLink ? <Pressable accessibilityRole="button" accessibilityLabel={'Open in app: ' + appLink.label}
      onPress={() => openApp(appLink.key)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
      <Skull size={25} /><Body strong>{'Open in app · ' + appLink.label}</Body>
    </Pressable> : null}
    {topic.figures.map(figure => <React.Fragment key={figure.id}>
      <SectionTitle title={figure.caption} />
      <View style={{ width: '100%', maxWidth: 540, alignSelf: 'center', aspectRatio: figure.aspect }}>
        <Image source={handbookImages[figure.id]} resizeMode="contain" style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]}
          accessible accessibilityLabel={figure.caption + ', example screenshot'} />
      </View>
      {figure.steps.map(step => <Body key={step} strong>{step}</Body>)}
    </React.Fragment>)}
    {topic.paragraphs.map(([heading, body]) => <React.Fragment key={heading}>
      <SectionTitle title={heading} /><Body>{body}</Body>
    </React.Fragment>)}
    {chooseSigner ? <>
      <SectionTitle title="Who is signing?" />
      <Button label="Adult rider" onPress={() => next(10)} />
      <Button label="Adult passenger" kind="secondary" onPress={() => next(13)} />
      <Button label="Parent or guardian" kind="secondary" onPress={() => next(16)} />
    </> : null}
    {!chooseSigner && following ? <Button label={'Next: ' + following.title} onPress={() => next(following.page)} /> : null}
    <Button label="Back to topics" kind="secondary" onPress={back} />
  </Screen>;
}

export function MemberHandbookScreen({ navigation }: RootScreen<'MemberHandbook'>) {
  return <Contents audience="member" close={() => navigation.goBack()} open={page => navigation.navigate('MemberHandbookTopic', { page })} />;
}
export function MemberHandbookTopicScreen({ navigation, route }: RootScreen<'MemberHandbookTopic'>) {
  return <Topic audience="member" page={route.params.page} back={() => navigation.goBack()} openApp={key => navigation.navigate('HandbookOpen', { key })} next={page => navigation.replace('MemberHandbookTopic', { page })} />;
}
export function CharityGuideScreen({ navigation, route }: RootScreen<'CharityGuide'>) {
  return <Contents audience="charity" close={() => navigation.goBack()} eventTitle={route.params?.eventTitle} open={page => navigation.navigate('CharityGuideTopic', { page })} />;
}
export function CharityGuideTopicScreen({ navigation, route }: RootScreen<'CharityGuideTopic'>) {
  return <Topic audience="charity" page={route.params.page} back={() => navigation.goBack()} openApp={key => navigation.navigate('HandbookOpen', { key })} next={page => navigation.replace('CharityGuideTopic', { page })} />;
}

