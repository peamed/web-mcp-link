import { exec } from "node:child_process";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";
import {
	accountUrl,
	type Config,
	checkDeviceName,
	defaultDeviceName,
	loadConfig,
	newDeviceId,
	saveConfig,
} from "./config.ts";
import { fetchDevices } from "./connection.ts";
import {
	backgroundPid,
	backgroundText,
	startBackground,
	stopBackground,
} from "./daemon.ts";
import { findPi, piProblem } from "./pi.ts";
import {
	type CommandPolicy,
	initPolicy,
	loadPolicy,
	policyPath,
} from "./policy.ts";
import { PROFILE } from "./profile.ts";
import {
	controlService,
	installService,
	serviceInstalled,
	uninstallService,
} from "./service.ts";

/**
 * 本机配置界面：一个只监听 127.0.0.1 的 HTTP 服务，用浏览器打开。
 * 页面里的 API 调用需要携带启动时生成的随机 token（放在 URL 的 ?token= 里）。
 */

const DEFAULT_PORT = 3099;

export interface UiOptions {
	port?: number;
	open?: boolean;
}

interface UiState {
	config?: Config;
	policy: CommandPolicy;
	policyFile: string;
	serviceInstalled: boolean;
	backgroundRunning: boolean;
	backgroundText: string;
	profile: string;
	pi: { version?: string; problem?: string };
	connectorUrl?: string;
}

async function connectionState(): Promise<{
	online: boolean | null;
	detail: string;
}> {
	const config = loadConfig();
	if (!config) {
		return { online: null, detail: "尚未登录" };
	}
	const timeout = new Promise<"timeout">((resolve) =>
		setTimeout(() => resolve("timeout"), 5000),
	);
	const result = await Promise.race([fetchDevices(config), timeout]);
	if (result === "timeout") {
		return { online: null, detail: "检查超时" };
	}
	if (result === undefined) {
		return { online: null, detail: "无法连接到服务" };
	}
	if (result === 401) {
		return { online: null, detail: "密钥无效或用户已被禁用" };
	}
	if (result === 403) {
		return { online: null, detail: "密钥不能用来连接电脑" };
	}
	if (!Array.isArray(result)) {
		return { online: null, detail: "服务暂时不可用" };
	}
	const device = result.find((d) => d.id === config.deviceId);
	return device?.online
		? { online: true, detail: "在线" }
		: { online: false, detail: "离线" };
}

async function buildState(): Promise<
	UiState & { connection: { online: boolean | null; detail: string } }
> {
	const config = loadConfig();
	const policy = loadPolicy();
	const pi = findPi();
	return {
		config: config
			? {
					...config,
					// 界面上不回传完整密钥
					token: maskToken(config.token),
				}
			: undefined,
		policy,
		policyFile: policyPath(),
		serviceInstalled: serviceInstalled(),
		backgroundRunning: backgroundPid() !== undefined,
		backgroundText: backgroundText(),
		profile: PROFILE,
		pi: {
			version: pi?.version,
			problem: piProblem(pi),
		},
		connectorUrl: config ? `${config.server}/mcp` : undefined,
		connection: await connectionState(),
	};
}

function maskToken(token: string): string {
	return token.length <= 8
		? "••••"
		: `${token.slice(0, 4)}${"•".repeat(Math.min(12, token.length - 8))}${token.slice(-4)}`;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
	const text = JSON.stringify(body);
	res.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "no-store",
	});
	res.end(text);
}

function readBody(req: IncomingMessage, limit = 1_000_000): Promise<string> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		let size = 0;
		req.on("data", (chunk: Buffer) => {
			size += chunk.length;
			if (size > limit) {
				reject(new Error("请求体过大"));
				req.destroy();
				return;
			}
			chunks.push(chunk);
		});
		req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
		req.on("error", reject);
	});
}

async function readJson<T>(req: IncomingMessage): Promise<T> {
	const text = await readBody(req);
	try {
		return JSON.parse(text) as T;
	} catch {
		throw new Error("请求格式不正确");
	}
}

function normalizeServer(server: string): string {
	let url: URL;
	try {
		url = new URL(server);
	} catch {
		throw new Error("服务地址无效");
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") {
		throw new Error("服务地址必须以 https:// 或 http:// 开头");
	}
	return url.origin + url.pathname.replace(/\/+$/, "");
}

async function handleLogin(body: {
	server?: string;
	token?: string;
	name?: string;
}): Promise<void> {
	const server = normalizeServer((body.server ?? "").trim());
	const previous = loadConfig();
	const token =
		(body.token ?? "").trim() ||
		(previous && previous.server === server ? previous.token : "");
	if (!token) {
		throw new Error("请填写设备密钥");
	}
	const devices = await fetchDevices({ server, token });
	if (devices === undefined) {
		throw new Error(`无法连接到 ${server}，请检查服务地址和网络`);
	}
	if (devices === 401) {
		throw new Error("密钥无效、已被吊销或用户已被禁用");
	}
	if (devices === 403) {
		throw new Error(
			`这个密钥不能用来连接电脑。请在 ${accountUrl(server)} 添加电脑，用生成的命令登录`,
		);
	}
	if (!Array.isArray(devices)) {
		throw new Error("服务地址不正确或服务暂时不可用，请检查服务地址后重试");
	}
	const deviceId = previous?.deviceId ?? newDeviceId();
	const name =
		(body.name ?? "").trim() || previous?.deviceName || defaultDeviceName();
	const config: Config = {
		server,
		token,
		deviceId,
		deviceName: checkDeviceName(name, deviceId, devices),
	};
	saveConfig(config);
}

function savePolicyFromBody(body: {
	enabled?: boolean;
	allowlistMode?: boolean;
	allow?: unknown;
	deny?: unknown;
}): CommandPolicy {
	const toLines = (value: unknown): string[] => {
		if (Array.isArray(value)) {
			return value
				.map((v) => String(v))
				.map((v) => v.trim())
				.filter(Boolean);
		}
		if (typeof value === "string") {
			return value
				.split("\n")
				.map((v) => v.trim())
				.filter(Boolean);
		}
		return [];
	};
	const policy: CommandPolicy = {
		enabled: body.enabled !== false,
		allowlistMode: body.allowlistMode === true,
		allow: toLines(body.allow),
		deny: toLines(body.deny),
	};
	for (const pattern of [...policy.allow, ...policy.deny]) {
		try {
			new RegExp(pattern);
		} catch {
			throw new Error(`正则表达式无效：${pattern}`);
		}
	}
	initPolicy();
	const path = policyPath();
	writePolicy(path, policy);
	return policy;
}

function writePolicy(path: string, policy: CommandPolicy): void {
	writeFileSync(path, `${JSON.stringify(policy, null, "\t")}\n`, {
		mode: 0o600,
	});
}

export function startUi(options: UiOptions = {}): void {
	const port = options.port ?? DEFAULT_PORT;
	const token = randomBytes(24).toString("base64url");
	const baseUrl = `http://127.0.0.1:${port}/?token=${token}`;

	const server = createServer(async (req, res) => {
		try {
			const url = new URL(req.url ?? "/", "http://127.0.0.1");
			// 只接受带 token 的请求，防止其他网页/进程调用本机接口
			const provided =
				url.searchParams.get("token") ?? req.headers["x-ui-token"];
			if (provided !== token) {
				sendJson(res, 403, { error: "无效的界面令牌" });
				return;
			}
			if (url.pathname === "/" && req.method === "GET") {
				res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
				res.end(renderPage(token));
				return;
			}
			if (url.pathname === "/api/state" && req.method === "GET") {
				sendJson(res, 200, await buildState());
				return;
			}
			if (url.pathname === "/api/login" && req.method === "POST") {
				await handleLogin(await readJson(req));
				sendJson(res, 200, { ok: true });
				return;
			}
			if (url.pathname === "/api/policy" && req.method === "POST") {
				const policy = savePolicyFromBody(await readJson(req));
				sendJson(res, 200, { ok: true, policy });
				return;
			}
			if (url.pathname === "/api/start" && req.method === "POST") {
				if (!loadConfig()) throw new Error("尚未登录，请先保存配置");
				startBackground();
				sendJson(res, 200, { ok: true });
				return;
			}
			if (url.pathname === "/api/stop" && req.method === "POST") {
				stopBackground();
				sendJson(res, 200, { ok: true });
				return;
			}
			if (url.pathname === "/api/service" && req.method === "POST") {
				const body = await readJson<{ action?: string }>(req);
				if (body.action === "install") {
					if (!loadConfig()) throw new Error("尚未登录，请先保存配置");
					const pi = findPi();
					const problem = piProblem(pi);
					if (problem) throw new Error(problem);
					installService();
				} else if (body.action === "uninstall") {
					uninstallService();
				} else if (
					body.action === "start" ||
					body.action === "stop" ||
					body.action === "restart" ||
					body.action === "status"
				) {
					controlService(body.action);
				} else {
					throw new Error("未知操作");
				}
				sendJson(res, 200, { ok: true });
				return;
			}
			if (url.pathname === "/api/export" && req.method === "GET") {
				const config = loadConfig();
				if (!config) throw new Error("尚未登录，没有可导出的配置");
				sendJson(res, 200, {
					version: 1,
					config,
					policy: loadPolicy(),
				});
				return;
			}
			if (url.pathname === "/api/import" && req.method === "POST") {
				const body = await readJson<{
					config?: Partial<Config>;
					policy?: Partial<CommandPolicy>;
				}>(req);
				if (body.config) {
					await handleLogin({
						server: body.config.server,
						token: body.config.token,
						name: body.config.deviceName,
					});
				}
				if (body.policy) {
					savePolicyFromBody(body.policy);
				}
				sendJson(res, 200, { ok: true });
				return;
			}
			sendJson(res, 404, { error: "Not found" });
		} catch (error) {
			sendJson(res, 400, {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	});

	server.listen(port, "127.0.0.1", () => {
		console.log(`配置界面已启动：${baseUrl}`);
		console.log("按 Ctrl+C 停止");
		if (options.open) {
			openBrowser(baseUrl);
		}
	});
}

function openBrowser(url: string): void {
	const command =
		process.platform === "win32"
			? `cmd /c start "" "${url}"`
			: process.platform === "darwin"
				? `open "${url}"`
				: `xdg-open "${url}"`;
	exec(command, (error) => {
		if (error) {
			console.log(`无法自动打开浏览器，请手动访问：${url}`);
		}
	});
}

function renderPage(token: string): string {
	return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>web-mcp-link 配置</title>
<style>
	:root { color-scheme: light dark; --bg:#f6f7f9; --card:#fff; --text:#1f2328; --muted:#656d76; --border:#d0d7de; --accent:#1f6feb; --danger:#cf222e; --ok:#1a7f37; }
	@media (prefers-color-scheme: dark) { :root { --bg:#0d1117; --card:#161b22; --text:#e6edf3; --muted:#8b949e; --border:#30363d; --accent:#58a6ff; --danger:#f85149; --ok:#3fb950; } }
	* { box-sizing: border-box; }
	body { margin:0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", sans-serif; background:var(--bg); color:var(--text); }
	main { max-width: 820px; margin: 0 auto; padding: 24px 16px 64px; }
	h1 { font-size: 22px; margin: 0 0 4px; }
	.sub { color: var(--muted); font-size: 13px; margin: 0 0 20px; }
	.card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 18px; margin-bottom: 16px; }
	h2 { font-size: 15px; margin: 0 0 12px; }
	.field { margin-bottom: 12px; }
	label { display: block; font-size: 13px; color: var(--muted); margin-bottom: 4px; }
	input[type=text], input[type=password], textarea { width: 100%; padding: 8px 10px; border: 1px solid var(--border); border-radius: 6px; background: transparent; color: var(--text); font: inherit; }
	textarea { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; min-height: 90px; resize: vertical; }
	.row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
	button { padding: 8px 14px; border-radius: 6px; border: 1px solid var(--border); background: var(--card); color: var(--text); cursor: pointer; font: inherit; }
	button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
	button.danger { color: var(--danger); }
	button:disabled { opacity: .5; cursor: default; }
	.status { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; }
	.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
	.dot.on { background: var(--ok); }
	.dot.off { background: var(--danger); }
	code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; background: rgba(127,127,127,.15); padding: 2px 5px; border-radius: 4px; }
	.muted { color: var(--muted); font-size: 12.5px; }
	.msg { margin-top: 10px; font-size: 13px; }
	.msg.error { color: var(--danger); }
	.msg.ok { color: var(--ok); }
	.checks { display: flex; gap: 18px; flex-wrap: wrap; }
	.checks label { display: flex; align-items: center; gap: 6px; color: var(--text); font-size: 13.5px; margin: 0; }
	table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
	td { padding: 6px 0; border-bottom: 1px solid var(--border); }
	td:first-child { color: var(--muted); width: 130px; }
	tr:last-child td { border-bottom: none; }
</style>
</head>
<body>
<main>
	<h1>web-mcp-link 配置</h1>
	<p class="sub">本机配置界面（Profile：<span id="profile">-</span>）。配置保存在用户目录 <code>~/.web-mcp-link/</code>。</p>

	<div class="card" id="login-card">
		<h2>1. 登录</h2>
		<div class="field"><label for="server">服务地址</label><input type="text" id="server" placeholder="https://your-worker.workers.dev"></div>
		<div class="field"><label for="token">设备密钥</label><input type="password" id="token" placeholder="账号页「添加电脑」生成的密钥"></div>
		<div class="field"><label for="name">电脑名称</label><input type="text" id="name" placeholder="留空使用默认名称"></div>
		<div class="row"><button class="primary" id="btn-login">保存并连接</button><span class="muted" id="login-hint"></span></div>
		<div class="msg" id="login-msg"></div>
	</div>

	<div class="card">
		<h2>2. 运行状态</h2>
		<table>
			<tr><td>连接状态</td><td><span class="status"><span class="dot" id="conn-dot"></span><span id="conn-text">-</span></span></td></tr>
			<tr><td>Pi</td><td id="pi-text">-</td></tr>
			<tr><td>后台进程</td><td id="bg-text">-</td></tr>
			<tr><td>开机自启</td><td id="svc-text">-</td></tr>
			<tr><td>连接器地址</td><td><code id="connector">-</code> <button id="btn-copy" style="padding:2px 8px;font-size:12px">复制</button></td></tr>
		</table>
		<div class="row" style="margin-top:12px">
			<button id="btn-start">启动</button>
			<button id="btn-stop">停止</button>
			<button id="btn-svc-install">开机自启</button>
			<button id="btn-svc-uninstall">取消自启</button>
			<button id="btn-refresh">刷新</button>
		</div>
		<div class="msg" id="run-msg"></div>
	</div>

	<div class="card">
		<h2>3. 命令安全策略</h2>
		<div class="checks">
			<label><input type="checkbox" id="policy-enabled"> 允许执行命令</label>
			<label><input type="checkbox" id="policy-allowlist"> 白名单模式（只允许匹配 allow 的命令）</label>
		</div>
		<div class="field" style="margin-top:12px"><label for="policy-allow">白名单规则（每行一条正则）</label><textarea id="policy-allow" placeholder="^git "></textarea></div>
		<div class="field"><label for="policy-deny">黑名单规则（每行一条正则）</label><textarea id="policy-deny"></textarea></div>
		<div class="row"><button class="primary" id="btn-policy">保存策略</button><span class="muted" id="policy-file"></span></div>
		<div class="msg" id="policy-msg"></div>
	</div>

	<div class="card">
		<h2>4. 配置导入 / 导出</h2>
		<p class="muted">导出包含服务地址、设备密钥、电脑名称和命令策略；可用于团队分发或迁移。</p>
		<div class="row">
			<button id="btn-export">导出配置</button>
			<input type="file" id="file-import" accept="application/json" style="display:none">
			<button id="btn-import">导入配置</button>
		</div>
		<div class="msg" id="io-msg"></div>
	</div>
</main>
<script>
const TOKEN = ${JSON.stringify(token)};
const $ = (id) => document.getElementById(id);
async function api(path, options = {}) {
	const res = await fetch(path + (path.includes("?") ? "&" : "?") + "token=" + encodeURIComponent(TOKEN), {
		...options,
		headers: { "Content-Type": "application/json", "X-UI-Token": TOKEN, ...(options.headers || {}) },
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
	return data;
}
function msg(id, text, kind) {
	const el = $(id);
	el.textContent = text || "";
	el.className = "msg" + (kind ? " " + kind : "");
}
async function refresh() {
	const s = await api("/api/state");
	$("profile").textContent = s.profile || "-";
	if (s.config) {
		$("server").value = s.config.server || "";
		$("name").value = s.config.deviceName || "";
		$("token").placeholder = "已保存（" + s.config.token + "），留空不修改";
		$("login-hint").textContent = "已登录";
	} else {
		$("login-hint").textContent = "尚未登录";
	}
	const c = s.connection || {};
	$("conn-dot").className = "dot" + (c.online === true ? " on" : c.online === false ? " off" : "");
	$("conn-text").textContent = c.detail || "-";
	$("pi-text").textContent = s.pi.problem || (s.pi.version ? s.pi.version : "未检测到 Pi");
	$("bg-text").textContent = s.backgroundText || "-";
	$("svc-text").textContent = s.serviceInstalled ? "已开启" : "未开启";
	$("connector").textContent = s.connectorUrl || "-";
	$("policy-enabled").checked = s.policy.enabled;
	$("policy-allowlist").checked = s.policy.allowlistMode;
	$("policy-allow").value = (s.policy.allow || []).join("\\n");
	$("policy-deny").value = (s.policy.deny || []).join("\\n");
	$("policy-file").textContent = s.policyFile || "";
}
async function run(id, fn, okText) {
	msg(id, "", "");
	try { await fn(); msg(id, okText || "操作成功", "ok"); await refresh(); }
	catch (e) { msg(id, e.message || String(e), "error"); }
}
$("btn-login").onclick = () => run("login-msg", () => api("/api/login", { method: "POST", body: JSON.stringify({ server: $("server").value, token: $("token").value, name: $("name").value }) }), "已保存并连接");
$("btn-policy").onclick = () => run("policy-msg", () => api("/api/policy", { method: "POST", body: JSON.stringify({ enabled: $("policy-enabled").checked, allowlistMode: $("policy-allowlist").checked, allow: $("policy-allow").value, deny: $("policy-deny").value }) }), "策略已保存");
$("btn-start").onclick = () => run("run-msg", () => api("/api/start", { method: "POST" }), "已启动");
$("btn-stop").onclick = () => run("run-msg", () => api("/api/stop", { method: "POST" }), "已停止");
$("btn-svc-install").onclick = () => run("run-msg", () => api("/api/service", { method: "POST", body: JSON.stringify({ action: "install" }) }), "已设置为开机自启");
$("btn-svc-uninstall").onclick = () => run("run-msg", () => api("/api/service", { method: "POST", body: JSON.stringify({ action: "uninstall" }) }), "已取消开机自启");
$("btn-refresh").onclick = () => run("run-msg", refresh, "已刷新");
$("btn-copy").onclick = async () => { try { await navigator.clipboard.writeText($("connector").textContent); msg("run-msg", "已复制连接器地址", "ok"); } catch { msg("run-msg", "复制失败，请手动选择复制", "error"); } };
$("btn-export").onclick = async () => {
	try {
		const data = await api("/api/export");
		const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
		const a = document.createElement("a");
		a.href = URL.createObjectURL(blob);
		a.download = "web-mcp-link-config.json";
		a.click();
		URL.revokeObjectURL(a.href);
		msg("io-msg", "已导出", "ok");
	} catch (e) { msg("io-msg", e.message, "error"); }
};
$("btn-import").onclick = () => $("file-import").click();
$("file-import").onchange = async (event) => {
	const file = event.target.files[0];
	if (!file) return;
	try {
		const data = JSON.parse(await file.text());
		await api("/api/import", { method: "POST", body: JSON.stringify(data) });
		msg("io-msg", "已导入", "ok");
		await refresh();
	} catch (e) { msg("io-msg", e.message || String(e), "error"); }
	event.target.value = "";
};
refresh().catch((e) => { console.error(e); });
</script>
</body>
</html>`;
}
