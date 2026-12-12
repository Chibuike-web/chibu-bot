import { Thread } from "@/console/thread";

export default async function BotPage({ params }: { params: Promise<{ bot: string }> }) {
	const { bot } = await params;
	return <Thread name={decodeURIComponent(bot)} />;
}
