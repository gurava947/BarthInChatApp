import { Avatar } from "./Avatar";
import { useFace } from "../../utils/faces";

type ProfileAvatarButtonProps = {
  userId: string;
  name: string;
  initials: string;
  online?: boolean;
  className?: string;
  avatarClassName?: string;
  imageUrl?: string;
  onOpenProfile: (userId: string) => void;
};

export function ProfileAvatarButton({ userId, name, initials, online, className = "", avatarClassName = "", imageUrl, onOpenProfile }: ProfileAvatarButtonProps) {
  const photo = useFace(userId);
  return <button
    type="button"
    className={`profile-avatar-link ${className}`.trim()}
    aria-label={`Open ${name}'s profile`}
    title={`Open ${name}'s profile`}
    onClick={() => onOpenProfile(userId)}
  >
    <Avatar id={userId} initials={initials} online={online} imageUrl={imageUrl || photo} className={avatarClassName} />
  </button>;
}
