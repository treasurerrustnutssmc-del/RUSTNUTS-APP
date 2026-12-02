import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { chatMemberIdentity } from '../domain/chatMemberIdentity';
import type { Member } from '../domain/types';
import { colors, fonts } from '../theme';

const RUSTY = require('../../assets/skull.png');

/** The approved Rusty shape, tinted as one colour, with white stacked initials inside. */
export function MemberAvatar({ member, size = 44, compact = false, color }: {
  member?: Pick<Member, 'roadName' | 'fullName'>;
  size?: number;
  compact?: boolean;
  color?: { bg: string; fg: string };
}) {
  const identity = chatMemberIdentity(member);
  const headSize = Math.max(36, size);
  const fontSize = compact ? 10 : Math.max(11, Math.round(headSize * 0.27));
  const known = member && color && identity.initials !== '?';
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={identity.name} style={[styles.avatar, { width: headSize, height: headSize }]}>
      <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
        {known ? (
          <>
            <Image source={RUSTY} resizeMode="contain" tintColor={color.bg} style={styles.image} />
            <View style={[styles.letterArea, { top: headSize * 0.14 + 2, height: headSize * 0.6 }]}>
              <Text allowFontScaling={false} style={[styles.initials, { fontSize, lineHeight: fontSize + 1, color: colors.logoPlate }]}>{Array.from(identity.initials).join('\n')}</Text>
            </View>
          </>
        ) : (
          <View style={[styles.unknown, { borderRadius: headSize / 2 }]}>
            <Text style={[styles.initials, { fontSize: headSize * 0.38, color: colors.bone }]}>?</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { flexShrink: 0, position: 'relative' },
  image: { width: '100%', height: '100%' },
  letterArea: { position: 'absolute', left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  initials: { fontFamily: fonts.stencil, textAlign: 'center', includeFontPadding: false },
  unknown: { flex: 1, backgroundColor: colors.steelHi, alignItems: 'center', justifyContent: 'center' },
});
