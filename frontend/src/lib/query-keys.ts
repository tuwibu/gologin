// Central TanStack Query keys. Phases 8/9 add their own entries here (profiles, proxies, ...).
export const queryKeys = {
  settings: ['settings'] as const,
  appVersion: ['app-version'] as const,
  runningProfiles: ['profiles', 'running'] as const,
  // Prefix of every profile-related query — invalidated on each profile:status event.
  profilesAll: ['profiles'] as const,
  // Paged table queries (ListProfiles); both live under ['profiles'] so status events refresh them.
  profilesTableActive: ['profiles', 'table', 'active'] as const,
  profilesTableTrash: ['profiles', 'table', 'trash'] as const,
  profileTags: ['profiles', 'tags'] as const,
  groups: ['groups'] as const,
  proxies: ['proxies'] as const,
  browserVersions: ['browser-versions'] as const,
};
