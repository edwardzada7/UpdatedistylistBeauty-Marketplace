import ProfileAvatar from "@/components/ProfileAvatar";
import VerifiedBadge from "@/components/VerifiedBadge";
import { usePerson } from "@/services/peopleApi";
import { avatarOf } from "@/utils/profile";
import PresenceDot from "@/components/PresenceDot";

/** Avatar that fills in the photo itself from the people directory when the record has none. */
export default function PersonAvatar({ id, authId, src, name, size = 40, className = "", presence = false }) {
  const person = usePerson(authId, id);
  const avatar = <ProfileAvatar src={src || person?.avatar || avatarOf(person)} name={name || person?.name} size={size} className={className} />;
  if (!presence) return avatar;
  return <span className="relative inline-block shrink-0">{avatar}<PresenceDot authId={authId || person?.auth_id} size={Math.max(10, Math.round(size / 5))} /></span>;
}

/** Verified tick that looks the person up when the record doesn't already say. */
export function PersonVerified({ id, authId, verified, size = 16 }) {
  const person = usePerson(authId, id);
  return <VerifiedBadge verified={verified || person?.verified} size={size} />;
}
