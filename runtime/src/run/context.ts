import { homedir } from "node:os"
import { Duration, Effect, FileSystem, Path } from "effect"
import type { Plan } from "../plan/schema.ts"
import { agentEnvironment } from "./agent.ts"
import { stateDirectory, writeMarker } from "./clean.ts"
import type { RunContext } from "./execute.ts"
import { repositoryRoot } from "./git.ts"

// Where a run keeps its work and what agents may not read. The state root
// sits outside the repository and the system temp directory, which every
// sandboxed process may write.

const SECRETS = [".ssh", ".config/gh", ".aws", ".azure", ".config/gcloud", ".docker", ".kube", ".gnupg", ".npmrc", ".netrc", ".git-credentials", ".pypirc"]

// src/run -> the jimmy plugin root, loaded with --plugin-dir.
const PLUGIN_DIR = new URL("../../..", import.meta.url).pathname

export const runContext = (input: {
  readonly plan: Plan
  readonly planPath: string
  readonly planDir: string
  readonly spec: string
  readonly ledgerPath: string
  readonly allowDomains: ReadonlyArray<string>
  readonly budgetUsd: number
  readonly runBudgetUsd: number
  readonly checkTimeoutSeconds: number
  readonly ciOptional: boolean
}) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const home = homedir()
    const stateRoot = path.join(stateDirectory(path), input.plan.id)
    yield* fs.makeDirectory(stateRoot, { recursive: true })
    const repo = yield* repositoryRoot(path.resolve(input.planDir))
    yield* writeMarker(stateRoot, { planPath: path.resolve(input.planPath), repo })
    return {
      plan: input.plan,
      planPath: input.planPath,
      spec: input.spec,
      repo,
      stateRoot,
      ledgerPath: path.resolve(input.ledgerPath),
      ciOptional: input.ciOptional,
      runBudgetUsd: input.runBudgetUsd,
      environment: {
        claude: "claude",
        pluginDir: path.resolve(PLUGIN_DIR),
        allowDomains: input.allowDomains,
        budgetUsd: input.budgetUsd,
        agentTimeout: Duration.hours(1),
        checkTimeout: Duration.seconds(input.checkTimeoutSeconds),
        deniedReads: [...SECRETS.map((secret) => path.join(home, secret)), path.resolve(input.ledgerPath), path.join(stateRoot, "runs")],
        env: agentEnvironment(process.env)
      }
    } satisfies RunContext
  })
