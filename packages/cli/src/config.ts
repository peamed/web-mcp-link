import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeviceInfo } from "../../server/src/protocol.ts";
import { DATA_DIR, HOME_DIR, PROFILE } from "./profile.ts";
import { isSea } from "./runtime.ts";

export { DATA_DIR, PROFILE };

/** 当前入口文件所在目录；SEA 单文件没有脚本文件，返回 undefined。 */
function entryDir(): string | undefined {
	if (isSea()) {
		return undefined;
	}
	try {
		return dirname(fileURLToPath(import.meta.url));
	} catch {
		return undefined;
	}
}

/** 从源码运行时日志放在仓库的 .tmp/logs，安装为 npm 包后回落到 DATA_DIR/logs。 */
function resolveLogDir(): string {
	try {
		const start = entryDir();
		if (!start) {
			return join(HOME_DIR, "logs", PROFILE);
		}
		let dir = start;
		for (let depth = 0; depth < 6; depth++) {
			const manifest = join(dir, "package.json");
			if (existsSync(manifest)) {
				const name = (
					JSON.parse(readFileSync(manifest, "utf8")) as { name?: string }
				).name;
				if (name === "web-mcp-link-workspace") {
					return join(dir, ".tmp", "logs", PROFILE);
				}
			}
			const parent = dirname(dir);
			if (parent === dir) break;
			dir = parent;
		}
	} catch {
		// 读取失败时用全局目录
	}
	return join(HOME_DIR, "logs", PROFILE);
}

export const LOG_DIR = resolveLogDir();
export const JOBS_DIR = join(LOG_DIR, "jobs");
export const SERVICE_LOG = join(LOG_DIR, "service.log");
const CONFIG_PATH = join(DATA_DIR, "config.json");

export interface Config {
	server: string;
	token: string;
	deviceId: string;
	deviceName: string;
}

export function loadConfig(): Config | undefined {
	try {
		return JSON.parse(readFileSync(CONFIG_PATH, "utf8")) as Config;
	} catch {
		return undefined;
	}
}

export function saveConfig(config: Config): void {
	mkdirSync(DATA_DIR, { recursive: true });
	writeFileSync(CONFIG_PATH, `${JSON.stringify(config, null, "\t")}\n`, {
		mode: 0o600,
	});
}

export function newDeviceId(): string {
	return randomBytes(8).toString("hex");
}

export function defaultDeviceName(): string {
	return hostname().split(".")[0] || hostname();
}

/** 服务端保存的电脑名称最长 64 个字符。 */
const MAX_DEVICE_NAME = 64;

/**
 * 检查电脑名称，返回去掉首尾空白后的名称。
 * 网页版 AI 按名称选择电脑，所以不能与同一用户的其他电脑重名。
 */
export function checkDeviceName(
	name: string,
	deviceId: string,
	devices: DeviceInfo[],
): string {
	const trimmed = name.trim();
	if (!trimmed) {
		throw new Error("电脑名称不能为空");
	}
	if (trimmed.length > MAX_DEVICE_NAME) {
		throw new Error(`电脑名称不能超过 ${MAX_DEVICE_NAME} 个字符`);
	}
	if (devices.some((d) => d.id !== deviceId && d.name === trimmed)) {
		throw new Error(`你的另一台电脑已经叫「${trimmed}」，请换一个名称`);
	}
	return trimmed;
}

/** 用户的账号页，在这里添加电脑、管理网页版的授权。 */
export function accountUrl(server: string): string {
	return `${server}/account`;
}

/** 网页版连接器使用 OAuth，地址里不含密钥。 */
export function connectorHint(config: Pick<Config, "server">): string {
	return `网页版连接器地址（添加时使用 OAuth 登录）：\n${config.server}/mcp`;
}
