#!/usr/bin/env node
/**
 * 构建后裁剪 .next/standalone，只保留运行时必需的顶层项。
 *
 * 服务端用 process.cwd() 拼接配置目录、数据库等路径，Next.js 的文件追踪会据此把项目里的
 * config/（含密钥的 app-config.json）、doc/、src/ 等复制进 standalone；在项目根目录构建时
 * 甚至可能带入 data/ 下的部署备份，造成归档递归膨胀。运行时这些路径由工作目录或环境变量提供，
 * 不需要随产物携带。Dockerfile 与安装包构建（scripts/package/build.mjs）使用同样的白名单。
 *
 * 由 npm 的 postbuild 自动执行；容器和安装包构建还会移除本机环境文件及静态资源副本。
 * 用法：node scripts/prune-standalone.mjs [standalone 目录] [--package]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const RUNTIME_ENTRIES = ["server.js", "package.json", ".next", "node_modules", "packaging"];
const LOCAL_ENTRIES = ["public", ".env", ".env.local", ".env.production"];
const PACKAGING_ENTRIES = new Map([
    ["packaging", new Set(["agent-skill"])],
    ["packaging/agent-skill", new Set(["wrong-notebook-import"])],
]);

function pruneDirectory(dir, allowed, removed, prefix = "") {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const name = prefix + entry.name;
        const entryPath = path.join(dir, entry.name);
        const children = PACKAGING_ENTRIES.get(name);
        if (allowed.has(entry.name) && (!children || entry.isDirectory())) {
            if (children) pruneDirectory(entryPath, children, removed, name + "/");
            continue;
        }
        fs.rmSync(entryPath, { recursive: true, force: true });
        removed.push(name);
    }
}

/** 删除非运行时文件，返回被删除的相对路径（按字母序）。 */
export function pruneStandalone(standaloneDir, { keepLocalFiles = true } = {}) {
    if (!fs.existsSync(path.join(standaloneDir, "server.js"))) return [];
    const allowed = new Set(RUNTIME_ENTRIES);
    if (keepLocalFiles) for (const entry of LOCAL_ENTRIES) allowed.add(entry);
    const removed = [];
    pruneDirectory(standaloneDir, allowed, removed);
    return removed.sort();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const target = path.resolve(args.find((arg) => arg !== "--package") ?? path.join(ROOT, ".next", "standalone"));
    const removed = pruneStandalone(target, { keepLocalFiles: !args.includes("--package") });
    process.stdout.write(removed.length ? `standalone 已移除：${removed.join(", ")}\n` : "standalone 无需裁剪\n");
}
