import { Avatar } from "./Avatar";
import { useFace } from "../../utils/faces";

type ProfileAvatarButtonProps = {
  userId: string;
  name: string;
  initials: string;
  bg: string;
  fg: string;
  online?: boolean;
  className?: string;
  avatarClassName?: string;
  imageUrl?: string;
  onOpenProfile: (userId: string) => void;
};

export function ProfileAvatarButton({ userId, name, initials, bg, fg, online, className = "", avatarClassName = "", imageUrl, onOpenProfile }: ProfileAvatarButtonProps) {
  const photo = useFace(userId);
  return <button
    type="button"
    className={`profile-avatar-link ${className}`.trim()}
    aria-label={`Open ${name}'s profile`}
    title={`Open ${name}'s profile`}
    onClick={() => onOpenProfile(userId)}
  >
    <Avatar initials={initials} bg={bg} fg={fg} online={online} imageUrl={imageUrl || photo} className={avatarClassName} />
  </button>;
}
