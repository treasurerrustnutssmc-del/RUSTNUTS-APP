import { BottomTabBar, BottomTabBarHeightCallbackContext, type BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { CommonActions, useIsFocused } from '@react-navigation/native';
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, BackHandler, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text,
  View, useWindowDimensions, type HostInstance,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts, space } from '../theme';
import { visibleTabNames } from './visibleTabNames';

export function AdaptiveTabBar(props: BottomTabBarProps) {
  const { width, fontScale } = useWindowDimensions();
  const focused = useIsFocused();
  const { state, insets } = props;
  const direct = visibleTabNames(width - insets.left - insets.right, fontScale,
    state.routes.map(route => route.name), state.routes[state.index].name);
  if (direct && !focused) return null;
  return direct ? <SectionsBar {...props} direct={direct} /> : <BottomTabBar {...props} />;
}

type Route = BottomTabBarProps['state']['routes'][number];

function SectionsBar({ navigation, state, descriptors, insets, direct }: BottomTabBarProps & { direct: string[] }) {
  const { height, fontScale, width } = useWindowDimensions();
  const stackControls = (width - insets.left - insets.right) / Math.max(1, fontScale) < 220;
  const [expanded, setExpanded] = useState(false);
  const [keyboard, setKeyboard] = useState(() => Keyboard.isVisible());
  const toggle = useRef<HostInstance | null>(null);
  const firstRow = useRef<HostInstance | null>(null);
  const restoreFocus = useRef(false);
  const active = state.routes[state.index];
  const activeNavigation = descriptors[active.key].navigation;
  const onHeightChange = useContext(BottomTabBarHeightCallbackContext);
  const close = useCallback(() => { restoreFocus.current = true; setExpanded(false); }, []);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => {
      restoreFocus.current = false; setExpanded(false); setKeyboard(true);
    });
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(false));
    const off = activeNavigation.addListener('blur', () => setExpanded(false));
    return () => { show.remove(); hide.remove(); off(); };
  }, [activeNavigation]);

  useEffect(() => {
    if (!expanded && !restoreFocus.current) return;
    restoreFocus.current = false;
    const frame = requestAnimationFrame(() => {
      const target = expanded ? firstRow.current : toggle.current;
      if (!target) return;
      if (Platform.OS === 'web') target.focus();
      else AccessibilityInfo.sendAccessibilityEvent(target, 'focus');
    });
    return () => cancelAnimationFrame(frame);
  }, [expanded]);

  useEffect(() => {
    if (!expanded) return;
    if (Platform.OS === 'web') {
      const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); close(); } };
      document.addEventListener('keydown', escape);
      return () => document.removeEventListener('keydown', escape);
    }
    const back = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => back.remove();
  }, [close, expanded]);

  if (keyboard && descriptors[active.key].options.tabBarHideOnKeyboard) return null;

  function activate(route: Route) {
    const focused = route.key === active.key;
    const repeated = descriptors[route.key].options.tabBarRepeatedPressBehavior;
    const event = navigation.emit({
      type: 'tabPress', target: route.key, canPreventDefault: true,
      data: { behavior: {
        scrollToTop: focused && repeated?.scrollToTop !== false,
        popToTop: focused && repeated?.popToTop !== false,
      } },
    });
    if (event.defaultPrevented) return;
    if (expanded) close();
    if (!focused) navigation.dispatch({ ...CommonActions.navigate(route.name, route.params), target: state.key });
  }

  function destination(route: Route, row: boolean, first = false) {
    const { options } = descriptors[route.key];
    const selected = active.key === route.key;
    const title = options.title ?? route.name;
    const badge = options.tabBarBadge;
    return (
      <Pressable key={route.key} ref={first ? firstRow : undefined} accessibilityRole="tab"
        accessibilityState={{ selected }} aria-selected={selected} accessibilityLabel={options.tabBarAccessibilityLabel ?? title}
        onPress={() => activate(route)} onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
        style={({ pressed }) => [row ? styles.row : styles.shortcut, pressed && styles.pressed]}>
        <Text style={[styles.name, selected && styles.selected]}>{title}</Text>
        {badge !== undefined ? <Text style={styles.badge}>{badge}</Text> : null}
        {row && selected ? <Ionicons name="checkmark" size={20} color={colors.redText} /> : null}
      </Pressable>
    );
  }
  const hiddenBadges = state.routes.filter(route => !direct.includes(route.name) && descriptors[route.key].options.tabBarBadge !== undefined);
  const badgeLabels = hiddenBadges.map(route => descriptors[route.key].options.tabBarAccessibilityLabel ?? route.name);
  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}
      onAccessibilityEscape={expanded ? close : undefined}
      onLayout={event => onHeightChange?.(event.nativeEvent.layout.height)}>
      <View style={stackControls ? undefined : styles.controls}>
        <View accessibilityRole="tablist" style={stackControls ? styles.fullShortcut : styles.shortcuts}>
          {direct.map(name => destination(state.routes.find(route => route.name === name)!, false))}
        </View>
        <Pressable ref={toggle} accessibilityRole="button" accessibilityState={{ expanded }} aria-expanded={expanded}
          accessibilityLabel={['Sections', ...badgeLabels].join(', ')}
          onPress={() => expanded ? close() : setExpanded(true)}
          style={({ pressed }) => [styles.trigger, stackControls && styles.fullTrigger, pressed && styles.pressed]}>
          <Text style={styles.name}>Sections</Text>
          {hiddenBadges.length > 0 ? <View style={styles.dot} /> : null}
          {width / fontScale >= 304 ? <Ionicons name={expanded ? 'chevron-down' : 'chevron-up'} size={14} color={colors.boneDim} /> : null}
        </Pressable>
      </View>
      {expanded ? <ScrollView style={{ maxHeight: Math.max(48, Math.floor(height * 0.36)) }} keyboardShouldPersistTaps="handled">
        <View accessibilityRole="tablist" accessibilityLabel="All sections">
          {state.routes.map((route, index) => destination(route, true, index === 0))}
        </View>
      </ScrollView> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: colors.ink2, borderTopWidth: 1, borderTopColor: colors.line },
  controls: { flexDirection: 'row', alignItems: 'stretch' },
  shortcuts: { flexGrow: 1, flexShrink: 1, flexBasis: 0, flexDirection: 'row' },
  shortcut: { flex: 1, minHeight: 48, paddingVertical: space.xs, alignItems: 'center', justifyContent: 'center' },
  fullShortcut: { flexDirection: 'row' },
  fullTrigger: { maxWidth: '100%', borderLeftWidth: 0, borderTopWidth: 1, borderTopColor: colors.line },
  trigger: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, maxWidth: '52%',
    minHeight: 48, borderLeftWidth: 1, borderLeftColor: colors.line, paddingHorizontal: space.sm },
  row: { minHeight: 48, paddingVertical: space.sm, paddingHorizontal: space.lg, borderTopWidth: 1,
    borderTopColor: colors.line, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { fontFamily: fonts.stencil, fontSize: 15, color: colors.bone, flexShrink: 1 },
  selected: { color: colors.redText },
  pressed: { backgroundColor: colors.steelHi },
  badge: { fontFamily: fonts.stencil, fontSize: 12, color: colors.bone, backgroundColor: colors.redBright,
    paddingHorizontal: space.xs, borderRadius: 3 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.redText },
});
