import type { PrismaClient } from "@prisma/client";
import type { Insights } from "./analysis";
import { makeInsightsDeps } from "./prisma-adapter";
import { getInsights as getInsightsUseCase } from "./use-cases";

// Strangler: delegates to the use case until callers move to deps.insights.
export async function getInsights(db: PrismaClient, userId: string, todayStr: string): Promise<Insights> {
  return getInsightsUseCase(makeInsightsDeps(db), userId, todayStr);
}
