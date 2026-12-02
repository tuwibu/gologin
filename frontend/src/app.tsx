import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from '@tuwibu/fluentkit-react';
import { ThemeProvider, ThemeSync } from '@/providers/theme';
import { QueryProvider } from '@/providers/query';
import { I18nProvider } from '@/providers/i18n';
import { AppShell } from '@/components/layouts/app-shell';
import { useRunningProfilesSync } from '@/hooks/use-running-profiles';
import { ProfilesPage } from '@/pages/profiles-page';
import { ProfilesTrashPage } from '@/pages/profiles-trash-page';
import { ProxiesPage } from '@/pages/proxies-page';
import { GroupsPage } from '@/pages/groups-page';
import { BrowsersPage } from '@/pages/browsers-page';
import { SettingsPage } from '@/pages/settings-page';

function AppInner() {
  useRunningProfilesSync();

  // HashRouter: Wails serves embedded assets, so deep paths would not resolve on reload.
  return (
    <HashRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/profiles" replace />} />
          <Route path="/profiles" element={<ProfilesPage />} />
          <Route path="/profiles/trash" element={<ProfilesTrashPage />} />
          <Route path="/proxies" element={<ProxiesPage />} />
          <Route path="/groups" element={<GroupsPage />} />
          <Route path="/browsers" element={<BrowsersPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/profiles" replace />} />
        </Route>
      </Routes>
      <Toaster />
    </HashRouter>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <QueryProvider>
        <ThemeSync />
        <I18nProvider>
          <AppInner />
        </I18nProvider>
      </QueryProvider>
    </ThemeProvider>
  );
}
