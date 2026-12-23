/**
 * 团队分发包：把 CLI 打包成 main.js，并带上 Node 运行时与双击启动器。
 *
 * 用法：
 *   node packages/cli/build.ts                       # 仅构建 npm 发布用的 dist/package
 *   node packages/cli/build.ts --sea                 # 单文件可执行，默认只构建当前平台
 *   node packages/cli/build.ts --sea --target windows # 只生成 Windows 单文件
 *   node packages/cli/build.ts --sea --target wsl     # 只生成 WSL 单文件
 *   node packages/cli/build.ts --bundle --target windows  # node + main.js 分发包
 *   # 可选：--node-win <node.exe 路径> --node-wsl <node 路径> 指定本地运行时，避免下载
 *
 * --target 取值：windows | wsl | all，默认当前平台（不会同时生成两个平台）。
 *
 * 分发包结构（每个平台）：
 *   web-mcp-link/
 *     node(.exe)            Node 运行时
 *     main.js               打包后的 CLI（含本机配置界面）
 *     启动配置界面.cmd/.sh   双击/运行即可打开浏览器配置页
 *     README.txt
 *
 * 单文件（--sea）结构：
 *   dist/sea/<平台>/web-mcp-link(.exe)   可执行文件（Node SEA，内含 Node 与 CLI）
 *   启动配置界面.cmd/.sh                 双击打开配置界面
 *   README.txt
 *
 * Node 来源：优先用 --node-win/--node-wsl 指定的本地可执行文件，否则从 nodejs.org 下载。
 */
import { execFileSync } from "node:child_process";
import {
	chmodSync,
	copyFileSync,
	createWriteStream,
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { build } from "esbuild";
import pkg from "./package.json" with { type: "json" };

const root = import.meta.dirname;
const dist = join(root, "dist");
const stage = join(dist, "package");
const bundle = process.argv.includes("--bundle");
function argValue(name: string): string | undefined {
	const index = process.argv.indexOf(name);
	return index > 0 ? process.argv[index + 1] : undefined;
}
const nodeWin = argValue("--node-win") ?? argValue("--node");
const nodeWsl = argValue("--node-wsl") ?? argValue("--node");
const sea = process.argv.includes("--sea");
const targetArg = argValue("--target");
const HOST_PLATFORM = process.platform === "win32" ? "windows" : "wsl";
const TARGETS: ("windows" | "wsl")[] =
	targetArg === undefined
		? [HOST_PLATFORM]
		: targetArg === "all"
			? ["windows", "wsl"]
			: targetArg === "windows" || targetArg === "wsl"
				? [targetArg]
				: (() => {
						throw new Error(
							`--target 只能是 windows、wsl 或 all：${targetArg}`,
						);
					})();

const NODE_VERSION = "22.19.0";

// 只清理 npm 发布目录，保留已生成的其他平台产物
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

await build({
	entryPoints: [join(root, "src", "main.ts")],
	outfile: join(stage, "main.js"),
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	packages: "external",
	legalComments: "none",
});

writeFileSync(
	join(stage, "package.json"),
	`${JSON.stringify(
		{
			name: pkg.name,
			version: pkg.version,
			description: pkg.description,
			license: pkg.license,
			type: "module",
			bin: { "web-mcp-link": "main.js" },
			engines: pkg.engines,
		},
		null,
		"\t",
	)}\n`,
);
copyFileSync(join(root, "..", "..", "LICENSE"), join(stage, "LICENSE"));
copyFileSync(join(root, "..", "..", "README.md"), join(stage, "README.md"));
console.log(`已生成 ${stage}（${pkg.name} ${pkg.version}）`);

for (const target of TARGETS) {
	const localNode = target === "windows" ? nodeWin : nodeWsl;
	if (bundle) {
		await bundleFor(target, localNode);
	}
	if (sea) {
		await seaFor(target, localNode);
	}
}

function nodeDownload(platform: "windows" | "wsl"): {
	url: string;
	archive: "zip" | "tar";
	extract: (dir: string, archive: string) => void;
} {
	if (platform === "windows") {
		const url = `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-win-x64.zip`;
		return {
			url,
			archive: "zip",
			extract(dir, archive) {
				try {
					execFileSync("unzip", ["-q", "-o", archive, "-d", dir]);
				} catch {
					// 没有 unzip 时用 python 的 zipfile
					execFileSync("python3", ["-m", "zipfile", "-e", archive, dir]);
				}
			},
		};
	}
	const url = `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz`;
	return {
		url,
		archive: "tar",
		extract(dir, archive) {
			execFileSync("tar", ["-xJf", archive, "-C", dir]);
		},
	};
}

async function download(url: string, dest: string): Promise<void> {
	const response = await fetch(url);
	if (!response.ok || !response.body) {
		throw new Error(`下载失败（${response.status}）：${url}`);
	}
	await pipeline(response.body, createWriteStream(dest));
}

async function bundleFor(
	platform: "windows" | "wsl",
	localNode?: string,
): Promise<void> {
	const target = join(dist, platform, "web-mcp-link");
	rmSync(join(dist, platform), { recursive: true, force: true });
	mkdirSync(target, { recursive: true });
	copyFileSync(join(stage, "main.js"), join(target, "main.js"));
	copyFileSync(join(stage, "LICENSE"), join(target, "LICENSE"));

	const nodeBinary = platform === "windows" ? "node.exe" : "node";
	if (localNode && existsSync(localNode)) {
		copyFileSync(localNode, join(target, nodeBinary));
	} else {
		const spec = nodeDownload(platform);
		const archivePath = join(dist, `${platform}-node.${spec.archive}`);
		console.log(`下载 Node v${NODE_VERSION}（${platform}）…`);
		await download(spec.url, archivePath);
		const extractDir = join(dist, `${platform}-node-extract`);
		mkdirSync(extractDir, { recursive: true });
		spec.extract(extractDir, archivePath);
		const extractedRoot = join(
			extractDir,
			`node-v${NODE_VERSION}-${platform === "windows" ? "win" : "linux"}-x64`,
		);
		const binName = platform === "windows" ? "node.exe" : "bin/node";
		copyFileSync(join(extractedRoot, binName), join(target, nodeBinary));
		rmSync(extractDir, { recursive: true, force: true });
		rmSync(archivePath, { force: true });
	}
	if (platform !== "windows") {
		chmodSync(join(target, nodeBinary), 0o755);
	}

	if (platform === "windows") {
		writeFileSync(
			join(target, "启动配置界面.cmd"),
			`@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\n"%~dp0node.exe" "%~dp0main.js" ui --open\r\nif errorlevel 1 pause\r\n`,
		);
	} else {
		const launcher = join(target, "启动配置界面.sh");
		writeFileSync(
			launcher,
			`#!/usr/bin/env bash\ncd "$(dirname "$0")"\nexec ./node main.js ui --open\n`,
		);
		chmodSync(launcher, 0o755);
	}

	writeFileSync(
		join(target, "README.txt"),
		[
			`web-mcp-link ${pkg.version}`,
			"",
			"1. 双击「启动配置界面」打开浏览器配置页（会自动启动本机服务）。",
			"2. 在页面里填写服务地址、设备密钥、电脑名称，保存。",
			"3. 配置保存在用户目录 ~/.web-mcp-link/（Windows 为 %USERPROFILE%\\.web-mcp-link\\）。",
			"4. 运行时还需要本机安装 Pi（https://pi.dev）。",
			"",
			"命令行同样可用：node main.js --help",
		].join("\n"),
	);
	console.log(`已生成分发包：${join(dist, platform)}`);
}

/**
 * 单文件可执行（Node SEA）：把 CLI 打成 CommonJS，用 node --experimental-sea-config
 * 生成 blob，再用 postject 注入到 Node 二进制里。产出只有一个可执行文件。
 */
async function seaFor(
	platform: "windows" | "wsl",
	localNode?: string,
): Promise<void> {
	const target = join(dist, "sea", platform);
	rmSync(target, { recursive: true, force: true });
	mkdirSync(target, { recursive: true });

	// 1) CJS bundle（SEA 的 main 目前只支持 CommonJS）
	const cjsPath = join(target, "main.cjs");
	await build({
		entryPoints: [join(root, "src", "main.ts")],
		outfile: cjsPath,
		bundle: true,
		platform: "node",
		format: "cjs",
		target: "node22",
		packages: "external",
		legalComments: "none",
		banner: {
			js: "const __import_meta_url = require('node:url').pathToFileURL(__filename).href;",
		},
		define: { "import.meta.url": "__import_meta_url" },
	});

	// 2) 准备 Node 可执行文件（先保持原样，不要翻转 fuse）
	const binary = join(
		target,
		platform === "windows" ? "web-mcp-link.exe" : "web-mcp-link",
	);
	await copyNode(platform, binary, localNode);

	// 3) 用未翻转 fuse 的原始 Node 生成 SEA blob。
	// SEA 的 blob 必须由与目标二进制同一版本的 Node 生成，
	// 否则注入后运行会崩溃（v8::ToLocalChecked Empty MaybeLocal）。
	//
	// 从 WSL 构建 Windows 目标时，Windows 的 node.exe 读不了 \\wsl.localhost 的 UNC 路径，
	// 所以把 bundle、配置和一份原始 node.exe 放到 Windows 本地临时目录里执行。
	const blob = join(target, "sea.blob");
	const staging =
		platform === "windows" && process.platform !== "win32"
			? windowsTempDir()
			: target;
	if (staging !== target) {
		mkdirSync(staging, { recursive: true });
	}
	const stagedCjs = join(staging, "main.cjs");
	const stagedConfig = join(staging, "sea-config.json");
	const stagedBlob = join(staging, "sea.blob");
	// 不在临时目录时直接用刚复制出来的二进制；在临时目录时另外放一份原始 node
	const stagedNode =
		staging === target
			? binary
			: join(staging, platform === "windows" ? "node.exe" : "node");
	if (staging !== target) {
		copyFileSync(cjsPath, stagedCjs);
		copyFileSync(binary, stagedNode);
		if (platform !== "windows") {
			chmodSync(stagedNode, 0o755);
		}
	}
	writeFileSync(
		stagedConfig,
		JSON.stringify(
			{
				main: targetPath(stagedCjs, platform),
				output: targetPath(stagedBlob, platform),
				disableExperimentalSEAWarning: true,
				useSnapshot: false,
				useCodeCache: false,
			},
			null,
			"\t",
		),
	);
	execFileSync(
		stagedNode,
		["--experimental-sea-config", targetPath(stagedConfig, platform)],
		{ stdio: "inherit" },
	);
	if (staging !== target) {
		copyFileSync(stagedBlob, blob);
		for (const file of [stagedCjs, stagedConfig, stagedBlob, stagedNode]) {
			rmSync(file, { force: true });
		}
		try {
			rmSync(staging, { recursive: true, force: true });
		} catch {
			// 临时目录可能仍被占用
		}
	}

	// 4) 翻转 SEA fuse：<sentinel>:0 → <sentinel>:1，然后注入 blob
	flipFuse(binary);

	// postject 是构建机上运行的命令，按构建机平台选择，与被注入的目标平台无关
	const postject = join(
		root,
		"node_modules",
		".bin",
		process.platform === "win32" ? "postject.cmd" : "postject",
	);
	execFileSync(
		postject,
		[
			binary,
			"NODE_SEA_BLOB",
			blob,
			"--sentinel-fuse",
			"NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
		],
		{ stdio: "inherit", shell: process.platform === "win32" },
	);
	if (platform !== "windows") {
		chmodSync(binary, 0o755);
	}
	rmSync(cjsPath, { force: true });
	rmSync(blob, { force: true });
	rmSync(stagedConfig, { force: true });

	// 5) 启动器 + 说明
	if (platform === "windows") {
		writeFileSync(
			join(target, "启动配置界面.cmd"),
			`@echo off
chcp 65001 >nul
cd /d "%~dp0"
"%~dp0web-mcp-link.exe" ui --open
if errorlevel 1 pause
`,
		);
	} else {
		const launcher = join(target, "启动配置界面.sh");
		writeFileSync(
			launcher,
			`#!/usr/bin/env bash
cd "$(dirname "$0")"
exec ./web-mcp-link ui --open
`,
		);
		chmodSync(launcher, 0o755);
	}
	copyFileSync(join(stage, "LICENSE"), join(target, "LICENSE"));
	writeFileSync(
		join(target, "README.txt"),
		[
			`web-mcp-link ${pkg.version}（单文件可执行）`,
			"",
			"1. 双击「启动配置界面」打开浏览器配置页（会自动启动本机服务）。",
			"2. 在页面里填写服务地址、设备密钥、电脑名称，保存。",
			"3. 配置保存在用户目录 ~/.web-mcp-link/（Windows 为 %USERPROFILE%\\.web-mcp-link\\）。",
			"4. 运行时还需要本机安装 Pi（https://pi.dev）。",
			"",
			"命令行同样可用：web-mcp-link --help",
		].join("\n"),
	);
	console.log(`已生成单文件：${target}`);
}

/** 把 Node 可执行文件放到目标路径。 */
async function copyNode(
	platform: "windows" | "wsl",
	dest: string,
	localNode?: string,
): Promise<void> {
	if (localNode && existsSync(localNode)) {
		copyFileSync(localNode, dest);
		return;
	}
	const spec = nodeDownload(platform);
	const archivePath = join(dist, `${platform}-node.${spec.archive}`);
	console.log(`下载 Node v${NODE_VERSION}（${platform}）…`);
	await download(spec.url, archivePath);
	const extractDir = join(dist, `${platform}-node-extract`);
	mkdirSync(extractDir, { recursive: true });
	spec.extract(extractDir, archivePath);
	const extractedRoot = join(
		extractDir,
		`node-v${NODE_VERSION}-${platform === "windows" ? "win" : "linux"}-x64`,
	);
	const binName = platform === "windows" ? "node.exe" : "bin/node";
	copyFileSync(join(extractedRoot, binName), dest);
	rmSync(extractDir, { recursive: true, force: true });
	rmSync(archivePath, { force: true });
}

/** Node SEA 的 fuse：签名后是 ":0"，把 0 改成 1 才能加载注入的 blob。 */
function flipFuse(binary: string): void {
	// 从 Windows 复制过来的 node.exe 可能是只读的
	try {
		chmodSync(binary, 0o755);
	} catch {
		// 忽略，Windows 上无影响
	}
	const buffer = readFileSync(binary);
	const sentinel = Buffer.from(
		"NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
	);
	const index = buffer.indexOf(sentinel);
	if (index === -1) {
		throw new Error(`找不到 SEA fuse：${binary}`);
	}
	const offset = index + sentinel.length + 1;
	if (buffer[offset] === 0x31) {
		return;
	}
	if (buffer[offset] !== 0x30) {
		throw new Error(`SEA fuse 值异常：${buffer[offset]}`);
	}
	buffer[offset] = 0x31;
	writeFileSync(binary, buffer);
}

/**
 * 把构建机上的路径转换成目标 Node 能理解的路径。
 * 在 WSL 里构建 Windows 目标时，Windows 的 node.exe 需要 Windows 路径。
 */
function targetPath(path: string, platform: "windows" | "wsl"): string {
	if (platform === "windows" && process.platform !== "win32") {
		return execFileSync("wslpath", ["-w", path]).toString().trim();
	}
	return path;
}

/** Windows 本地临时目录（从 WSL 构建 Windows 目标时用，node.exe 读不了 UNC 路径）。 */
function windowsTempDir(): string {
	const winTemp = execFileSync("cmd.exe", ["/c", "echo %TEMP%"])
		.toString()
		.trim();
	const posix = execFileSync("wslpath", ["-u", winTemp]).toString().trim();
	return join(posix, `wmc-sea-${process.pid}`);
}
