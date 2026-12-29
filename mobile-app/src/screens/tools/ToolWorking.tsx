import { View } from 'react-native';

import { useUi } from '../../hooks/useAppTheme';
import { useTx } from '../../i18n';
import { Icon, type IconName } from '../../ui/Icon';
import { PillButton } from '../../ui/PillButton';
import { ToolScaffold } from '../../ui/ToolScaffold';
import { uiDark } from '../../ui/tokens';
import { UiText } from '../../ui/UiText';

/**
 * Working screen for tools that go page by page: icon, heading, live message, progress bar and
 * Cancel. `fraction` is the share done, 0 to 1. Close and Android back also cancel.
 */
export function ToolWorking({
  title,
  icon,
  iconColor,
  heading,
  message,
  fraction,
  onCancel,
}: {
  title: string;
  icon: IconName;
  iconColor: string;
  heading: string;
  message: string;
  fraction: number;
  onCancel: () => void;
}) {
  const ui = useUi();
  const tx = useTx();
  const percent = Math.round(fraction * 100);
  return (
    <ToolScaffold title={title} leadingIcon="close" onLeading={onCancel}>
      <View style={{ paddingTop: 96, paddingHorizontal: 32, alignItems: 'center', gap: 12 }}>
        <Icon name={icon} size={48} color={iconColor} />
        <UiText variant="title" accessibilityRole="header" style={{ marginTop: 8 }}>
          {heading}
        </UiText>
        <UiText
          variant="body"
          color={ui.inkLabel}
          accessibilityLiveRegion="polite"
          style={{ textAlign: 'center' }}
        >
          {message}
        </UiText>
        <View
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: percent }}
          style={{
            alignSelf: 'stretch',
            height: 6,
            marginTop: 12,
            borderRadius: 9999,
            backgroundColor: ui === uiDark ? ui.fill : '#E4E4E7',
            overflow: 'hidden',
          }}
        >
          <View
            style={{
              width: `${percent}%`,
              height: '100%',
              borderRadius: 9999,
              backgroundColor: ui.brand,
            }}
          />
        </View>
        <UiText variant="meta" color={ui.inkSecondary} style={{ marginTop: 12 }}>
          {tx('Keep the app open until it finishes.', 'पूरा होने तक ऐप खुला रखें।')}
        </UiText>
        <PillButton kind="text" title={tx('Cancel', 'रद्द करें')} onPress={onCancel} />
      </View>
    </ToolScaffold>
  );
}
