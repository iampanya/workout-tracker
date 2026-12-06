import { randomUUID } from "node:crypto";
import { describeSessionRepositoryContract } from "./repository.contract";
import { makeFakeSessionDeps } from "./testing/fake";

describeSessionRepositoryContract("in-memory fake", async () => {
  const fake = makeFakeSessionDeps();
  return {
    deps: fake,
    newUser: async () => randomUUID(),
    newExercise: async (userId) => fake.addExercise({ userId }),
    peekSession: async (id) => {
      const s = fake.state.sessions.find((row) => row.id === id);
      return s ? { completed_at: s.completed_at, notes: s.notes } : null;
    },
    peekSet: async (id) => {
      const s = fake.state.sets.find((row) => row.id === id);
      return s ? { weight_kg: s.weight_kg, reps: s.reps, is_warmup: s.is_warmup } : null;
    },
  };
});
