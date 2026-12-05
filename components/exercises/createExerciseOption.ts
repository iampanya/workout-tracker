import { createCustomExercise } from "@/lib/actions/exercises";
import type { ExerciseOption } from "@/lib/exercises/picker";
import type { MuscleGroup } from "@/lib/validation";

// ExercisePicker's `onCreate`: creates the custom exercise via the server action and returns it
// as a picker option. Shared by the logging screen and the routine editor.
export async function createExerciseOption(input: {
  name: string;
  muscleGroup: MuscleGroup;
}): Promise<ExerciseOption> {
  const exercise = await createCustomExercise(input);
  return { id: exercise.id, name: exercise.name, muscleGroup: exercise.muscle_group };
}
