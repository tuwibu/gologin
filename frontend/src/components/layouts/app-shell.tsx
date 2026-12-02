import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Layout, Aside, ViewTransition, useIsMobile } from '@tuwibu/fluentkit-react';
import { useNavDirection } from '@/lib/use-nav-direction';
import { useAppVersion } from '@/hooks/use-app-version';
import { useAsideItems, activeKeyForPath, navSectionKeyForPath, navTitleKeyForPath } from './app-shell-nav';
import { AppShellTitleBar } from './app-shell-title-bar';
import { AppStatusBar } from './app-shell-status-bar';
import { RailUserFoot } from './app-shell-user-menu';

// App shell: fk Layout with TitleBar + StatusBar chrome and an Aside nav wrapping the routed
// <Outlet/>. Routes live in app.tsx; this component is only the visual frame.

export function AppShell() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const navDirection = useNavDirection();
  const navType = useNavigationType();
  const [navOpen, setNavOpen] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const version = useAppVersion();
  // Below 768px the rail would eat more than half the viewport — swap it for an off-canvas drawer.
  const isMobile = useIsMobile();

  const titleKey = navTitleKeyForPath(pathname);
  const sectionKey = navSectionKeyForPath(pathname);

  /* Depth of in-app history: `window.history.length` counts entries from before the app booted,
   * so track the pushes and pops this session instead. */
  const [historyDepth, setHistoryDepth] = useState(0);
  useEffect(() => {
    setHistoryDepth((d) => (navType === 'PUSH' ? d + 1 : navType === 'POP' ? Math.max(0, d - 1) : d));
  }, [navType, pathname, search]);

  const items = useAsideItems();

  return (
    <Layout
      titleBar={
        <AppShellTitleBar
          title={titleKey ? t(titleKey) : ''}
          section={sectionKey ? t(sectionKey) : ''}
          showNavButton={isMobile}
          onOpenNav={() => setNavOpen((o) => !o)}
          onBack={() => navigate(-1)}
          canGoBack={historyDepth > 0}
          onToggleRail={isMobile ? undefined : () => setRailCollapsed((c) => !c)}
          railCollapsed={railCollapsed}
        />
      }
      statusBar={<AppStatusBar version={version} />}
    >
      <Aside
        items={items}
        activeKey={activeKeyForPath(pathname)}
        onSelect={(key) => navigate(key)}
        overlay={isMobile}
        open={navOpen}
        onOpenChange={setNavOpen}
        collapsed={railCollapsed}
        onCollapsedChange={setRailCollapsed}
        footer={<RailUserFoot collapsed={railCollapsed && !isMobile} />}
      />
      <main className="fk-main" style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'auto' }}>
        <ViewTransition
          viewKey={pathname + search}
          direction={navDirection}
          /* `.fk-view-transition` is a plain block, so a page root's `flex-1 min-h-0 overflow-y-auto`
             is not a flex item there. Making this a column flex container pins the scroller to the
             viewport instead of its own content. */
          style={{
            padding: '8px 16px 16px',
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
          }}
        >
          <Outlet />
        </ViewTransition>
      </main>
    </Layout>
  );
}
