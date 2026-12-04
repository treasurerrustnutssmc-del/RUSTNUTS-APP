import * as WebBrowser from 'expo-web-browser';
import { Linking } from 'react-native';
import { opensInApp } from '../../domain/inAppBrowser';
import { colors } from '../../theme';

export interface KnowledgeHandoff {
  /** Tests authority and consumes this user choice exactly once. */
  consume(): boolean;
  clear(): void;
  current(): boolean;
  failed(): void;
  returned(): void;
}

export function dispatchKnowledgeHandoff(url: string, origin: KnowledgeHandoff): void {
  const sheet = opensInApp(url);
  if (!origin.consume()) return;
  origin.clear();
  if (!origin.current()) return;
  const failed = () => { if (origin.current()) origin.failed(); };
  try {
    if (sheet) {
      void WebBrowser.openBrowserAsync(url, {
        toolbarColor: colors.ink, secondaryToolbarColor: colors.ink2, controlsColor: colors.redText,
        dismissButtonStyle: 'close', showTitle: true, enableBarCollapsing: true,
      }).then(result => {
        if ((result.type === 'dismiss' || result.type === 'cancel') && origin.current()) origin.returned();
      }, failed);
    } else {
      void Linking.openURL(url).catch(failed);
    }
  } catch {
    failed();
  }
}
