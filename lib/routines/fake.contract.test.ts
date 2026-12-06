import { randomUUID } from "node:crypto";
import { describeRoutineRepositoryContract } from "./repository.contract";
import { makeFakeRoutineDeps } from "./testing/fake";

describeRoutineRepositoryContract("in-memory fake", async () => {
  const fake = makeFakeRoutineDeps();
  return {
    deps: fake,
    newUser: async () => randomUUID(),
    newExercise: async (userId) => {
      const id = fake.addExercise({ userId });
      return { id, name: fake.state.catalog.get(id)!.name };
    },
    peekEntry: async (id) => {
      const e = fake.state.entries.find((row) => row.id === id);
      return e
        ? {
            position: e.position,
            target_sets: e.target_sets,
            target_reps_min: e.target_reps_min,
            target_reps_max: e.target_reps_max,
          }
        : null;
    },
  };
});
