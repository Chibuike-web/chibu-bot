import { useSyncExternalStore } from "react";
import { getRoomSnapshot, subscribeRoom, type RoomStore } from "./room-store";

export function useRoom(store: RoomStore) {
	const snapshot = () => getRoomSnapshot(store);
	return useSyncExternalStore((listener) => subscribeRoom(store, listener), snapshot, snapshot);
}
