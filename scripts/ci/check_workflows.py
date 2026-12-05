import argparse
import json
import re
import sys
from pathlib import Path

import yaml

PINNED = re.compile(r"^[^@\s]+@[0-9a-f]{40}$")
RULES = {
    "job-timeout": "every job sets timeout-minutes",
    "pr-concurrency": "pull request workflows cancel superseded runs with concurrency and cancel-in-progress: true",
    "pr-scope": "pull request workflows filter by paths or decide scope in a job named changes",
    "no-edited-trigger": "pull request workflows do not run on edited",
    "pinned-actions": "actions are pinned to a full commit SHA",
    "node-cache": "actions/setup-node sets cache",
}


def triggers(workflow):
    on = workflow.get("on", workflow.get(True))
    if isinstance(on, str):
        return {on: None}
    if isinstance(on, list):
        return {name: None for name in on}
    return on or {}


def steps(workflow):
    for name, job in (workflow.get("jobs") or {}).items():
        for step in job.get("steps") or []:
            yield name, step


def violations(workflow):
    found = set()
    jobs = workflow.get("jobs") or {}
    for job in jobs.values():
        if "uses" not in job and "timeout-minutes" not in job:
            found.add("job-timeout")
    on = triggers(workflow)
    if "pull_request" in on:
        pull_request = on["pull_request"] or {}
        concurrency = workflow.get("concurrency")
        if not isinstance(concurrency, dict) or concurrency.get("cancel-in-progress") is not True:
            found.add("pr-concurrency")
        if not ({"paths", "paths-ignore"} & set(pull_request)) and "changes" not in jobs:
            found.add("pr-scope")
        if "edited" in (pull_request.get("types") or []):
            found.add("no-edited-trigger")
    for _, step in steps(workflow):
        uses = step.get("uses")
        if not uses or uses.startswith("./") or uses.startswith("docker://"):
            continue
        if not PINNED.match(uses):
            found.add("pinned-actions")
        if uses.startswith("actions/setup-node@") and not (step.get("with") or {}).get("cache"):
            found.add("node-cache")
    return found


def check(directory, baseline):
    allowed = {name: set(rules) for name, rules in baseline.items()}
    errors, stale = [], []
    seen = set()
    for path in sorted(Path(directory).glob("*.y*ml")):
        seen.add(path.name)
        found = violations(yaml.safe_load(path.read_text()) or {})
        accepted = allowed.get(path.name, set())
        for rule in sorted(found - accepted):
            errors.append(f"{path.name}: {rule}: {RULES[rule]}")
        for rule in sorted(accepted - found):
            stale.append(f"{path.name}: {rule} now passes; remove it from the baseline")
    for name in sorted(set(allowed) - seen):
        stale.append(f"{name} no longer exists; remove it from the baseline")
    return errors, stale


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--workflows", default=".github/workflows")
    parser.add_argument("--baseline", default="scripts/ci/workflow-baseline.json")
    args = parser.parse_args(argv)
    baseline = json.loads(Path(args.baseline).read_text())
    errors, stale = check(args.workflows, baseline)
    for line in errors + stale:
        print(line)
    if errors or stale:
        print("See docs/ci/README.md for each rule and how to meet it.")
        return 1
    print("Workflows meet the CI rules.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
