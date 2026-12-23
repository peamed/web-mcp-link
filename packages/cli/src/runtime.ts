import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";

/**
 * 运行方式判断：源码 / 打包成 main.js / Node SEA 单文件可执行。
 *
 * - 源码：`node packages/cli/src/main.ts`，argv[1] 是 main.ts
 * - 打包：`node main.js`，argv[1] 是 main.js
 * - SEA：`web-mcp-link`，argv[1] 是可执行文件自身，node:sea 的 isSea() 为 true
 */

let cachedSea: boolean | undefined;

/** 是否运行在 Node SEA 单文件可执行里。 */
export function isSea(): boolean {
	if (cachedSea !== undefined) {
		return cachedSea;
	}
	try {
		// node:sea 只有 Node 20.12+ 才有；旧版本会抛错，按非 SEA 处理
		const sea = process.getBuiltinModule("node:sea") as
			| { isSea?: () => boolean }
			| undefined;
		cachedSea = sea?.isSea?.() === true;
	} catch {
		cachedSea = false;
	}
	return cachedSea;
}

/**
 * 后台/服务要再次启动自己时用的「命令前缀」。
 * - SEA：可执行文件自身，不需要额外的脚本参数
 * - 其他：`process.execPath` + 入口脚本路径
 */
export function selfCommand(): { command: string; prefix: string[] } {
	if (isSea()) {
		return { command: realpathSync(process.execPath), prefix: [] };
	}
	const entry = process.argv[1] ?? "";
	if (!entry || !existsSync(entry)) {
		throw new Error("找不到启动入口，请在项目目录内运行");
	}
	return { command: process.execPath, prefix: [realpathSync(entry)] };
}

/** 再次启动自己并带上参数，返回完整 argv（不含命令本身）。 */
export function selfArgs(...args: string[]): string[] {
	return [...selfCommand().prefix, ...args];
}

/** 打包入口文件的位置（用于 npm 安装后的服务定义）。 */
export function entryPath(): string {
	return selfCommand().prefix[0] ?? join(process.execPath);
}
