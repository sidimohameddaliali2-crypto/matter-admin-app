# CI playbook

Pull request checks should finish in minutes and run only when a change can affect them. Read this before adding or changing anything under `.github/workflows/`, then run the checker:

```sh
python3 scripts/ci/check_workflows.py
```

The `Workflow rules` check runs the same command on every pull request that touches workflows, `scripts/ci/` or this guide.

## Time budgets

A pull request that changes a workflow states its before and after times. Measure with:

```sh
python3 scripts/ci/ci_timings.py --repo sidimohameddaliali2-crypto/matter-admin-app --workflow "Customer Service support checks"
```

| Workflow | Budget, full run | Notes |
| --- | --- | --- |
| Customer Service support checks | 4 min | 3 min 38 s measured on 5 Dec 2026; client build plus browser journeys is the longest path |
| Every other pull request check | 2 min | All measured under 2 min on 5 Dec 2026 |
| Deploy to DigitalOcean | n/a | Push to `main` only; never cancel a deploy in progress |

Set each job's `timeout-minutes` to about twice its normal time, so a hung job fails fast instead of holding a runner for the default six hours.

## Rules the checker enforces

`scripts/ci/check_workflows.py` fails a pull request that adds a new violation. Existing violations are counted per workflow and rule in `scripts/ci/workflow-baseline.json`, one per job, step or trigger. Adding a violation fails, even in a workflow that already has others of the same rule. Fixing one also fails until you lower its count, so the baseline only shrinks.

| Rule | What it requires |
| --- | --- |
| `job-timeout` | Every job sets `timeout-minutes` |
| `pr-concurrency` | A `pull_request` workflow has a `concurrency` group with `cancel-in-progress: true`, so a new push cancels the older run |
| `pr-scope` | A `pull_request` workflow has `paths` or `paths-ignore`, or a job named `changes` that decides which jobs run |
| `no-edited-trigger` | No `edited` in `pull_request` types; it reruns the whole suite when someone edits a title or description |
| `pinned-actions` | Every action is pinned to a full 40-character commit SHA |
| `node-cache` | `actions/setup-node` sets `cache: npm` and `cache-dependency-path` |

Use this concurrency block unchanged:

```yaml
concurrency:
  group: ${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: true
```

Comment lint forbids new code comments, including in workflow YAML. Explain a workflow in this guide or in the pull request, not in the file.

## Patterns to reuse

**Run only what a change can reach.** For a small, self-contained area, a `paths` filter is enough. When tests import shared server code, use a `changes` job with `scripts/ci/affected.mjs`. It follows `import`, `export … from`, `import()`, `require()` and `new URL(…, import.meta.url)` from the test files and reports whether any changed file is reachable. `customer-service-support-checks.yml` shows the full setup. Always include lockfiles, migration folders and the workflow file itself as `--always` prefixes.

**Keep required check names stable.** `.github/rulesets/synthetic-inbox.json` names `support-server` and `support-client` as required checks. When a workflow is split into many jobs, keep the required names as small summary jobs with `if: ${{ !cancelled() }}` that pass only when every job they need passed or was skipped. Use `!cancelled()`, not `always()`: with `always()` the summary job reports a failure whenever a newer push cancels the run.

**Run independent work in parallel.** Give the unit tests, the database journeys and the browser journeys separate jobs. Inside one job, start slow setup in the background. For example, start the databases with `scripts/ci/start-support-databases.sh &` while `npm ci` and the client build run. Do it in a single step, because each step gets its own `GITHUB_ENV` file.

**Split long test runs by measured time, not file count.** Node's `--test-shard=i/n` splits by file. One slow file, such as `customerServiceActions.integration.test.js` at about 110 s, can leave one shard doing most of the work. Look at the per-file times in the log first, and give a slow file its own job.

**Move capacity and load tests off the critical path.** They guard real regressions, so keep them, but run them in their own parallel job, or nightly once they pass 2 minutes.

**Reuse build output.** Cache `client/build` keyed on every file under `client/` except `build/` and `node_modules/`, plus the workflow file. A narrower key, such as `src/` only, reuses a stale build after a Tailwind or PostCSS config change. `GENERATE_SOURCEMAP=false` cuts the test build by about a third.

**Know the cache limits.** A cache saved on a pull request branch is only visible to later runs of that pull request. Caches saved on `main` are visible to every branch. Caches unused for 7 days are deleted, and the repository holds 10 GB in total.

## Runners

This repository is public, so standard `ubuntu-24.04` runners have 4 vCPU and 16 GB, and minutes are free. If it becomes private, runners drop to 2 vCPU and 8 GB and minutes are billed, so re-measure the budgets. Larger runners need a GitHub Team or Enterprise organization.

## Sources

- [GitHub-hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)
- [Dependency caching](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching)
