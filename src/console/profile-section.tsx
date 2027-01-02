"use client";

import { Trash2Icon, UploadIcon } from "lucide-react";
import { type ChangeEvent, type FormEvent, useRef, useState } from "react";

import { AnimatedCollapse } from "@/components/ui/animated-collapse";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useMediaQuery } from "@/hooks/use-media-query";

import { avatars } from "../../agent/lib/avatars";
import { api, errorMessage, SignedOutError } from "./api";
import { PhoneDrawer } from "./phone-drawer";
import { ProfileAvatar } from "./profile-avatar";
import type { Profile } from "./types";
import { PageBody, PageHeading } from "./usage-page";

async function shrinkPhoto(file: File): Promise<string> {
	const image = await createImageBitmap(file);
	const side = Math.min(image.width, image.height);
	const canvas = document.createElement("canvas");
	canvas.width = 256;
	canvas.height = 256;
	const context = canvas.getContext("2d");
	if (context === null) throw new Error("No canvas.");

	const left = (image.width - side) / 2;
	const top = (image.height - side) / 2;
	context.drawImage(image, left, top, side, side, 0, 0, 256, 256);
	return canvas.toDataURL("image/webp", 0.85);
}

export function ProfileSection({
	profile,
	onChanged,
}: {
	profile: Profile | null;
	onChanged: () => Promise<void>;
}) {
	const isMobile = useMediaQuery("(width < 40rem)");
	const [open, setOpen] = useState(false);
	const [nameError, setNameError] = useState("");
	const [photoError, setPhotoError] = useState("");
	const fileInput = useRef<HTMLInputElement>(null);

	const fromSignIn = profile?.source === "vercel" || profile?.source === "header";
	const unnamed = profile?.source === "none" || profile?.name === profile?.email;
	const savedName = profile === null || unnamed ? "" : profile.name;

	async function save(changes: { name?: string; photo?: string | null }): Promise<string> {
		try {
			const response = await api("/bot/v1/profile", {
				method: "PATCH",
				body: JSON.stringify(changes),
			});
			if (!response.ok) return await errorMessage(response, "Could not save. Try again.");

			await onChanged();
			return "";
		} catch (caught) {
			return caught instanceof SignedOutError ? "" : "Could not save. Try again.";
		}
	}

	async function saveName(input: HTMLInputElement) {
		if (input.value.trim() === savedName) return;
		setNameError(await save({ name: input.value }));
	}

	function submitName(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const input = event.currentTarget.elements.namedItem("name");
		if (input instanceof HTMLInputElement) input.blur();
	}

	async function choosePhoto(photo: string | null) {
		setOpen(false);
		setPhotoError(await save({ photo }));
	}

	function pickFile() {
		setOpen(false);
		fileInput.current?.click();
	}

	async function uploadPhoto(event: ChangeEvent<HTMLInputElement>) {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;

		try {
			const photo = await shrinkPhoto(file);
			await choosePhoto(photo);
		} catch {
			setPhotoError("That photo couldn't be read. Try another one.");
		}
	}

	const initialsProfile: Profile = {
		name: savedName || "You",
		avatarUrl: null,
		source: "workspace",
	};

	const choices = (
		<div className="flex flex-col gap-1">
			<div className="grid grid-cols-4 gap-3 p-2">
				{avatars.map((avatar) => (
					<button
						key={avatar.label}
						type="button"
						aria-label={avatar.label}
						aria-pressed={profile?.photo === avatar.label}
						className="aspect-square overflow-hidden rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-brand"
						onClick={() => choosePhoto(avatar.label)}
					>
						<img src={avatar.photo} alt="" className="size-full" />
					</button>
				))}
				<button
					type="button"
					aria-label="Initials"
					aria-pressed={profile?.photo === "initials"}
					disabled={savedName === ""}
					className="aspect-square overflow-hidden rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 aria-pressed:ring-2 aria-pressed:ring-brand"
					onClick={() => choosePhoto("initials")}
				>
					<ProfileAvatar profile={initialsProfile} className="size-full" />
				</button>
			</div>
			<div className="flex gap-1 border-t border-border pt-1">
				<Button className="flex-1" onClick={pickFile}>
					<UploadIcon /> Upload
				</Button>
				{profile?.photo === "upload" ? (
					<Button variant="destructive" className="flex-1" onClick={() => choosePhoto(null)}>
						<Trash2Icon /> Remove
					</Button>
				) : null}
			</div>
		</div>
	);

	const trigger = (
		<button
			type="button"
			aria-label="Change profile photo"
			disabled={fromSignIn}
			className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
		/>
	);

	return (
		<PageBody className="max-w-[760px] gap-4">
			<PageHeading title="Profile" />
			<ul className="m-0 list-none p-0">
				<li className="border-b border-border px-1.5 py-4 text-sm">
					<div className="flex items-center justify-between gap-4">
						<span>Profile photo</span>
						{isMobile ? (
							<button
								type="button"
								aria-label="Change profile photo"
								aria-haspopup="dialog"
								disabled={fromSignIn}
								className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
								onClick={() => setOpen(true)}
							>
								<ProfileAvatar profile={profile} className="size-10" />
							</button>
						) : (
							<Popover open={open} onOpenChange={setOpen}>
								<PopoverTrigger render={trigger}>
									<ProfileAvatar profile={profile} className="size-10" />
								</PopoverTrigger>
								<PopoverContent align="end" className="w-64">
									{choices}
								</PopoverContent>
							</Popover>
						)}
					</div>
					<AnimatedCollapse gap={0.5}>
						{photoError ? (
							<p role="alert" className="m-0 text-right text-destructive">
								{photoError}
							</p>
						) : null}
					</AnimatedCollapse>
				</li>
				<li className="border-b border-border px-1.5 py-4 text-sm">
					<form className="flex items-center justify-between gap-4" onSubmit={submitName}>
						<label htmlFor="profile-name" className="flex-none">
							Full name
						</label>
						<Input
							key={savedName}
							id="profile-name"
							name="name"
							autoComplete="name"
							maxLength={80}
							disabled={fromSignIn}
							defaultValue={savedName}
							className="max-w-64 text-base sm:text-sm"
							onBlur={(event) => saveName(event.currentTarget)}
						/>
					</form>
					<AnimatedCollapse gap={0.5}>
						{nameError ? (
							<p role="alert" className="m-0 text-right text-destructive">
								{nameError}
							</p>
						) : null}
					</AnimatedCollapse>
				</li>
				{profile?.email ? (
					<li className="flex items-center justify-between gap-4 border-b border-border px-1.5 py-4 text-sm">
						<span className="flex-none">Email</span>
						<span className="truncate">{profile.email}</span>
					</li>
				) : null}
			</ul>
			<input
				ref={fileInput}
				type="file"
				accept="image/png,image/jpeg,image/webp"
				hidden
				onChange={uploadPhoto}
			/>
			{isMobile ? (
				<PhoneDrawer label="Profile photo" open={open} onClose={() => setOpen(false)}>
					<div className="touch-auto overflow-y-auto px-3 pt-2 pb-4">{choices}</div>
				</PhoneDrawer>
			) : null}
		</PageBody>
	);
}
