import { z } from "zod";

export const EXTRAS_DIRECTORY = "extras";

export const imageReferenceSchema = z.string().regex(/^local-image:[a-f0-9]{64}\.(jpg|png|webp|gif)$/);
export const manifestSchema = z.object({
    version: z.literal(1),
    createdAt: z.iso.datetime(),
    appVersion: z.string(),
    backupVersion: z.number().int(),
    database: z.object({ file: z.literal("database.sqlite"), size: z.number().nonnegative(), sha256: z.string().regex(/^[a-f0-9]{64}$/) }),
    complete: z.boolean().optional(),
    missingImageReferences: z.array(imageReferenceSchema).default([]),
    corruptImageReferences: z.array(imageReferenceSchema).default([]),
    images: z.array(imageReferenceSchema),
    referencedImages: z.number().int().nonnegative(),
    missingImages: z.number().int().nonnegative(),
    corruptImages: z.number().int().nonnegative(),
    copiedImages: z.number().int().nonnegative(),
    // 附加文件（BACKUP_EXTRA_PATHS）在快照 extras/ 下的名称；旧清单没有这两项
    extras: z.array(z.string()).default([]),
    missingExtras: z.array(z.string()).default([]),
    durationMs: z.number().nonnegative(),
}).transform((manifest) => ({
    ...manifest, complete: manifest.complete ?? (manifest.missingImages === 0 && manifest.corruptImages === 0),
}));
export type BackupManifest = z.infer<typeof manifestSchema>;

export const statusSchema = z.object({
    startedAt: z.iso.datetime().nullable(),
    finishedAt: z.iso.datetime().nullable(),
    lastSuccessAt: z.iso.datetime().nullable(),
    lastCompleteAt: z.iso.datetime().nullable().default(null),
    result: z.enum(["never", "running", "success", "partial", "failed"]),
    errorCode: z.string().nullable(),
    manifest: manifestSchema.nullable(),
});
export type BackupStatus = z.infer<typeof statusSchema>;
export interface BackupSnapshot { name: string; createdAt: string; size: number }
export interface BackupOverview {
    directory: string;
    keep: number;
    enabled: boolean;
    running: boolean;
    stale: boolean;
    status: BackupStatus;
    snapshots: BackupSnapshot[];
}
export function emptyStatus(): BackupStatus {
    return { startedAt: null, finishedAt: null, lastSuccessAt: null, lastCompleteAt: null, result: "never", errorCode: null, manifest: null };
}
