import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { sha256 } from '../../utils/crypto';

export interface AuditInput {
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  details?: Prisma.InputJsonValue;
  ipAddress?: string | null;
  userAgent?: string | null;
}

const GENESIS_HASH = 'GENESIS_BD_PLATFORM_AUDIT_CHAIN_00000000000000000000000000000000';

export async function logAuditEvent(input: AuditInput): Promise<void> {
  const maxRetries = 5;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      await prisma.$transaction(
        async (tx) => {
          const lastLog = await tx.auditLog.findFirst({
            orderBy: { sequenceNumber: 'desc' },
            select: { currentHash: true },
          });

          const prevHash = lastLog ? lastLog.currentHash : GENESIS_HASH;
          const timestamp = new Date().toISOString();

          const payloadToHash = JSON.stringify({
            prevHash,
            actorId: input.actorId ?? null,
            actorRole: input.actorRole ?? null,
            action: input.action,
            targetType: input.targetType,
            targetId: input.targetId ?? null,
            details: input.details ?? null,
            ipAddress: input.ipAddress ?? null,
            timestamp,
          });

          const currentHash = sha256(payloadToHash);

          await tx.auditLog.create({
            data: {
              actorId: input.actorId ?? null,
              actorRole: input.actorRole ?? null,
              action: input.action,
              targetType: input.targetType,
              targetId: input.targetId ?? null,
              details: input.details,
              ipAddress: input.ipAddress ?? null,
              userAgent: input.userAgent ?? null,
              prevHash,
              currentHash,
              createdAt: new Date(timestamp),
            },
          });
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        }
      );
      return;
    } catch (error: unknown) {
      // কনকারেন্ট ট্রানজেকশন কনফ্লিক্ট (P2034) হলে রিট্রাই করবে
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2034' &&
        attempt < maxRetries - 1
      ) {
        continue;
      }
      console.error('Audit log error:', error);
      throw error;
    }
  }
}

// সুপার অ্যাডমিনের জন্য অডিট লগের অখণ্ডতা যাচাইয়ের ফাংশন
export async function verifyAuditChainIntegrity(): Promise<{
  valid: boolean;
  totalChecked: number;
  brokenAtSequence?: number;
}> {
  const logs = await prisma.auditLog.findMany({
    orderBy: { sequenceNumber: 'asc' },
  });

  let expectedPrevHash = GENESIS_HASH;

  for (const log of logs) {
    if (log.prevHash !== expectedPrevHash) {
      return { valid: false, totalChecked: logs.length, brokenAtSequence: log.sequenceNumber };
    }

    const recomputedHash = sha256(
      JSON.stringify({
        prevHash: log.prevHash,
        actorId: log.actorId,
        actorRole: log.actorRole,
        action: log.action,
        targetType: log.targetType,
        targetId: log.targetId,
        details: log.details,
        ipAddress: log.ipAddress,
        timestamp: log.createdAt.toISOString(),
      })
    );

    if (recomputedHash !== log.currentHash) {
      return { valid: false, totalChecked: logs.length, brokenAtSequence: log.sequenceNumber };
    }

    expectedPrevHash = log.currentHash;
  }

  return { valid: true, totalChecked: logs.length };
}