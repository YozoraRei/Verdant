# Kiến trúc

Python (Pyodide, Web Worker) → `CooperativeDroneScheduler` → `python-runtime-controller` → `GameCore` và registry lệnh → `FarmState` (nguồn trạng thái duy nhất).

- `game-core/runtime/`: thực thi và lập lịch.
- `game-core/api/`: định nghĩa lệnh, kiểm tra tham số, animation.
- `game-core/farm/`: mô phỏng, mê cung, bù nhìn, thử thách.
- `adapters/`, `components/`: hiển thị bằng Babylon.js và React.

Kịch bản của người chơi chỉ thay đổi nông trại qua các lệnh đã đăng ký.
