import { randomUUID } from "node:crypto";
import { describeExerciseRepositoryContract } from "./repository.contract";
import { makeFakeExerciseDeps } from "./testing/fake";

describeExerciseRepositoryContract("in-memory fake", async () => {
  const fake = makeFakeExerciseDeps();
  const bench = fake.addPreset("Bench Press", "Chest");
  return {
    deps: fake,
    newUser: async () => randomUUID(),
    preset: async () => ({ id: bench.id, name: bench.name, muscle_group: bench.muscle_group }),
  };
});
