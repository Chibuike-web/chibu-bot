import { readDoc } from "./store";
import type { Job } from "./types";

export const jobRecordKey = (workspaceId: string, jobId: string) =>
	`jobs/${workspaceId}/${jobId}.json`;

export async function getJob(workspaceId: string, jobId: string): Promise<Job | null> {
	return (await readDoc<Job>(jobRecordKey(workspaceId, jobId)))?.value ?? null;
}
