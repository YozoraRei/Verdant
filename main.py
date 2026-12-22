#!/usr/bin/env python3
"""Root launcher for the complete VERDANT application."""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB_DIR = ROOT / "apps" / "web"
BACKEND_DIR = ROOT / "backend"
BACKEND_VENV_DIR = BACKEND_DIR / ".venv"
BACKEND_VENV_PYTHON = BACKEND_VENV_DIR / (
    "Scripts/python.exe" if sys.platform == "win32" else "bin/python"
)
BACKEND_REQUIREMENTS = BACKEND_DIR / "requirements.txt"
DEV_API_HOST = "0.0.0.0"
PRODUCTION_API_HOST = "127.0.0.1"
API_PORT = 8000
FUNNEL_TARGET = "http://127.0.0.1:8000"


def package_manager() -> str:
    command = "pnpm.cmd" if sys.platform == "win32" else "pnpm"
    executable = shutil.which(command)
    if executable is None:
        raise RuntimeError("Không tìm thấy pnpm. Cài Node.js 22+ và pnpm, sau đó chạy lại.")
    return executable


def ensure_backend_environment() -> str:
    """Create the backend venv if needed and install all declared dependencies."""
    if not BACKEND_REQUIREMENTS.is_file():
        raise RuntimeError(f"Không tìm thấy file dependency: {BACKEND_REQUIREMENTS}")

    if not BACKEND_VENV_PYTHON.is_file():
        print("Chưa có Backend virtual environment. Đang tạo backend/.venv...", flush=True)
        create_result = subprocess.run(
            [sys.executable, "-m", "venv", str(BACKEND_VENV_DIR)],
            cwd=ROOT,
            check=False,
        )
        if create_result.returncode != 0 or not BACKEND_VENV_PYTHON.is_file():
            raise RuntimeError("Không thể tạo backend/.venv. Hãy kiểm tra cài đặt Python.")

    python = str(BACKEND_VENV_PYTHON)
    print("Đang kiểm tra và đồng bộ Backend dependencies...", flush=True)
    install_result = subprocess.run(
        [python, "-m", "pip", "install", "-r", str(BACKEND_REQUIREMENTS)],
        cwd=ROOT,
        check=False,
    )
    if install_result.returncode != 0:
        raise RuntimeError(
            "Không thể cài Backend dependencies. Kiểm tra kết nối mạng và backend/requirements.txt."
        )
    return python


def stop_process(process: subprocess.Popen[bytes]) -> None:
    if process.poll() is not None:
        return
    if sys.platform == "win32":
        # pnpm.cmd and reloaders can spawn child processes; stop the whole tree.
        subprocess.run(
            ["taskkill", "/PID", str(process.pid), "/T", "/F"],
            check=False,
            capture_output=True,
        )
    else:
        process.terminate()
    try:
        process.wait(timeout=8)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()


def run_single(command: str) -> int:
    if not (ROOT / "pnpm-workspace.yaml").is_file():
        raise RuntimeError("Không tìm thấy pnpm-workspace.yaml tại thư mục gốc.")
    pnpm = package_manager()
    scripts = {
        "install": [pnpm, "install"],
        "build": [pnpm, "build"],
        "preview": [pnpm, "preview"],
        "typecheck": [pnpm, "typecheck"],
        "lint": [pnpm, "lint"],
    }
    print(f"Verdant → {' '.join(scripts[command])}", flush=True)
    return subprocess.run(scripts[command], cwd=ROOT, check=False).returncode


def run_development() -> int:
    pnpm = package_manager()
    python = ensure_backend_environment()
    commands = [
        ("VERDANT API", [python, "-m", "uvicorn", "app.main:app", "--app-dir", str(BACKEND_DIR), "--host", DEV_API_HOST, "--port", str(API_PORT)]),
        ("VERDANT Web", [pnpm, "dev"]),
    ]
    return run_managed_processes(commands)


def run_production(enable_funnel: bool) -> int:
    if not (ROOT / "pnpm-workspace.yaml").is_file():
        raise RuntimeError("Không tìm thấy pnpm-workspace.yaml tại thư mục gốc.")

    pnpm = package_manager()
    print("Đang build Frontend VERDANT...", flush=True)
    build_result = subprocess.run([pnpm, "build"], cwd=ROOT, check=False)
    if build_result.returncode != 0:
        return build_result.returncode

    python = ensure_backend_environment()
    commands = [
        ("VERDANT API + Web", [python, "-m", "uvicorn", "app.main:app", "--app-dir", str(BACKEND_DIR), "--host", PRODUCTION_API_HOST, "--port", str(API_PORT)]),
    ]

    tailscale = shutil.which("tailscale.exe" if sys.platform == "win32" else "tailscale")
    if enable_funnel:
        if tailscale is None:
            raise RuntimeError("Không tìm thấy Tailscale CLI. Cài/khởi động Tailscale hoặc chạy: py main.py start --no-funnel")
        # Take ownership of this Funnel while the launcher is running, rather than leaving --bg config behind.
        subprocess.run([tailscale, "funnel", "off"], cwd=ROOT, check=False, capture_output=True)
        commands.append(("Tailscale Funnel", [tailscale, "funnel", FUNNEL_TARGET]))

    print("Frontend và Backend sẽ được phục vụ chung tại http://127.0.0.1:8000", flush=True)
    if enable_funnel:
        print("Tailscale Funnel sẽ chạy cùng vòng đời main.py.", flush=True)
    return run_managed_processes(commands, tailscale if enable_funnel else None)


def run_managed_processes(
    commands: list[tuple[str, list[str]]],
    tailscale_executable: str | None = None,
) -> int:
    processes: list[tuple[str, subprocess.Popen[bytes]]] = []
    result = 0
    try:
        for label, command in commands:
            print(f"Đang khởi chạy {label}...", flush=True)
            process = subprocess.Popen(command, cwd=ROOT)
            processes.append((label, process))
            time.sleep(1)
            if process.poll() is not None:
                raise RuntimeError(f"{label} thoát ngay khi khởi chạy (mã {process.returncode}).")

        print("\nVERDANT đang chạy. Nhấn Ctrl+C để dừng toàn bộ.\n", flush=True)
        while True:
            for label, process in processes:
                code = process.poll()
                if code is not None:
                    print(f"{label} đã dừng (mã {code}); đang dừng các dịch vụ còn lại.", flush=True)
                    result = code
                    return result
            time.sleep(0.5)
    except KeyboardInterrupt:
        print("\nĐang dừng VERDANT...", flush=True)
        return 130
    finally:
        for _, process in reversed(processes):
            stop_process(process)
        if tailscale_executable is not None:
            subprocess.run(
                [tailscale_executable, "funnel", "off"],
                cwd=ROOT,
                check=False,
                capture_output=True,
            )
        print("Đã dừng các tiến trình do main.py khởi chạy.", flush=True)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Khởi chạy và quản lý VERDANT từ thư mục gốc.")
    parser.add_argument(
        "command",
        nargs="?",
        choices=("dev", "install", "build", "start", "preview", "typecheck", "lint"),
        default="dev",
    )
    parser.add_argument(
        "--no-funnel",
        action="store_true",
        help="Chạy bản production nội bộ mà không bật Tailscale Funnel (chỉ dùng với start).",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    try:
        if args.command == "dev":
            return run_development()
        if args.command == "start":
            return run_production(enable_funnel=not args.no_funnel)
        if args.no_funnel:
            raise RuntimeError("--no-funnel chỉ áp dụng cho lệnh start.")
        return run_single(args.command)
    except KeyboardInterrupt:
        print("\nĐã dừng VERDANT.", flush=True)
        return 130
    except RuntimeError as error:
        print(f"Lỗi: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
