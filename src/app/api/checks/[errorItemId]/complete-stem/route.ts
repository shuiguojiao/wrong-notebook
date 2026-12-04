import { NextResponse } from "next/server";
import { z } from "zod";
import { getAIService } from "@/lib/ai";
import { parseErrorCode } from "@/lib/ai/error-classification";
import { consumeAiQuota } from "@/lib/ai-quota";
import { withUser } from "@/lib/api-handler";
import { badRequest, createErrorResponse, notFound } from "@/lib/api-errors";
import { serializeWrite } from "@/lib/db-write-queue";
import { readStoredImage } from "@/lib/image-storage";
import { prisma } from "@/lib/prisma";
import { withRecoverableResponse } from "@/lib/recoverable-response";

const schema = z.object({ language: z.enum(["zh", "en"]), expectedUpdatedAt: z.iso.datetime() }).strict();

/** 生成建议不写入题目；采用时仍需核对版本并显式确认。 */
export const POST = withRecoverableResponse(withUser<{ params: Promise<{ errorItemId: string }> }>(async (req, { user, params }) => {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return badRequest("CHECK_INVALID_ACTION");
    const { errorItemId: id } = await params;
    if (!z.string().min(1).max(100).safeParse(id).success) return badRequest("CHECK_INVALID_IDS");
    const item = await prisma.errorItem.findFirst({ where: { id, userId: user.id }, include: {
        subject: { select: { name: true } },
        questionRegions: { where: { page: { userId: user.id } }, orderBy: { order: "asc" }, include: { page: true } },
    } });
    if (!item) return notFound("Item not found");
    if (item.updatedAt.toISOString() !== parsed.data.expectedUpdatedAt) return createErrorResponse("CHECK_CONFLICT", 409);
    const page = item.questionRegions[0]?.page;
    const image = await readStoredImage(page?.imageUrl || item.originalImageUrl || "");
    if (!image) return badRequest("CHECK_SOURCE_REQUIRED");
    const limited = await serializeWrite(() => consumeAiQuota(user, "analyze"));
    if (limited) return limited;
    try {
        const result = await getAIService().completeQuestionStem({
            image: { base64: image.bytes.toString("base64"), mimeType: image.mimeType },
            regions: page ? item.questionRegions.filter(region => region.pageId === page.id).map(({ x, y, width, height }) => ({ x, y, width, height })) : undefined,
            questionText: item.questionText ?? "", subject: item.subject?.name, language: parsed.data.language,
        });
        return NextResponse.json({ ...result, currentText: item.questionText ?? "", expectedUpdatedAt: item.updatedAt.toISOString() }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        const code = parseErrorCode(error);
        return createErrorResponse(code, code === "AI_MONTHLY_TOKEN_LIMIT_EXCEEDED" ? 429 : 500);
    }
}));
