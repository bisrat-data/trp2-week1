// Reads features from the conversation. No LLM is used here.
import type { Features } from "./types.ts";

type AnyMsg = { role: string; [k: string]: any };

const HARD_WORDS = ["race condition", "concurren", "deadlock", "refactor", "segfault", "memory leak", "regression", "flaky", "thread", "async", "migration", "performance"];
const EASY_WORDS = ["typo", "rename", "docstring", "readme", "comment", "spelling", "trivial", "simple"];
const TEST_CMD = /\b(pytest|tox|nose|unittest|npm test|yarn test|go test|cargo test|mvn test|gradle test|jest|mocha)\b/;
const FAIL_TEXT = /\b(FAILED|failed|Error|Traceback|error:|exit code [1-9]|AssertionError)\b/;

function textOf(content: any): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content.map((b: any) => (b?.type === "text" ? b.text : "")).join("\n");
}

export function firstUserText(messages: readonly AnyMsg[]): string {
	const m = messages.find((x) => x.role === "user");
	return m ? textOf(m.content) : "";
}

/** Paths the agent touched with tools (read, edit, write, bash). Task text is NOT used for floors. */
function touchedPaths(messages: readonly AnyMsg[]): string[] {
	const out: string[] = [];
	for (const m of messages) {
		if (m.role !== "assistant" || !Array.isArray(m.content)) continue;
		for (const b of m.content) {
			if (b?.type !== "toolCall") continue;
			const a = b.arguments ?? {};
			for (const key of ["path", "file_path", "filePath", "command"]) {
				if (typeof a[key] === "string") out.push(a[key]);
			}
		}
	}
	return out;
}

export function sensitiveHits(paths: string[], patterns: string[]): string[] {
	const hits = new Set<string>();
	for (const p of paths) {
		const low = p.toLowerCase();
		for (const pat of patterns) if (low.includes(pat.toLowerCase())) hits.add(pat);
	}
	return [...hits];
}

export function computeFeatures(
	messages: readonly AnyMsg[],
	opts: { reason: string; callIndex: number; patterns: string[]; costSoFar: number; prefixTokens: number },
): Features {
	const task = firstUserText(messages);
	const low = task.toLowerCase();
	const hard = HARD_WORDS.filter((w) => low.includes(w)).length;
	const easy = EASY_WORDS.filter((w) => low.includes(w)).length;

	// Walk assistant tool calls paired with their results.
	const calls: { name: string; args: any; isError: boolean; text: string }[] = [];
	const byId = new Map<string, { name: string; args: any }>();
	for (const m of messages) {
		if (m.role === "assistant" && Array.isArray(m.content)) {
			for (const b of m.content) if (b?.type === "toolCall") byId.set(b.id, { name: b.name, args: b.arguments ?? {} });
		} else if (m.role === "toolResult") {
			const c = byId.get(m.toolCallId) ?? { name: m.toolName, args: {} };
			calls.push({ name: c.name, args: c.args, isError: !!m.isError, text: textOf(m.content).slice(-4000) });
		}
	}
	const recent = calls.slice(-6);
	const failedCommands = recent.filter((c) => c.name === "bash" && (c.isError || /exit code [1-9]|command not found/.test(c.text))).length;
	const failingTests = recent.filter((c) => c.name === "bash" && TEST_CMD.test(String(c.args.command ?? "")) && FAIL_TEXT.test(c.text)).length;

	const editsPerFile = new Map<string, number>();
	for (const c of calls) {
		if (c.name === "edit" || c.name === "write") {
			const p = String(c.args.path ?? c.args.file_path ?? "?");
			editsPerFile.set(p, (editsPerFile.get(p) ?? 0) + 1);
		}
	}
	const maxEdits = Math.max(0, ...editsPerFile.values());

	// Progress = a successful edit/write or a passing test run. Count calls since the last one.
	let sinceProgress = 0;
	for (let i = calls.length - 1; i >= 0; i--) {
		const c = calls[i];
		const progress = (!c.isError && (c.name === "edit" || c.name === "write")) || (c.name === "bash" && TEST_CMD.test(String(c.args.command ?? "")) && !FAIL_TEXT.test(c.text));
		if (progress) break;
		sinceProgress++;
	}
	let clean = 0;
	for (let i = calls.length - 1; i >= 0 && !calls[i].isError; i--) clean++;

	return {
		call_index: opts.callIndex,
		reason: opts.reason,
		prefix_tokens: opts.prefixTokens,
		task_text_chars: task.length,
		hard_words: hard,
		easy_words: easy,
		failed_commands_recent: failedCommands,
		failing_tests_recent: failingTests,
		max_edits_same_file: maxEdits,
		calls_without_progress: sinceProgress,
		clean_calls_streak: clean,
		sensitive_paths: sensitiveHits(touchedPaths(messages), opts.patterns),
		task_cost_so_far_usd: opts.costSoFar,
	};
}
