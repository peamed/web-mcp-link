import { homedir } from "node:os";
import { join } from "node:path";

/**
 * 多 profile：同一台机器可以同时属于多个账号。
 *
 * - 默认 profile（不指定）：沿用原来的路径，向后兼容
 * - 具名 profile：配置、日志、pid、后台服务都独立，可并存运行
 *
 * 来源：`--profile <名称>` / `--profile=<名称>` 或环境变量 WEB_MCP_LINK_PROFILE。
 * 这里直接扫描 argv，避免依赖命令行解析后的时序（模块加载时就要确定目录）。
 */

const NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/;

function fromArgv(): string | undefined {
	const argv = process.argv.slice(2);
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i] ?? "";
		if (arg === "--profile") {
			return argv[i + 1];
		}
		if (arg.startsWith("--profile=")) {
			return arg.slice("--profile=".length);
		}
	}
	return undefined;
}

function resolveProfileName(): string {
	const raw = (fromArgv() ?? process.env.WEB_MCP_LINK_PROFILE ?? "").trim();
	if (!raw || raw === "default") {
		return "default";
	}
	if (!NAME_PATTERN.test(raw)) {
		throw new Error(
			`profile 名称无效：${raw}。只能是小写字母、数字、- 和 _，最长 32 位`,
		);
	}
	return raw;
}

/** 当前 profile；默认为 "default"。 */
export const PROFILE = resolveProfileName();

export const IS_DEFAULT_PROFILE = PROFILE === "default";

/** 用户配置根目录（所有 profile 共享）。 */
export const HOME_DIR = join(homedir(), ".web-mcp-link");

/** 当前 profile 的配置目录。默认 profile 与升级前一致。 */
export const DATA_DIR = IS_DEFAULT_PROFILE
	? HOME_DIR
	: join(HOME_DIR, "profiles", PROFILE);

/** 服务名：默认 web-mcp-link，具名 profile 加后缀。 */
export const SERVICE_NAME = IS_DEFAULT_PROFILE
	? "web-mcp-link"
	: `web-mcp-link-${PROFILE}`;

/** launchd 的 label 需要反向域名形式。 */
export const SERVICE_LABEL = IS_DEFAULT_PROFILE
	? "dev.web-mcp-link"
	: `dev.web-mcp-link.${PROFILE}`;
