import { useSyncExternalStore } from "react";
import { getRoomState, subscribeRoom, type RoomStore } from "./room-store";

export function useRoom(store: RoomStore) {
	const getState = () => getRoomState(store);
	return useSyncExternalStore((listener) => subscribeRoom(store, listener), getState, getState);
}
