import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

import type { Profile } from "./types";

export function ProfileAvatar({
	profile,
	user,
	className,
}: {
	profile: Profile | null | undefined;
	user?: string;
	className?: string;
}) {
	const initials = (profile?.name ?? user ?? "You")
		.split(/\s+/)
		.slice(0, 2)
		.map((word) => word.charAt(0).toUpperCase())
		.join("");

	return (
		<Avatar className={className}>
			{profile?.avatarUrl ? <AvatarImage src={profile.avatarUrl} alt="" /> : null}
			<AvatarFallback className="bg-linear-135 from-(--account-avatar-from) to-(--account-avatar-to) text-xs font-medium text-white">
				{initials}
			</AvatarFallback>
		</Avatar>
	);
}
