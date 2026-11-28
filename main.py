#!/usr/bin/env python3
"""Root launcher for Verdant's Vite + React + Babylon.js web application."""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB_DIR = ROOT / "apps" / "web"


def package_manager() -> str:
    command = "pnpm.cmd" if sys.platform == "win32" else "pnpm"
    executable = shutil.which(command)
    if executable is None:
        raise RuntimeError(
            "Không tìm thấy pnpm. Cài Node.js 22+ và pnpm, sau đó chạy lại."
        )
    return executable


def run(command: str) -> int:
    if not (ROOT / "pnpm-workspace.yaml").is_file():
        raise RuntimeError("Không tìm thấy pnpm-workspace.yaml tại thư mục gốc.")
    pnpm = package_manager()
    scripts = {
        "dev": ["pnpm", "dev"],
        "install": ["pnpm", "install"],
        "build": ["pnpm", "build"],
        "start": ["pnpm", "preview"],
        "preview": ["pnpm", "preview"],
        "typecheck": ["pnpm", "typecheck"],
        "test": ["pnpm", "test"],
        "lint": ["pnpm", "lint"],
    }
    args = scripts[command]
    args[0] = pnpm
    print(f"Verdant launcher → { ' '.join(args) }", flush=True)
    if command in {"dev", "start", "preview"}:
        print("Nhấn Ctrl+C để dừng máy chủ.\n", flush=True)
    return subprocess.run(args, cwd=ROOT, check=False).returncode


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Chạy và kiểm tra Verdant từ thư mục gốc."
    )
    parser.add_argument(
        "command",
        nargs="?",
        choices=("dev", "install", "build", "start", "preview", "typecheck", "test", "lint"),
        default="dev",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    try:
        return run(args.command)
    except KeyboardInterrupt:
        print("\nĐã dừng Verdant.", flush=True)
        return 130
    except RuntimeError as error:
        print(f"Lỗi: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
