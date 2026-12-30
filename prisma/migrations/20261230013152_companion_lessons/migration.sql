-- SQLite 可直接追加带常量默认值的列，避免重建已有的用户表。
ALTER TABLE "User" ADD COLUMN "companionEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "CompanionLesson" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" DATETIME,
    CONSTRAINT "CompanionLesson_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "CompanionLesson_userId_dayKey_key" ON "CompanionLesson"("userId", "dayKey");
