#!/usr/bin/env python3
"""Full autonomous pipeline: ingest → analyze → plan → (optionally) serve."""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
ROOT = SCRIPTS.parent


def run_step(name: str, cmd: list[str]) -> None:
    print(f"\n{'=' * 60}\n  {name}\n{'=' * 60}")
    subprocess.check_call(cmd, cwd=ROOT)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run the full DJyay pipeline (ingest → analyze → plan)"
    )
    parser.add_argument(
        "url",
        nargs="?",
        help="YouTube playlist or video URL",
    )
    parser.add_argument(
        "--test",
        action="store_true",
        help="Use synthetic test tracks instead of YouTube",
    )
    parser.add_argument(
        "--serve",
        action="store_true",
        help="Start the playback UI after planning",
    )
    parser.add_argument(
        "--bpm-only",
        action="store_true",
        help="Order queue by BPM only (ignore key)",
    )
    args = parser.parse_args()

    python = sys.executable

    if args.test:
        run_step("Generate test tracks", [python, str(SCRIPTS / "generate_test_data.py")])
    elif args.url:
        run_step("Ingest playlist", [python, str(SCRIPTS / "ingest.py"), args.url])
    else:
        # If data already exists, just re-analyze and plan
        tracks = ROOT / "data" / "tracks.json"
        if not tracks.exists():
            parser.error("Provide a playlist URL, --test, or existing data/tracks.json")

    run_step("Analyze tracks", [python, str(SCRIPTS / "analyze.py")])

    plan_cmd = [python, str(SCRIPTS / "plan.py")]
    if args.bpm_only:
        plan_cmd.append("--bpm-only")
    run_step("Plan DJ set", plan_cmd)

    print(f"\n{'=' * 60}")
    print("  Set ready — queue saved to data/queue.json")
    print(f"{'=' * 60}")

    if args.serve:
        print("\nStarting playback UI...\n")
        os.execvp("npm", ["npm", "run", "dev"])
    else:
        print("\nStart playback:  npm run dev\n")


if __name__ == "__main__":
    main()
