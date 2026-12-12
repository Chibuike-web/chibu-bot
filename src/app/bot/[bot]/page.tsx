import { Thread } from "@/console/thread";

export default async function BotPage({ params }: PageProps<"/bot/[bot]">) {
	const { bot } = await params;
	return <Thread name={decodeURIComponent(bot)} />;
}
