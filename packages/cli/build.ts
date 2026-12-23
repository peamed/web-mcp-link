/**
 * 团队分发包：把 CLI 打包成 main.js，并带上 Node 运行时与双击启动器。
 *
 * 用法：
 *   node packages/cli/build.ts            # 仅构建 npm 发布用的 dist/package
 *   node packages/cli/build.ts --bundle   # 额外生成 dist/windows 与 dist/wsl 分发包
 *   # 可选：--node-win <node.exe 路径> --node-wsl <node 路径> 指定本地运行时，避免下载
 *
 * 分发包结构（每个平台）：
 *   web-mcp-link/
 *     node(.exe)            Node 运行时
 *     main.js               打包后的 CLI（含本机配置界面）
 *     启动配置界面.cmd/.sh   双击/运行即可打开浏览器配置页
 *     README.txt
 *
 * Node 来源：优先用 --node <路径> 指定的本地可执行文件，否则从 nodejs.org 下载。
 */
import { execFileSync } from "node:child_process";
import {
	chmodSync,
	copyFileSync,
	createWriteStream,
	existsSync,
	mkdirSync,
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

const NODE_VERSION = "22.19.0";

rmSync(dist, { recursive: true, force: true });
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

if (bundle) {
	await bundleFor("windows", nodeWin);
	await bundleFor("wsl", nodeWsl);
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
