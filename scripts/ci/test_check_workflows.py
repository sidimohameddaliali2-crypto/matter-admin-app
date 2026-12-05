import tempfile
import textwrap
import unittest
from pathlib import Path

import yaml

from check_workflows import check, violations

SHA = "11bd71901bbe5b1630ceea73d27597364c9af683"
GOOD = f"""
name: Good
on:
  pull_request:
    paths: [server/**]
concurrency:
  group: ${{{{ github.workflow }}}}-${{{{ github.ref }}}}
  cancel-in-progress: true
jobs:
  test:
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@{SHA}
      - uses: actions/setup-node@{SHA}
        with:
          cache: npm
          cache-dependency-path: server/package-lock.json
      - uses: ./local-action
"""


def load(text):
    return yaml.safe_load(textwrap.dedent(text))


class WorkflowRulesTest(unittest.TestCase):
    def test_a_workflow_that_follows_every_rule(self):
        self.assertEqual(violations(load(GOOD)), {})

    def test_each_rule(self):
        cases = {
            "job-timeout": GOOD.replace("    timeout-minutes: 5\n", ""),
            "pr-concurrency": GOOD.replace("  cancel-in-progress: true\n", "  cancel-in-progress: false\n"),
            "pr-scope": GOOD.replace("    paths: [server/**]\n", "    branches: [main]\n"),
            "no-edited-trigger": GOOD.replace("    paths: [server/**]\n", "    paths: [server/**]\n    types: [opened, edited]\n"),
            "pinned-actions": GOOD.replace(f"actions/checkout@{SHA}", "actions/checkout@v4"),
            "node-cache": GOOD.replace("          cache-dependency-path: server/package-lock.json\n", ""),
        }
        for rule, text in cases.items():
            with self.subTest(rule=rule):
                self.assertEqual(violations(load(text)), {rule: 1})

    def test_a_changes_job_counts_as_scope(self):
        text = GOOD.replace("    paths: [server/**]\n", "    types: [opened]\n").replace("jobs:\n", "jobs:\n  changes:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 2\n    steps: []\n")
        self.assertEqual(violations(load(text)), {})

    def test_push_only_workflows_skip_pull_request_rules(self):
        text = GOOD.replace("  pull_request:\n    paths: [server/**]\n", "  push:\n    branches: [main]\n").replace("concurrency:\n  group: ${{ github.workflow }}-${{ github.ref }}\n  cancel-in-progress: true\n", "")
        self.assertEqual(violations(load(text)), {})

    def test_baseline_counts_each_violation(self):
        two_jobs = GOOD.replace("    timeout-minutes: 5\n", "") + "  second:\n    runs-on: ubuntu-24.04\n    steps: []\n"
        self.assertEqual(violations(load(two_jobs)), {"job-timeout": 2})
        with tempfile.TemporaryDirectory() as directory:
            Path(directory, "old.yml").write_text(two_jobs)
            Path(directory, "new.yml").write_text(GOOD.replace(f"actions/checkout@{SHA}", "actions/checkout@v4"))
            Path(directory, "fixed.yml").write_text(GOOD)
            errors, stale = check(directory, {
                "old.yml": {"job-timeout": 1},
                "fixed.yml": {"node-cache": 1},
                "gone.yml": {"job-timeout": 1},
            })
        self.assertEqual(errors, [
            "new.yml: pinned-actions: 1 new: actions are pinned to a full commit SHA",
            "old.yml: job-timeout: 1 new: every job sets timeout-minutes",
        ])
        self.assertEqual(stale, [
            "fixed.yml: node-cache dropped from 1 to 0; lower it in the baseline",
            "gone.yml no longer exists; remove it from the baseline",
        ])


if __name__ == "__main__":
    unittest.main()
