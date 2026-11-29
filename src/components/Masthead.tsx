import { flushSync } from 'react-dom';
import { Input } from '@ui-sdk/react/input';
import type { ThemePreference } from '../theme.ts';
import { CopyAction } from './CopyAction.tsx';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';
import './Masthead.css';

/**
 * Dark masthead: product tile + FACTORY INDEX wordmark, CAT. NO. furniture,
 * primary nav, and the catalog search field with the register count.
 * Issue #6's Copy link lives here rather than the parameter strip: the
 * strip's full default parameter readout leaves no honest room for it,
 * and a whole-viewer share action is global chrome — which is what the
 * masthead is. It sits outside the inert nav furniture, in the search
 * cluster, visibly separate from the links that do nothing.
 */
export function Masthead({
  query,
  productCount,
  categoryCount,
  inert,
  phone = false,
  theme,
  onQueryChange,
  onThemeChange,
}: {
  query: string;
  productCount: number;
  categoryCount: number;
  /** True while a full-screen phone view covers the list — covered chrome
      must not be interactive. Never true on desktop. */
  inert?: boolean;
  /** Phones get the short placeholder: the count lives in the control bar,
      and a 390px field can't carry the desktop's full invitation. */
  phone?: boolean;
  theme: ThemePreference;
  onQueryChange: (query: string) => void;
  onThemeChange: (theme: ThemePreference) => void;
}) {
  return (
    <header className="masthead" inert={inert}>
      <div className="mark">
        <span className="tile">F</span>
        <b>Factory Index</b>
        <span className="mono catno">CAT. NO. FIX-239</span>
      </div>
      <nav className="mastnav" aria-label="Primary">
        <a className="on" href="#">
          Index
        </a>
        <a href="#">Categories</a>
        <a href="#">Topics</a>
        <a href="#">About</a>
      </nav>
      <div className="mastsearch">
        <Input
          type="search"
          placeholder={
            phone
              ? 'Search products'
              : `Search ${productCount} products — name, topic, license…`
          }
          aria-label="Search products"
          value={query}
          onValueChange={(value, details) => {
            if (details.source === 'agent') {
              flushSync(() => onQueryChange(value));
            } else {
              onQueryChange(value);
            }
          }}
        />
        <CopyAction
          label="Copy link"
          className="copylink"
          text={() => window.location.href}
          title="Copy the shareable URL — filters, selection and shortlist"
        />
        <span className="count mono">
          {productCount} PRODUCTS / {categoryCount} CATEGORIES
        </span>
        <ThemeSwitcher theme={theme} onThemeChange={onThemeChange} />
      </div>
    </header>
  );
}
