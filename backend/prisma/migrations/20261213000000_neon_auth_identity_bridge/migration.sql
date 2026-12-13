-- Gradual Neon Auth bridge. Existing users, roles and ticket relations remain unchanged.
ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL;
ALTER TABLE "User" ADD COLUMN "neonAuthUserId" TEXT;
CREATE UNIQUE INDEX "User_neonAuthUserId_key" ON "User"("neonAuthUserId");
