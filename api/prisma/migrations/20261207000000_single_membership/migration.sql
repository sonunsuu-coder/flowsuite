-- This project supports one organization per user. Enforce that invariant at
-- the database level so session resolution can never pick an arbitrary org.
DROP INDEX "Membership_userId_orgId_key";
CREATE UNIQUE INDEX "Membership_userId_key" ON "Membership"("userId");
