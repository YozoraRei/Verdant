#!/usr/bin/env python3
"""Root launcher for the Verdant development environment.

Run `python main.py` from the repository root. The launcher keeps each
application's own package manager context while providing one root entry point.
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parent
WEB_DIR = ROOT / "apps" / "web"
WEB_SCRIPTS = {
    "dev": "dev",
    "build": "build",
    "start": "start",
    "lint": "lint",
}


def npm_executable() -> str:
    """Resolve npm on Windows and Unix-like systems."""
    command = "npm.cmd" if sys.platform == "win32" else "npm"
    executable = shutil.which(command)
    if executable is None:
        raise RuntimeError(
            "Không tìm thấy npm. Hãy cài Node.js (kèm npm), sau đó chạy lại."
        )
    return executable


def run_web(script: str) -> int:
    if not WEB_DIR.is_dir():
        raise RuntimeError(f"Không tìm thấy ứng dụng web tại: {WEB_DIR}")

    package_json = WEB_DIR / "package.json"
    if not package_json.is_file():
        raise RuntimeError(f"Không tìm thấy {package_json}")

    npm = npm_executable()
    command = [npm, "run", script]

    print(f"Verdant launcher → apps/web: npm run {script}", flush=True)
    if script in {"dev", "start"}:
        print("Nhấn Ctrl+C để dừng máy chủ.\n", flush=True)

    completed = subprocess.run(command, cwd=WEB_DIR, check=False)
    return completed.returncode


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Chạy các thành phần Verdant từ thư mục gốc."
    )
    parser.add_argument(
        "command",
        nargs="?",
        choices=(*WEB_SCRIPTS.keys(), "install"),
        default="dev",
        help=(
            "dev (mặc định), build, start, lint hoặc install "
            "(cài dependencies cho apps/web)"
        ),
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()

    try:
        if args.command == "install":
            npm = npm_executable()
            print("Đang cài dependencies cho apps/web...", flush=True)
            return subprocess.run(
                [npm, "install"], cwd=WEB_DIR, check=False
            ).returncode

        return run_web(WEB_SCRIPTS[args.command])
    except KeyboardInterrupt:
        print("\nĐã dừng Verdant.", flush=True)
        return 130
    except RuntimeError as error:
        print(f"Lỗi: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
