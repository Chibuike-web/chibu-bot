"use client";

import { XIcon } from "lucide-react";
import { useState } from "react";

import { listed } from "../../agent/lib/offer";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

import type { InputRequest } from "./asks";
import { BotRow, BusyLabel, CARD, HireMark } from "./hire-dialog";
import { useTeam } from "./mentions";
import type { OfferCard as Offer } from "./room-store";

const OFFER = cn(CARD, "my-2 w-full max-w-[480px] self-start py-2 text-sm");
const FOOT = "flex flex-wrap justify-end gap-2 pt-2";

export function OfferCard({
	offer,
	request,
	answering,
	onAnswer,
}: {
	offer: Offer;
	request: InputRequest | undefined;
	answering: boolean;
	onAnswer: (optionId: string, botIds: readonly string[]) => void;
}) {
	const [unticked, setUnticked] = useState<ReadonlySet<string>>(() => new Set());
	const [pressed, setPressed] = useState<string | null>(null);

	const hiring =
		offer.bots.some((bot) => bot.hire.state === "busy") || (answering && pressed === "hire");
	const retrying = offer.bots.some((bot) => bot.hire.state === "failed");
	const choosing = offer.bots.length > 1 && !hiring && !retrying;
	const ticked = offer.bots.filter((bot) => bot.hire.state !== "done" && !unticked.has(bot.id));
	const only = offer.bots.length === 1 ? offer.bots[0] : undefined;
	const disabled = answering || hiring || request === undefined;

	const labelOf = (id: string) => request?.options?.find((option) => option.id === id)?.label ?? "";
	const hireLabel =
		retrying || unticked.size === 0
			? labelOf("hire")
			: `Hire ${ticked.length} ${ticked.length === 1 ? "Bot" : "Bots"}`;

	const tick = (id: string, checked: boolean) =>
		setUnticked((current) => {
			const next = new Set(current);
			if (checked) next.delete(id);
			else next.add(id);
			return next;
		});
	const press = (optionId: string, botIds: readonly string[]) => {
		setPressed(optionId);
		onAnswer(optionId, botIds);
	};
	const hire = () => {
		if (disabled) return;
		press(
			"hire",
			ticked.map((bot) => bot.id),
		);
	};
	const skip = () => press("skip", []);

	return (
		<div className={OFFER}>
			{offer.bots.map((bot) => (
				<label key={bot.id} className="block">
					<BotRow bot={bot} hire={unticked.has(bot.id) ? { state: "off" } : bot.hire}>
						{only !== undefined && bot.hire.state !== "failed" ? null : (
							<HireMark hire={bot.hire}>
								{choosing ? (
									<Checkbox
										checked={!unticked.has(bot.id)}
										onCheckedChange={(checked) => tick(bot.id, checked)}
									/>
								) : null}
							</HireMark>
						)}
					</BotRow>
				</label>
			))}
			{only === undefined || retrying || only.details.length === 0 ? null : (
				<dl className="m-0 flex flex-col gap-2 pt-1 pr-2 pb-1 pl-14">
					{only.details.map((detail) => (
						<div key={detail.label} className="flex gap-2">
							<dt className="w-15 flex-none text-faint">{detail.label}</dt>
							<dd className="m-0 min-w-0 wrap-anywhere">{detail.value}</dd>
						</div>
					))}
				</dl>
			)}
			<div className={FOOT}>
				<Button variant="secondary" disabled={disabled} onClick={skip}>
					{labelOf("skip")}
				</Button>
				<Button
					disabled={!hiring && (disabled || ticked.length === 0)}
					aria-busy={hiring}
					onClick={hire}
				>
					<BusyLabel busy={hiring}>{hireLabel}</BusyLabel>
				</Button>
			</div>
		</div>
	);
}

export function DeclinedOffer({ offer }: { offer: Offer }) {
	const only = offer.bots.length === 1 ? offer.bots[0] : undefined;
	return (
		<Card className="my-2 w-full max-w-[440px] flex-row items-start gap-3 self-start rounded-[20px] px-4 py-2.5 text-sm">
			<span className="min-w-0 flex-1 wrap-anywhere">
				{only === undefined
					? `Hire ${listed(offer.bots.map((bot) => bot.name))}`
					: `Hire ${only.name} for ${only.title.toLowerCase()}`}
			</span>
			<span className="flex flex-none items-center gap-1.5 text-muted-foreground">
				<XIcon className="size-4 flex-none text-destructive" />
				Not now
			</span>
		</Card>
	);
}

export function JoinedCard({ offer, onSelect }: { offer: Offer; onSelect: (id: string) => void }) {
	const team = useTeam();
	const joined = offer.bots.filter((bot) => bot.hire.state === "done");
	const connect = joined.find((bot) => bot.connect !== undefined)?.connect;
	const first = joined.find((bot) => team.some((member) => member.id === bot.id));

	return (
		<div className={OFFER}>
			{joined.map((bot) => (
				<BotRow key={bot.id} bot={bot} hire={bot.hire}>
					<HireMark hire={bot.hire} />
				</BotRow>
			))}
			<div className={FOOT}>
				{first === undefined ? null : (
					<Button
						variant={connect === undefined ? "default" : "secondary"}
						onClick={() => onSelect(first.id)}
					>
						Say hi to {first.name}
					</Button>
				)}
				{connect === undefined ? null : (
					<Button onClick={() => window.location.assign("/bot#connectors")}>
						Connect {connect}
					</Button>
				)}
			</div>
		</div>
	);
}
