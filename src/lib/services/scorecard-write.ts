import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { ScorecardServiceError } from "./scorecard-errors";

const context = new AsyncLocalStorage<Prisma.TransactionClient>();

export function scorecardDatabase(): Prisma.TransactionClient {
  return context.getStore() ?? prisma;
}

/** Serialize structural and plan writes with review transitions on the same row. */
export async function lockScorecard(client: Prisma.TransactionClient, id: string) {
  const result = await client.scorecard.updateMany({
    where: { id },
    data: { updatedAt: new Date() },
  });
  if (!result.count) throw new ScorecardServiceError("Scorecard not found.", "NOT_FOUND");
}

export async function withScorecardWrite<T>(work: () => Promise<T>): Promise<T> {
  if (context.getStore()) return work();
  try {
    return await prisma.$transaction(
      (tx) => context.run(tx, work),
      { timeout: 30000 },
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ScorecardServiceError("A record with these details already exists. Reload the page.", "CONFLICT");
    }
    throw error;
  }
}
