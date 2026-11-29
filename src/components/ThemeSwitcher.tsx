import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control';
import type { ThemePreference } from '../theme.ts';
import './ThemeSwitcher.css';

const ICON_PROPS = {
  'aria-hidden': true,
  width: 13,
  height: 13,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.4,
  strokeLinecap: 'round',
} as const;

/**
 * Light/dark/system preference switcher — masthead chrome, constant across
 * themes exactly like the masthead it sits in. Three icon segments in the
 * masthead's own register: no type, no new chrome colors, the checked
 * segment takes the masthead's active-treatment grammar. The control is a
 * ui-sdk radio group: one tab stop, arrows move and check.
 */
export function ThemeSwitcher({
  theme,
  onThemeChange,
}: {
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
}) {
  return (
    <SegmentedControl
      aria-label="Theme"
      className="themeswitch"
      value={theme}
      onValueChange={(value) => {
        if (value !== null) {
          onThemeChange(value);
        }
      }}
    >
      <SegmentedControlIndicator />
      <SegmentedControlItem value="light" aria-label="Light theme" title="Light">
        <svg {...ICON_PROPS}>
          <circle cx="8" cy="8" r="3" />
          <path d="M8 1.6v1.7M8 12.7v1.7M1.6 8h1.7M12.7 8h1.7M3.5 3.5l1.2 1.2M11.3 11.3l1.2 1.2M12.5 3.5l-1.2 1.2M4.7 11.3l-1.2 1.2" />
        </svg>
      </SegmentedControlItem>
      <SegmentedControlItem value="dark" aria-label="Dark theme" title="Dark">
        <svg {...ICON_PROPS}>
          <path d="M13.4 9.7A5.8 5.8 0 1 1 6.3 2.6a4.7 4.7 0 0 0 7.1 7.1z" />
        </svg>
      </SegmentedControlItem>
      <SegmentedControlItem value="system" aria-label="System theme" title="System">
        <svg {...ICON_PROPS}>
          <rect x="1.8" y="2.6" width="12.4" height="8.6" />
          <path d="M8 11.2v2M5.4 14.4h5.2" />
        </svg>
      </SegmentedControlItem>
    </SegmentedControl>
  );
}
