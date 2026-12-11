// One JSONL line per record. Decision records carry engine inputs/output, rule, estimates;
// usage records carry what the provider reported for that decision's call.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export class TraceWriter {
	readonly file: string;
	constructor(dir: string, sessionId: string) {
		mkdirSync(dir, { recursive: true });
		this.file = join(dir, `decisions-${sessionId}.jsonl`);
	}
	write(record: Record<string, unknown>): void {
		try {
			appendFileSync(this.file, `${JSON.stringify({ ts: new Date().toISOString(), ...record })}\n`, "utf8");
		} catch {
			// Tracing must never break the agent.
		}
	}
}
