import assert from "node:assert/strict";
import { test } from "node:test";
import { type CommandPolicy, checkCommand } from "./policy.ts";

const base: CommandPolicy = {
	enabled: true,
	allowlistMode: false,
	allow: [],
	deny: [],
};

test("黑名单模式：命中规则时拒绝", () => {
	const policy = { ...base, deny: [String.raw`rm\s+-rf\s+/`] };
	assert.equal(checkCommand(policy, "rm -rf /").action, "deny");
	assert.equal(checkCommand(policy, "echo hi").action, "allow");
});

test("黑名单模式：规则忽略大小写", () => {
	const policy = { ...base, deny: ["curl.*\\|\\s*sh"] };
	assert.equal(checkCommand(policy, "CURL x | SH").action, "deny");
});

test("白名单模式：只有匹配 allow 的命令才通过", () => {
	const policy = {
		...base,
		allowlistMode: true,
		allow: ["^git status$", "^npm test$"],
	};
	assert.equal(checkCommand(policy, "git status").action, "allow");
	assert.equal(checkCommand(policy, "npm test").action, "allow");
	assert.equal(checkCommand(policy, "rm -rf /tmp/x").action, "deny");
});

test("禁用时拒绝所有命令", () => {
	const policy = { ...base, enabled: false };
	assert.equal(checkCommand(policy, "echo hi").action, "deny");
});

test("默认策略拦截 fork bomb 和 mkfs", () => {
	// 直接用等价的 deny 列表验证，不依赖配置文件是否存在
	const policy = {
		...base,
		deny: [String.raw`:\(\)\s*\{\s*:\|\s*:\s*&\s*\};?:`, String.raw`mkfs\.`],
	};
	assert.equal(checkCommand(policy, ":(){ :|:& };:").action, "deny");
	assert.equal(checkCommand(policy, "sudo mkfs.ext4 /dev/sda1").action, "deny");
});
