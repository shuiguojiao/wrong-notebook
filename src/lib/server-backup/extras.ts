import "server-only";

import { cp, mkdir } from "node:fs/promises";
import path from "node:path";
import { createLogger } from "../logger";
import { errorCode } from "./files";
import { EXTRAS_DIRECTORY } from "./schema";

const logger = createLogger("server-backup:extras");

/** 按系统路径分隔符（macOS、Linux 为冒号，Windows 为分号）拆分，忽略空项与重复项。 */
export function extraPaths(value = process.env.BACKUP_EXTRA_PATHS): string[] {
    return [...new Set((value ?? "").split(path.delimiter).map((item) => item.trim()).filter(Boolean))];
}

/** 把配置等附加文件复制进快照。单项失败只记录名称，不影响数据库备份；清单与日志均不含绝对路径。 */
export async function copyExtras(snapshot: string, sources: string[]) {
    const extras: string[] = [];
    const missingExtras: string[] = [];
    const used = new Set<string>();
    for (const source of sources) {
        const base = path.basename(source);
        let name = base;
        for (let index = 2; used.has(name.toLowerCase()); index++) name = `${base}-${index}`;
        used.add(name.toLowerCase());
        try {
            // 独立服务会切换工作目录，相对路径含义不稳定，只接受绝对路径。
            if (!path.isAbsolute(source)) throw Object.assign(new Error("附加路径必须是绝对路径"), { code: "BACKUP_EXTRA_NOT_ABSOLUTE" });
            await mkdir(path.join(snapshot, EXTRAS_DIRECTORY), { recursive: true, mode: 0o700 });
            // 复制链接指向的内容，避免快照里只剩一个指回原盘的链接。
            await cp(source, path.join(snapshot, EXTRAS_DIRECTORY, name), { recursive: true, dereference: true, errorOnExist: true, force: false });
            extras.push(name);
        } catch (error) {
            logger.warn({ name, code: errorCode(error) }, "附加文件备份失败");
            missingExtras.push(name);
        }
    }
    return { extras, missingExtras };
}
