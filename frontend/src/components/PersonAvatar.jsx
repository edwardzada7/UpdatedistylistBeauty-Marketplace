import ProfileAvatar from "@/components/ProfileAvatar";
import VerifiedBadge from "@/components/VerifiedBadge";
import { usePerson } from "@/services/peopleApi";
import { avatarOf } from "@/utils/profile";
import PresenceDot, { SelfPresenceDot } from "@/components/PresenceDot";

/** Avatar that fills in the photo itself from the people directory when the record has none. */
export default function PersonAvatar({ id, authId, src, name, size = 40, className = "", presence = true, self = false }) {
  const person = usePerson(authId, id);
  const avatar = <ProfileAvatar src={src || person?.avatar || avatarOf(person)} name={name || person?.name} size={size} className={className} />;
  if (!presence) return avatar;
  // A non-numeric id is already an auth id
  const presenceId = authId || person?.auth_id || (id && !/^\d+$/.test(String(id)) ? String(id) : null);
  return (
    <span className="relative inline-block shrink-0 leading-none">
      {avatar}
      {self ? <SelfPresenceDot size={Math.max(14, Math.round(size / 4))} /> : <PresenceDot authId={presenceId} size={Math.max(12, Math.round(size / 4))} />}
    </span>
  );
}

/** Verified tick that looks the person up when the record doesn't already say. */
export function PersonVerified({ id, authId, verified, size = 16 }) {
  const person = usePerson(authId, id);
  return <VerifiedBadge verified={verified || person?.verified} size={size} />;
}
