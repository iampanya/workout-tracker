# Class diagram + แผน refactor สู่ clean architecture

โค้ดนี้ **ไม่มี class** (นอกจาก error class 3 ตัว) — เป็น TypeScript แบบ function + type ดังนั้น "class" ในแผนภาพด้านล่างคือ:

- **type / Prisma model** → class ที่มี field
- **โมดูล** (`lib/sessions/service.ts` ฯลฯ) → class ที่มี stereotype `<<module>>` และ method = function ที่ export

วาดจากโค้ด ณ 2026-12-05 ภาพรวมการ import ระหว่างโมดูลอยู่ใน [`architecture.md`](architecture.md)

## 1. Domain model (ปัจจุบัน = Prisma model)

```mermaid
classDiagram
  direction LR
  class User {
    +id: uuid
    +email: string
  }
  class Profile {
    +username: string
    +referral_code: string
    +referred_by?: uuid
  }
  class Exercise {
    +id: uuid
    +user_id?: uuid
    +name: string
    +muscle_group?: string
    +is_preset: boolean
    +is_archived: boolean
  }
  class ExerciseSetting {
    +weight_step_kg: Decimal
  }
  class Routine {
    +id: uuid
    +name: string
    +notes?: string
  }
  class RoutineExercise {
    +position: int
    +target_sets?: int
    +target_reps_min?: int
    +target_reps_max?: int
  }
  class Session {
    +id: uuid
    +name?: string
    +session_date: Date
    +started_at: DateTime
    +completed_at?: DateTime
    +notes?: string
  }
  class SessionExercise {
    +position: int
    +notes?: string
  }
  class Set {
    +set_number: int
    +weight_kg: Decimal
    +reps: int
    +is_warmup: boolean
  }
  class BodyScan {
    +measured_at: DateTime
    +source: string
    +weight_kg: Decimal
    +body_fat_pct?: Decimal
    +segments?: Json
    +report?: Json
  }
  class BodyGoal {
    +metric: string
    +target: Decimal
    +start_value: Decimal
  }
  class RepRange {
    <<value object>>
    +min: number
    +max: number
  }
  class PrRecord {
    <<value object>>
    +weightKg: number
    +reps: number
  }
  class NextTarget {
    <<value object>>
    +weightKg: number
    +reps: number
    +reason: TargetReason
  }
  class WeightStep {
    <<value object>>
    +kg: number
    +source: custom|history|default
  }

  User "1" -- "1" Profile
  User "1" -- "*" Exercise : custom exercises
  User "1" -- "*" Routine
  User "1" -- "*" Session
  User "1" -- "*" BodyScan
  User "1" -- "*" BodyGoal
  Routine "1" *-- "*" RoutineExercise
  RoutineExercise "*" --> "1" Exercise
  Session "*" --> "0..1" Routine : name snapshotted
  Session "1" *-- "*" SessionExercise
  SessionExercise "1" *-- "*" Set
  SessionExercise "*" --> "1" Exercise
  ExerciseSetting "*" --> "1" Exercise
  RoutineExercise ..> RepRange : toRepRange()
  Set ..> PrRecord : top working set
  ExerciseSetting ..> WeightStep : resolveWeightStep()
```

- ทุกตารางมี `user_id` (ไม่ได้วาดซ้ำทุก class) — isolation ทำใน service layer
- value object (`RepRange`, `PrRecord`, `NextTarget`, `WeightStep`) เป็น type ล้วนที่ไม่ผูก Prisma อยู่แล้ว แต่ entity หลัก **ใช้ type ของ Prisma ตรงๆ** (`Session = sessions`, `Exercise = exercises`, `Routine = routines` ใน `lib/*/service.ts`)

## 2. โครงสร้างปัจจุบัน: slice "บันทึก workout"

```mermaid
classDiagram
  direction TB
  class LogPage {
    <<server component>>
    app/(app)/log/[sessionId]/page.tsx
  }
  class LoggingClient {
    <<client component>>
    useMutation + optimistic rows
  }
  class SessionsActions {
    <<server action>>
    +startSession(input)
    +addExerciseToSession(sessionId, exerciseId)
    +logSet(input)
    +updateSet(input)
    +finishSession(sessionId)
  }
  class SessionsService {
    <<module>>
    +startSessionForUser(db, userId, input)
    +addExerciseToSessionForUser(db, userId, sessionId, exerciseId)
    +logSetForUser(db, userId, input)
    +finishSessionForUser(db, userId, sessionId)
    +getPriorPr(db, userId, exerciseId)
    +getRecentSessionSets(db, userId, ids, excludeId)
    +getSessionPrs(db, userId, sessionId)
  }
  class RoutinesService {
    <<module>>
    +getRoutineWithExercises(db, userId, id)
    +getRoutineTargets(db, userId, routineId)
  }
  class ExerciseSettings {
    <<module>>
    +getWeightSteps(db, userId, ids)
    +setWeightStepForUser(db, userId, exerciseId, input)
  }
  class Progression {
    <<pure>>
    +nextTarget(recent, range, step) NextTarget
    +resolveWeightStep(custom, weights, group) WeightStep
  }
  class Pr {
    <<pure>>
    +isBetterSet(a, b) boolean
    +isNewPr(candidate, prior) boolean
  }
  class Validation {
    <<zod schemas>>
    +logSetSchema
    +startSessionSchema
  }
  class PrismaClient {
    <<framework>>
  }

  LoggingClient --> SessionsActions
  LogPage --> SessionsService
  LogPage --> RoutinesService
  LogPage --> Progression
  LogPage --> ExerciseSettings
  LogPage --> PrismaClient : direct findFirst/findMany
  SessionsActions --> SessionsService
  SessionsActions --> ExerciseSettings
  SessionsActions --> PrismaClient : passes prisma in
  SessionsService --> PrismaClient : ORM + $queryRaw
  SessionsService --> Validation : parse unknown input
  SessionsService --> Pr
  RoutinesService --> PrismaClient
  ExerciseSettings --> PrismaClient
  ExerciseSettings --> Progression
```

### แต่ละโมดูลอยู่ชั้นไหนของ clean architecture ตอนนี้

| ชั้น | โมดูลปัจจุบัน | สถานะ |
|---|---|---|
| **Entities** (กฎธุรกิจล้วน) | `lib/pr`, `lib/insights/{progression,analysis}`, `lib/routines/rep-range`, `lib/body/{metrics,balance,manual}`, `lib/dashboard/streak`, `lib/progress`, `lib/rest-timer`, `lib/date` | ดีแล้ว: pure, มี unit test แต่ **ไม่มี entity type ของตัวเอง** ใช้ row type ของ Prisma |
| **Use cases** | `lib/*/service.ts`, `lib/sessions/history.ts`, `lib/exercises/{progress,settings}.ts`, `lib/insights/service.ts` | ปนกัน: กฎธุรกิจ + query Prisma/`$queryRaw` + parse zod อยู่ในฟังก์ชันเดียว |
| **Interface adapters** | `lib/actions/*` (controller), server pages (controller + presenter), `toSetRow`/`toCompletedSession` (mapper), `lib/validation` (zod), `format*` ใน `lib/sessions/summary` (presenter) | บาง page query Prisma ตรง, action บางตัว orchestrate หลาย use case เอง |
| **Frameworks** | Next.js, `lib/db.ts` (Prisma), `auth.ts`/`proxy.ts` (Auth.js), next-intl | แยกดีแล้ว — `lib/` ไม่ import next-intl/next-auth (ยกเว้น `dashboard/current.ts` ที่ตั้งใจ) |

## 3. เป้าหมาย: slice เดียวกันแบบ clean architecture

```mermaid
classDiagram
  direction TB
  namespace Domain {
    class WorkoutSession {
      <<aggregate root>>
      +id: string
      +userId: string
      +sessionDate: DateOnly
      +completedAt?: Date
      +addExercise(exerciseId) SessionExercise
      +logSet(sessionExerciseId, entry) SetEntry
      +finish(now) void
    }
    class SessionExercise {
      <<entity>>
      +exerciseId: string
      +sets: SetEntry[]
      +nextSetNumber() int
    }
    class SetEntry {
      <<entity>>
      +setNumber: int
      +weightKg: number
      +reps: int
      +isWarmup: boolean
    }
    class ProgressionPolicy {
      <<domain service>>
      +nextTarget(recent, range, step) NextTarget
      +resolveWeightStep(custom, weights, group) WeightStep
    }
  }
  namespace Application {
    class LogSet {
      <<use case>>
      +execute(userId, cmd: LogSetCommand) LogSetResult
    }
    class FinishSession {
      <<use case>>
      +execute(userId, sessionId) void
    }
    class SessionRepository {
      <<interface>>
      +findOwned(userId, sessionId) WorkoutSession
      +save(session) void
    }
    class TrainingHistory {
      <<interface>>
      +priorPr(userId, exerciseId) PrRecord
      +recentTopSets(userId, exerciseIds) LastSession[]
    }
    class Clock {
      <<interface>>
      +today() DateOnly
      +now() Date
    }
  }
  namespace Adapters {
    class PrismaSessionRepository {
      <<adapter>>
    }
    class PrismaTrainingHistory {
      <<adapter: $queryRaw>>
    }
    class BangkokClock {
      <<adapter>>
    }
    class SessionsActionsController {
      <<server action>>
      +logSet(formInput)
      +finishSession(sessionId)
    }
  }

  WorkoutSession "1" *-- "*" SessionExercise
  SessionExercise "1" *-- "*" SetEntry
  LogSet --> SessionRepository
  LogSet --> TrainingHistory
  LogSet ..> WorkoutSession
  FinishSession --> SessionRepository
  FinishSession --> Clock
  PrismaSessionRepository ..|> SessionRepository
  PrismaTrainingHistory ..|> TrainingHistory
  BangkokClock ..|> Clock
  SessionsActionsController --> LogSet : zod-parsed command
  SessionsActionsController --> FinishSession
```

- **Dependency rule:** ลูกศรชี้เข้าด้านในเสมอ — Domain ไม่รู้จัก Prisma/Next, Application รู้จักแค่ interface, Prisma อยู่ใน adapter
- กฎที่ตอนนี้กระจายอยู่ใน `finishSessionForUser` / `logSetForUser` (ต้องมี set อย่างน้อย 1 ตัว, exercise ที่ไม่มี set ห้าม finish, `max(set_number)+1`) ย้ายเข้าไปเป็น method ของ `WorkoutSession` แล้ว test แบบไม่ต้องมี DB ได้
- ไม่จำเป็นต้องเป็น `class` จริง — port เป็น `type SessionRepository = { ... }` และ use case เป็นฟังก์ชัน `logSet(deps, userId, cmd)` ก็ได้ ซึ่งเข้ากับสไตล์ปัจจุบันกว่า

## 4. ช่องว่างที่ต้องปิด (เรียงจากคุ้มสุด)

1. **Page ที่ query Prisma ตรง** — `app/(app)/log/[sessionId]/page.tsx` (`prisma.sessions.findFirst`, `prisma.session_exercises.findMany`) และ `app/(app)/exercises/[exerciseId]/page.tsx` (`prisma.exercises.findFirst`) ย้ายเข้า service/use case ก่อน เพราะข้ามชั้นและข้าม isolation test
2. **Controller orchestrate เอง** — `addExerciseToSession` ใน `lib/actions/sessions.ts` เรียก 4 ฟังก์ชัน (`addExerciseToSessionForUser`, `getPriorPr`, `getRecentSessionSets`, `getWeightSteps`) แล้วประกอบผลเอง → ควรเป็น use case เดียว
3. **Entity = Prisma row** — `Session = sessions`, `Exercise = exercises`, `Routine = routines`, `SetRow = Omit<sets, …>`; `lib/sessions/serialize.ts` import type `sessions` ตรง → นิยาม domain type เองแล้ว map ใน adapter (ทำทีละ aggregate เริ่มที่ session)
4. **Use case ผูก `PrismaClient`** — ทุก service รับ `db: PrismaClient` และ 7 โมดูลใช้ `$queryRaw` (`body/service`, `dashboard/service`, `exercises/{service,settings,progress}`, `sessions/service`, `backup/service`) → แยก query ออกเป็น repository/reader ตาม interface ข้างบน
5. **Presenter อยู่ใน `lib/`** — `formatSessionDate`, `formatRelativeDate`, `formatMonthHeading`, `formatAxisDate` ใน `lib/sessions/summary.ts` รับ `locale` → ย้ายไปชั้น presentation (เช่น `lib/format/` หรือข้าง page)
6. **Validation อยู่ใน use case** — service รับ `input: unknown` แล้ว parse zod เอง → ให้ controller parse เป็น command ที่มี type แล้วค่อยส่งเข้า use case (คง zod schema ไว้ที่ `lib/validation`)
7. **Coupling ฝั่ง UI** — route import ข้ามกัน (`routines` ↔ `log`, `dashboard` → `body`) และ `components/ui/ExercisePicker` เรียก `createCustomExercise` เอง → ย้ายของที่ใช้ร่วมไป `components/`, ส่ง action เข้า picker เป็น prop

**ข้อควรระวัง:** test:db ตอนนี้ test service กับ Postgres จริง (รวม isolation test) — ถ้าแยก repository ออก ต้องคง isolation test ไว้ที่ชั้น adapter ไม่อย่างนั้นการลืม `where user_id` จะไม่มีอะไรจับได้
