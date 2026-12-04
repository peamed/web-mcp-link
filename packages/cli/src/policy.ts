import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR, HOME_DIR, IS_DEFAULT_PROFILE } from "./profile.ts";

/**
 * 命令安全策略。
 *
 * web-mcp-link 让网页版 AI 在用户电脑上运行任意 shell 命令，默认没有任何限制。
 * 这里提供一个内置的策略层，在 Pi 扩展钩子之前拦截 run 调用。
 *
 * 配置文件：~/.web-mcp-link/policy.json（不存在时使用默认策略：只拦截常见破坏性命令）
 */

export interface CommandPolicy {
	/** 命令执行总开关。false 时所有 run 调用都被拒绝。 */
	enabled: boolean;
	/**
	 * 白名单模式：为 true 时，命令必须匹配 allow 中的至少一条正则才允许执行。
	 * 白名单优先级高于黑名单。留空数组 + 白名单模式 = 拒绝所有命令。
	 */
	allowlistMode: boolean;
	/** 允许的命令正则（字符串形式）。 */
	allow: string[];
	/** 拒绝的命令正则（字符串形式），命中即拦截。 */
	deny: string[];
}

/** 默认策略：允许所有命令，但拦截最常见的破坏性操作。 */
const DEFAULT_POLICY: CommandPolicy = {
	enabled: true,
	allowlistMode: false,
	allow: [],
	deny: [
		String.raw`rm\s+-rf?\s+/(?:\s|$)`,
		String.raw`:\(\)\s*\{\s*:\|\s*:\s*&\s*\};?:`, // fork bomb
		String.raw`mkfs\.`,
		String.raw`dd\s+if=.*of=/dev/`,
	],
};

const POLICY_PATH = join(DATA_DIR, "policy.json");
/** 具名 profile 没有自己的策略时，沿用默认 profile 的配置。 */
const FALLBACK_PATH = join(HOME_DIR, "policy.json");

function readPath(): string | undefined {
	if (existsSync(POLICY_PATH)) return POLICY_PATH;
	if (!IS_DEFAULT_PROFILE && existsSync(FALLBACK_PATH)) return FALLBACK_PATH;
	return undefined;
}

/** 加载策略配置。文件不存在时返回默认策略；格式错误时抛出可读错误。 */
export function loadPolicy(): CommandPolicy {
	const path = readPath();
	if (!path) {
		return structuredClone(DEFAULT_POLICY);
	}
	try {
		const raw = JSON.parse(
			readFileSync(path, "utf8"),
		) as Partial<CommandPolicy>;
		return {
			enabled: raw.enabled ?? DEFAULT_POLICY.enabled,
			allowlistMode: raw.allowlistMode ?? DEFAULT_POLICY.allowlistMode,
			allow: Array.isArray(raw.allow) ? raw.allow : DEFAULT_POLICY.allow,
			deny: Array.isArray(raw.deny) ? raw.deny : DEFAULT_POLICY.deny,
		};
	} catch (error) {
		throw new Error(
			`命令策略配置无效（${path}）：${error instanceof Error ? error.message : error}`,
		);
	}
}

export interface PolicyDecision {
	action: "allow" | "deny";
	reason?: string;
}

function compile(patterns: string[]): RegExp[] {
	return patterns.map((p) => new RegExp(p, "i"));
}

/** 检查命令是否被策略允许。 */
export function checkCommand(
	policy: CommandPolicy,
	command: string,
): PolicyDecision {
	if (!policy.enabled) {
		return {
			action: "deny",
			reason: "命令执行已在策略中禁用（enabled=false）",
		};
	}

	if (policy.allowlistMode) {
		const allow = compile(policy.allow);
		if (!allow.some((re) => re.test(command))) {
			return {
				action: "deny",
				reason:
					"白名单模式：命令不匹配任何 allow 规则。请检查 ~/.web-mcp-link/policy.json",
			};
		}
	}

	const deny = compile(policy.deny);
	for (const re of deny) {
		if (re.test(command)) {
			return { action: "deny", reason: `命令命中黑名单规则：${re.source}` };
		}
	}

	return { action: "allow" };
}

/** 返回实际生效的策略文件路径（具名 profile 可能沿用默认 profile 的）。 */
export function policyPath(): string {
	return readPath() ?? POLICY_PATH;
}

/** 把默认策略写入配置文件；已存在时返回 false。 */
export function initPolicy(): boolean {
	if (existsSync(POLICY_PATH)) return false;
	mkdirSync(DATA_DIR, { recursive: true });
	writeFileSync(
		POLICY_PATH,
		`${JSON.stringify(DEFAULT_POLICY, null, "\t")}\n`,
		{ mode: 0o600 },
	);
	return true;
}
