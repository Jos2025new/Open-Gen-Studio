import { profileInitials, type AvatarRingStyle, type ChatProfile } from '../../store/chatProfiles';
import { AssetMedia } from '../ui/AssetMedia';
import { ModelBrandIcon } from '../ui/ModelBrandIcon';
import { hasLlmAccess } from '../../engine/accessTypes';
import { useStore } from '../../store/store';

export function ChatAvatar({
  profile,
  size = 'md',
  ring = true,
}: {
  profile: Pick<ChatProfile, 'name' | 'color' | 'avatar' | 'ringStyle'> & Partial<Pick<ChatProfile, 'modelMode' | 'model'>>;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  ring?: boolean;
}) {
  const hasAsset = useStore((s) => profile.avatar?.kind === 'asset' && Boolean(s.assets[profile.avatar.value]));
  const settings = useStore((s) => s.settings);
  const color = profile.color || '#10b981';
  const ringStyle: AvatarRingStyle = !ring ? 'none' : (profile.ringStyle ?? 'solid');

  // Resolve the active model for `kind === 'model'` so Default (and any model-icon profile) shows the real brand icon.
  let modelId = '';
  let modelName = 'Local planner';
  let isLocal = true;
  if (profile.modelMode === 'offline') {
    isLocal = true;
  } else if (profile.modelMode === 'custom' && profile.model && profile.model.provider !== 'offline' && profile.model.model) {
    modelId = profile.model.model;
    modelName = profile.model.model;
    isLocal = false;
  } else if (settings.agent.provider !== 'offline' && settings.agent.model && hasLlmAccess(settings, settings.agent.provider)) {
    modelId = settings.agent.model;
    modelName = settings.agent.model;
    isLocal = false;
  }

  return (
    <span
      className={`cp-avatar is-${size} is-ring-${ringStyle}`}
      style={{ ['--cp-color' as string]: color }}
      aria-hidden="true"
    >
      <span className="cp-avatar-inner">
        {profile.avatar?.kind === 'asset' && hasAsset ? (
          <AssetMedia assetId={profile.avatar.value} hoverPlay={false} draggable={false} />
        ) : profile.avatar?.kind === 'model' ? (
          <ModelBrandIcon id={modelId} name={modelName} local={isLocal} className="cp-avatar-model-icon" />
        ) : profile.avatar?.kind === 'emoji' && profile.avatar.value ? (
          <span className="cp-avatar-emoji">{profile.avatar.value}</span>
        ) : (
          <span className="cp-avatar-initials">{profileInitials(profile.name)}</span>
        )}
      </span>
    </span>
  );
}
