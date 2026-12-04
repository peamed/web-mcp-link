import { spawn } from "node:child_process";
import {
	closeSync,
	existsSync,
	mkdirSync,
	openSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { LOG_DIR } from "./config.ts";
import { IS_DEFAULT_PROFILE, PROFILE } from "./profile.ts";

/**
 * 不依赖 systemd 的后台运行：WSL、容器等没有用户级 systemd 的环境用这个。
 * 常规 Linux / macOS 优先用 service install（开机自启）。
 */

export const BG_PID_FILE = `${LOG_DIR}/bg.pid`;
export const BG_LOG_FILE = `${LOG_DIR}/bg.log`;

function readPid(): number | undefined {
	try {
		const pid = Number(readFileSync(BG_PID_FILE, "utf8").trim());
		return Number.isSafeInteger(pid) && pid > 0 ? pid : undefined;
	} catch {
		return undefined;
	}
}

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** 后台进程的 pid；未运行时返回 undefined。 */
export function backgroundPid(): number | undefined {
	const pid = readPid();
	if (pid === undefined) return undefined;
	if (!alive(pid)) {
		rmSync(BG_PID_FILE, { force: true });
		return undefined;
	}
	return pid;
}

/** 以脱离终端的方式启动 `start`，日志写入 .tmp/logs/bg.log。 */
export function startBackground(): number {
	const existing = backgroundPid();
	if (existing !== undefined) {
		console.log(`已在后台运行（pid ${existing}）`);
		console.log(`日志：${BG_LOG_FILE}`);
		return existing;
	}
	mkdirSync(LOG_DIR, { recursive: true });
	const entry = process.argv[1];
	if (!entry || !existsSync(entry)) {
		throw new Error("找不到启动入口，请在项目目录内运行");
	}
	const fd = openSync(BG_LOG_FILE, "a");
	try {
		// 子进程必须带上 profile，否则后台跑的是默认 profile
		const profileArgs = IS_DEFAULT_PROFILE ? [] : ["--profile", PROFILE];
		const child = spawn(process.execPath, [entry, ...profileArgs, "start"], {
			detached: true,
			stdio: ["ignore", fd, fd],
		});
		child.unref();
		writeFileSync(BG_PID_FILE, String(child.pid));
		console.log(`已启动（pid ${child.pid}）`);
		console.log(`日志：${BG_LOG_FILE}`);
		return child.pid ?? 0;
	} finally {
		closeSync(fd);
	}
}

/** 停止后台进程；已停止时返回 false。 */
export function stopBackground(): boolean {
	const pid = backgroundPid();
	if (pid === undefined) {
		console.log("后台进程未在运行");
		return false;
	}
	try {
		process.kill(pid, "SIGTERM");
	} catch {
		// 已退出
	}
	const deadline = Date.now() + 5000;
	while (Date.now() < deadline && alive(pid)) {
		// 等待退出，最多 5 秒
	}
	if (alive(pid)) {
		try {
			process.kill(pid, "SIGKILL");
		} catch {
			// 已退出
		}
	}
	rmSync(BG_PID_FILE, { force: true });
	console.log(`已停止（pid ${pid}）`);
	return true;
}

/** 后台进程状态说明，供 status 展示。 */
export function backgroundText(): string {
	const pid = backgroundPid();
	return pid === undefined ? "未运行" : `运行中（pid ${pid}）`;
}

/** 打印后台日志末尾。 */
export function showBackgroundLogs(lines = 50): void {
	if (!existsSync(BG_LOG_FILE)) {
		console.log("还没有日志");
		return;
	}
	const content = readFileSync(BG_LOG_FILE, "utf8").trimEnd().split("\n");
	console.log(content.slice(-lines).join("\n"));
}
