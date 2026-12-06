# Class diagram: domain model + slice "บันทึก workout"

โค้ดนี้ **ไม่มี class** (นอกจาก error class ไม่กี่ตัว) — เป็น TypeScript แบบ function + type ดังนั้น "class" ในแผนภาพด้านล่างคือ:

- **type** (domain type ใน `model.ts`, ตาราง) → class ที่มี field
- **port** (`ports.ts`) → `<<interface>>`; **use case** / **adapter** / **action** → class ที่มี stereotype และ method = function ที่ export

วาดจากโค้ด ณ 2026-12-06 หลัง refactor เสร็จ ภาพรวมการ import ระหว่างชั้นและโมดูลอยู่ใน [`architecture.md`](architecture.md), เหตุผลอยู่ใน [`adr/0002-layered-architecture.md`](adr/0002-layered-architecture.md)

## 1. Domain model (ตาราง + value object)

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

- ทุกตารางมี `user_id` (ไม่ได้วาดซ้ำทุก class) — isolation ทำใน adapter (`prisma-adapter.ts` scope ทุก method ด้วย `userId`) และ `repository.contract.ts` พิสูจน์
- แผนภาพนี้คือ shape ของตาราง; โค้ดไม่ใช้ row type ของ Prisma นอก adapter — แต่ละโดเมนนิยาม type ของตัวเองใน `model.ts` (`WorkoutSession`, `SetEntry`, `Routine`, `BodyScan`, …) ซึ่งคง shape snake_case แบบ wire ที่ UI ใช้ และ adapter map row → type (เช่น `weight_kg` จาก `Decimal` เป็น `number`)
- value object (`RepRange`, `PrRecord`, `NextTarget`, `WeightStep`) เป็น type ล้วนใน pure module

## 2. Slice "บันทึก workout" (sessions)

```mermaid
classDiagram
  direction TB
  namespace Presentation {
    class LogPage {
      <<server component: /log/[sessionId]>>
    }
    class LoggingClient {
      <<client component>>
      useMutation + optimistic rows
    }
    class SessionsActions {
      <<server action>>
      +logSet(input)
      +addExerciseToSession(sessionId, exerciseId)
      +finishSession(sessionId)
    }
  }
  namespace Application {
    class SessionUseCases {
      <<use cases>>
      +getLoggingView(deps, userId, sessionId)
      +logSet(deps, userId, cmd) LoggedSet
      +addExerciseWithContext(deps, userId, sessionId, exerciseId)
      +finishSession(deps, userId, sessionId)
    }
    class SetRepository {
      <<interface>>
      +exerciseOfSessionExercise(userId, id)
      +maxSetNumber(userId, id)
      +insert(userId, entry) SetEntry
    }
    class TrainingHistory {
      <<interface>>
      +priorPr(userId, exerciseId) PrRecord
      +recentSessionSets(userId, ids, excludeId)
      +sessionPrs(userId, sessionId)
    }
    class SessionRepository {
      <<interface>>
      +exerciseSetCounts(userId, sessionId)
      +complete(userId, sessionId, at)
    }
    class Clock {
      <<interface>>
      +now() Date
    }
  }
  namespace Domain {
    class SessionModel {
      <<pure: lib/sessions/model.ts>>
      +nextSetNumber(max) int
      +assertCanFinish(setCounts)
      +isPrSet(values, prior) boolean
    }
    class Progression {
      <<pure: lib/insights/progression.ts>>
      +nextTarget(recent, range, step) NextTarget
    }
  }
  namespace Infrastructure {
    class SessionsPrismaAdapter {
      <<adapter: lib/sessions/prisma-adapter.ts>>
      +makeSessionDeps(db) SessionDeps
    }
    class Composition {
      <<lib/composition.ts>>
      +deps.sessions
    }
  }

  LoggingClient --> SessionsActions
  LogPage --> SessionUseCases : getLoggingView(deps.sessions)
  SessionsActions --> SessionUseCases : zod-parsed command
  SessionsActions --> Composition
  LogPage --> Composition
  SessionUseCases --> SetRepository
  SessionUseCases --> TrainingHistory
  SessionUseCases --> SessionRepository
  SessionUseCases --> Clock
  SessionUseCases --> SessionModel
  SessionUseCases --> Progression : via logging-view.ts
  SessionsPrismaAdapter ..|> SetRepository
  SessionsPrismaAdapter ..|> TrainingHistory
  SessionsPrismaAdapter ..|> SessionRepository
  Composition --> SessionsPrismaAdapter
```

- **Dependency rule:** ลูกศรชี้เข้าด้านในเสมอ — Domain ไม่รู้จัก Prisma/Next, use case รู้จักแค่ port (`SessionDeps`, ใช้ `Pick<SessionDeps, …>` เฉพาะที่ต้องการ), Prisma อยู่ใน adapter และ `lib/composition.ts` — `eslint.config.mjs` บังคับเป็น error
- กฎของ session เป็นฟังก์ชันล้วนใน `model.ts` (ต้องมี set อย่างน้อย 1 ตัวก่อน finish, `max(set_number)+1`, PR = หนักกว่าหรือ reps มากกว่าที่น้ำหนักเดิม) — test แบบไม่มี DB ด้วย `testing/fake.ts`
- port ที่เป็นของโดเมนอื่น (`ExerciseCatalog`, `RoutineTemplates`, `WeightStepReader`) adapter ของ sessions implement โดยเรียก use case ของ exercises/routines; port อ่านอย่างเดียว (`LoggingReader`, `SessionReadModel`) คืน view shape ตรงๆ
- ทุกโดเมนตามรูปแบบเดียวกัน: `model.ts` → `ports.ts` + `use-cases.ts` → `prisma-adapter.ts` (+ `testing/fake.ts` และ `repository.contract.ts` เมื่อมีการเขียน) — ข้อยกเว้นและรายละเอียดต่อโดเมนอยู่ใน `CLAUDE.md` หัวข้อ Layering

## 3. ชั้นของ clean architecture → โมดูลจริง

| ชั้น | โมดูล |
|---|---|
| **Entities** (กฎธุรกิจล้วน) | `lib/*/model.ts`, `lib/pr`, `lib/insights/{progression,analysis}`, `lib/routines/rep-range`, `lib/body/{metrics,balance,manual,schema}`, `lib/dashboard/streak`, `lib/sessions/{summary,last-session,logging-view}`, `lib/progress`, `lib/rest-timer`, `lib/date`, `lib/validation` |
| **Use cases** | `lib/*/use-cases.ts` + port ใน `lib/*/ports.ts` |
| **Interface adapters** | `lib/actions/*` (controller: parse → use case), server pages (controller + presenter), `lib/format/*` (presenter), `lib/*/prisma-adapter.ts` (gateway: query + map row) |
| **Frameworks** | Next.js, `lib/db.ts` + `lib/composition.ts` (Prisma), `auth.ts`/`proxy.ts`/`lib/session.ts` (Auth.js), next-intl |

ประวัติการย้ายจาก `lib/<domain>/service.ts` ทีละ phase (และจุดที่ต่างจากแผน) อยู่ใน [`refactor-plan.md`](refactor-plan.md)
