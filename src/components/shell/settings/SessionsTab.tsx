import { useMemo } from 'react';
import { LayoutGrid, MessagesSquare, Users } from '../../ui/icons';
import { DEFAULT_PROFILE_ID, listChatProfiles } from '../../../store/chatProfiles';
import { setSettings, useStore } from '../../../store/store';
import type { SessionSpaceId } from '../SpaceTabsButton';
import { Segmented } from '../../ui/primitives';
import { SelectMenu } from '../../ui/SelectMenu';
import { SetGroup, SetRow } from './SettingsRows';

const SPACE_OPTIONS: Array<{ value: SessionSpaceId; label: string }> = [
  { value: 'chat', label: 'Chat' },
  { value: 'node', label: 'Nodes' },
  { value: 'designer', label: 'Designer' },
  { value: 'omni', label: 'Omni' },
];

/** Settings → Sessions: global defaults for new sessions (starting space and chat profile). */
export function SessionsTab() {
  const defaultSpace = useStore((s) => s.settings.defaultSpace ?? 'chat');
  const defaultProfileId = useStore((s) => s.settings.defaultProfileId ?? DEFAULT_PROFILE_ID);
  const chatProfiles = useStore((s) => s.chatProfiles);
  const profiles = useMemo(() => listChatProfiles(chatProfiles), [chatProfiles]);
  const selectedProfile = profiles.some((p) => p.id === defaultProfileId) ? defaultProfileId : DEFAULT_PROFILE_ID;

  return (
    <SetGroup icon={MessagesSquare} title="New session">
      <SetRow
        col
        icon={LayoutGrid}
        label="Default space"
        tip="Space opened when you click New session (Chat by default). You can still add or switch spaces inside any session."
      >
        <Segmented
          value={defaultSpace}
          options={SPACE_OPTIONS}
          onChange={(v) => setSettings({ defaultSpace: v })}
          size="sm"
        />
      </SetRow>
      <SetRow
        icon={Users}
        label="Default chat profile"
        tip="Global profile assigned to new sessions when not created inside a project with its own default."
      >
        <SelectMenu
          variant="chip"
          align="end"
          width={260}
          ariaLabel="Default chat profile"
          value={selectedProfile}
          options={profiles.map((p) => ({ value: p.id, label: p.name, detail: p.description }))}
          onChange={(v) => setSettings({ defaultProfileId: v === DEFAULT_PROFILE_ID ? undefined : v })}
        />
      </SetRow>
    </SetGroup>
  );
}
