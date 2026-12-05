import argparse
import json
import statistics
import subprocess
import sys
from collections import defaultdict
from datetime import datetime


def gh(path):
    return json.loads(subprocess.check_output(["gh", "api", path]))


def seconds(start, end):
    parse = lambda value: datetime.fromisoformat(value.replace("Z", "+00:00"))
    return (parse(end) - parse(start)).total_seconds()


def runs(repo, count, workflow):
    found, page = [], 1
    while len(found) < count:
        batch = gh(f"repos/{repo}/actions/runs?status=completed&per_page=100&page={page}")["workflow_runs"]
        if not batch:
            break
        found += [run for run in batch if run["conclusion"] == "success" and (not workflow or run["name"] == workflow)]
        page += 1
    return found[:count]


def summarize(values):
    return f"n={len(values):3} median={statistics.median(values) / 60:5.1f} min  worst={max(values) / 60:5.1f} min"


def main(argv=None):
    parser = argparse.ArgumentParser(description="Median and worst GitHub Actions times from successful runs")
    parser.add_argument("--repo", required=True)
    parser.add_argument("--runs", type=int, default=200)
    parser.add_argument("--workflow", help="workflow name; adds a per-job and per-step breakdown of its last 5 runs")
    args = parser.parse_args(argv)
    selected = runs(args.repo, args.runs, args.workflow)
    by_workflow = defaultdict(list)
    for run in selected:
        by_workflow[run["name"]].append(seconds(run["run_started_at"], run["updated_at"]))
    for name, values in sorted(by_workflow.items(), key=lambda item: -statistics.median(item[1])):
        print(f"{name[:50]:50} {summarize(values)}")
    if args.workflow:
        steps = defaultdict(list)
        for run in selected[:5]:
            for job in gh(f"repos/{args.repo}/actions/runs/{run['id']}/jobs")["jobs"]:
                if job.get("started_at") and job.get("completed_at"):
                    steps[(job["name"], "")].append(seconds(job["started_at"], job["completed_at"]))
                for step in job.get("steps") or []:
                    if step.get("started_at") and step.get("completed_at"):
                        steps[(job["name"], step["name"])].append(seconds(step["started_at"], step["completed_at"]))
        for (job, step), values in steps.items():
            label = f"{job}" if not step else f"  {step[:70]}"
            print(f"{label:74} {statistics.median(values):6.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
