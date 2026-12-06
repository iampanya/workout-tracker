import { randomUUID } from "node:crypto";
import { describeBodyRepositoryContract } from "./repository.contract";
import { makeFakeBodyDeps } from "./testing/fake";

describeBodyRepositoryContract("in-memory fake", async () => ({
  deps: makeFakeBodyDeps(),
  newUser: async () => randomUUID(),
}));
