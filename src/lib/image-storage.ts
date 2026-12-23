import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/** 数据库只保存此标识；实际路径由服务端计算，客户端不能指定磁盘路径。 */
export const LOCAL_IMAGE_PATTERN = /^local-image:([a-f0-9]{64})\.(jpg|png|webp|gif)$/;
const DATA_IMAGE_PATTERN = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/]+=*)$/;
const IMAGE_FIELDS = new Set(["imageUrl", "originalImageUrl", "answerImageUrl", "imageData", "image"]);

export function imageStorageDirectory(): string {
    if (process.env.IMAGE_STORAGE_DIR) return path.resolve(process.env.IMAGE_STORAGE_DIR);
    const databasePath = (process.env.DATABASE_URL || "file:./dev.db").replace(/^file:/, "").split("?")[0];
    return path.join(path.dirname(path.resolve(/*turbopackIgnore: true*/ process.cwd(), "prisma", databasePath)), "images");
}

export function isLocalImage(value: string): boolean {
    return LOCAL_IMAGE_PATTERN.test(value);
}

export function localImagePath(reference: string): string {
    const match = reference.match(LOCAL_IMAGE_PATTERN);
    if (!match) throw new Error("INVALID_LOCAL_IMAGE");
    // 图片目录在运行时由环境变量决定；告诉 Turbopack 不要据此把整个项目追踪进 standalone
    return path.join(/*turbopackIgnore: true*/ imageStorageDirectory(), match[1].slice(0, 2), `${match[1]}.${match[2]}`);
}

function digest(bytes: Buffer): string {
    return createHash("sha256").update(bytes).digest("hex");
}

/** 先原子落盘再写数据库；相同内容共用文件，失败事务留下的文件由离线清理命令处理。 */
export async function storeImage(value: string): Promise<string> {
    if (value.startsWith("local-image:")) {
        await readStoredImage(value);
        return value;
    }
    const match = value.match(DATA_IMAGE_PATTERN);
    if (!match) return value;
    const bytes = Buffer.from(match[2], "base64");
    if (!bytes.length) throw new Error("INVALID_IMAGE_DATA");
    const extension = match[1] === "image/jpeg" || match[1] === "image/jpg" ? "jpg" : match[1].slice(6);
    const reference = `local-image:${digest(bytes)}.${extension}`;
    const filename = localImagePath(reference);
    await mkdir(path.dirname(filename), { recursive: true });
    // 已有文件也校验内容，避免把损坏的文件引用写入数据库。
    try {
        await readStoredImage(reference);
        return reference;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const temporary = `${filename}.${randomUUID()}.tmp`;
    try {
        await writeFile(temporary, bytes, { flag: "wx", mode: 0o600 });
        await rename(temporary, filename);
    } finally {
        await rm(temporary, { force: true });
    }
    return reference;
}

/** 仅在调用方已确认用户拥有题目、任务或记录后读取。 */
export async function readStoredImage(value: string): Promise<{ bytes: Buffer; mimeType: string } | null> {
    if (value.startsWith("local-image:")) {
        const filename = localImagePath(value);
        const bytes = await readFile(/*turbopackIgnore: true*/ filename);
        const match = value.match(LOCAL_IMAGE_PATTERN)!;
        if (digest(bytes) !== match[1]) throw new Error("IMAGE_CHECKSUM_MISMATCH");
        return { bytes, mimeType: `image/${match[2] === "jpg" ? "jpeg" : match[2]}` };
    }
    const match = value.match(DATA_IMAGE_PATTERN);
    return match ? { bytes: Buffer.from(match[2], "base64"), mimeType: match[1] } : null;
}

/** AI 输入、草稿详情和可移植备份仍使用 data URL；普通原图接口直接返回二进制。 */
export async function imageDataUrl(value: string): Promise<string> {
    if (!value.startsWith("local-image:")) return value;
    const image = await readStoredImage(value);
    if (!image) throw new Error("INVALID_LOCAL_IMAGE");
    return `data:${image.mimeType};base64,${image.bytes.toString("base64")}`;
}

export interface ImageFieldContext {
    recordId?: string;
    field: string;
}

export type ImageTransform = (image: string, context: ImageFieldContext) => Promise<string>;

/** 只处理约定的图片字段，不改题干、笔记等普通文本；日期对象保持原样。 */
export async function mapImageFields<T>(value: T, transform: ImageTransform, recordId?: string): Promise<T> {
    if (Array.isArray(value)) {
        const result = [];
        for (const entry of value) result.push(await mapImageFields(entry, transform, recordId));
        return result as T;
    }
    if (!value || typeof value !== "object" || value instanceof Date) return value;
    const result: Record<string, unknown> = {};
    const id = (value as Record<string, unknown>).id;
    if (typeof id === "string") recordId = id;
    for (const [key, entry] of Object.entries(value)) {
        if (IMAGE_FIELDS.has(key) && typeof entry === "string") result[key] = await transform(entry, { recordId, field: key });
        else if ((key === "pageImages" || key === "gradingImages") && typeof entry === "string") result[key] = await mapPageImages(entry, transform);
        else if ((key === "draft" || key === "pageLocations" || key === "coachStudy") && typeof entry === "string") result[key] = await mapDraftImages(entry, transform, recordId);
        else result[key] = await mapImageFields(entry, transform, recordId);
    }
    return result as T;
}

export async function mapDraftImages(raw: string, transform: ImageTransform, recordId?: string): Promise<string> {
    let draft: unknown;
    try { draft = JSON.parse(raw); } catch { return raw; }
    return JSON.stringify(await mapImageFields(draft, transform, recordId));
}

/** 备份和公开保存接口不能接收本机引用，否则可能借此关联其他用户的图片。 */
export async function portableImage(value: string): Promise<string> {
    if (value.startsWith("local-image:")) throw new Error("LOCAL_IMAGE_REFERENCE_NOT_PORTABLE");
    return value;
}

/** 整页照片以 JSON 字符串保存，备份与维护共用遍历逻辑。 */
export async function mapPageImages(raw: string, transform: ImageTransform): Promise<string> {
    const pages: unknown = JSON.parse(raw);
    if (!Array.isArray(pages) || pages.some(page => typeof page !== "string")) throw new Error("INVALID_PAGE_IMAGES");
    const result: string[] = [];
    for (const page of pages) result.push(await transform(page, { field: "pageImages" }));
    return JSON.stringify(result);
}
