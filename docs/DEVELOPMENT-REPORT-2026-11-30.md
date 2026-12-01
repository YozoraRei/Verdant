> **Historical snapshot — 2026-11-30.** This report records the implementation and quality status before the sandbox changes merged by PR #5 on 2026-12-01. In particular, its test/E2E/CI inventory was true for that earlier snapshot but is superseded by the removal of those files in PR #5. See [Project Status & Gap Analysis](PROJECT-STATUS-AND-GAP-ANALYSIS.md) for the current `main` assessment.

# Verdant — Báo cáo phát triển 30/11/2026

> **Repository:** [YozoraRei/Verdant](https://github.com/YozoraRei/Verdant)  
> **Branch kiểm tra:** `main`  
> **Mốc mới nhất được kiểm tra:** merge commit `2ef3863` — 30/11/2026 10:37:16 UTC (17:37:16, giờ Việt Nam).  
> **Phạm vi:** tính năng đã có trong `main`, commit trong ngày 30/11 và trạng thái Pull Request. Phần prompt chính để trống cho người viết tự bổ sung.

## 1. Tình trạng tổng quan trên main

Tại thời điểm kiểm tra, `main` đã bao gồm Layer 0 Farm World, Layer 1 Code Workspace, CodeMirror 6, Python Runtime bằng Pyodide, Game Core và farm simulation có thể chạy bằng Python thật.

Điểm thay đổi lớn nhất so với báo cáo 29/11: Verdant không còn chỉ là giao diện editor với các nút Run/Step chưa hoạt động. Người chơi hiện có thể viết và thực thi Python trong Web Worker, gọi Game API để điều khiển drone và tương tác với farm simulation.

## 2. Tính năng hiện có

### 2.1. Nền tảng ứng dụng và giao diện
- Vite 7, React 19, TypeScript 5.9, Babylon.js 8 và pnpm workspace.
- Giao diện DOM/React tách biệt với thế giới 3D Babylon.js.
- Layer 0 và Layer 1 có điều hướng pan/zoom đồng bộ theo workspace.
- Hỗ trợ nhiều cửa sổ Python editor; tạo file, đổi tên, kéo, resize, focus, minimize và close.
- Code editor sử dụng CodeMirror 6, hỗ trợ Python syntax highlighting, line numbers, indentation, undo/redo, autocomplete và smart Tab.
- Inventory bar hiển thị tài nguyên; trạng thái inventory hiện được quản lý trong Game Core thay vì chỉ là số liệu mẫu độc lập của UI.

### 2.2. Layer 0 — Farm World
- Farm 3D trên Babylon.js với lưới 4×4 plots.
- Camera phối cảnh Z-up; kéo chuột để pan và cuộn chuột để zoom.
- Có world-coordinate labels, terrain, cỏ, đá, fog, ánh sáng và shadow.
- Drone được điều khiển qua Game Core và hiển thị bằng Babylon renderer adapter.
- Drone di chuyển theo từng hành động; khi đi qua biên farm, trạng thái game wrap sang vị trí đối diện và renderer animate drone trực tiếp tới ô đích bằng tween chuyển động tiêu chuẩn.
- Có F12 world-axis debug overlay.

### 2.3. Python Runtime
- Chạy Python thật bằng **Pyodide 314.0.8** trong module Web Worker; không phải custom DSL.
- Runtime được preload khi game mount và giữ interpreter giữa các lần Run.
- Mỗi lần Run có Python namespace mới; trạng thái drone, farm, inventory và progression được giữ trong Game Core trên main thread.
- Python gọi Game API theo dạng đồng bộ, ví dụ `move(North)`, thông qua SharedArrayBuffer RPC bridge.
- Có output console, trạng thái runtime/execution, thông báo lỗi và kiểm soát giới hạn thực thi.
- Giới hạn mỗi Run: 500 actions, 10.000 queries và 30 giây.
- Python import và một số builtins nguy hiểm như `eval`, `exec`, `open`, `input` bị hạn chế theo policy của runtime. Đây không phải sandbox bảo mật tuyệt đối.

### 2.4. Run / Stop / Step
- **Run:** thực thi chương trình Python trong runtime.
- **Stop:** dừng chương trình; Stop có tính idempotent và có thể ngắt lúc Python đang chờ animation hoặc đang ở Step pause.
- Nếu worker không xác nhận Stop trong timeout (mặc định 1,5 giây), controller terminate worker cũ và tự preload interpreter mới ở background. Lần Run sau có thể dùng interpreter mới mà không reload trang; state trong Game Core được giữ.
- **Step:** chạy đến hết một Game API call, bao gồm animation của hành động đó, rồi pause. Nhấn Step tiếp để chạy tới API call kế tiếp. Đây là step theo Game API call, **không phải** debugger từng dòng Python.
- Execution Step được gắn với đúng editor window đang chạy.

### 2.5. Game Core và Farm Simulation
- Game Core độc lập với React và Babylon.js; chịu trách nhiệm xác thực Game API, cập nhật trạng thái game và trả kết quả cho runtime.
- Mỗi API call được kiểm tra: API có tồn tại không, đã unlock chưa, arguments hợp lệ không, validation riêng có đạt không và Run budget còn không.
- Trạng thái được commit trước khi chờ animation; nếu animation lỗi, hành động đã commit vẫn được tính.
- Farm là lưới vuông 4×4; mỗi tile có ground type và tối đa một entity.
- Thời gian simulation là tick counter xác định, tăng theo action cost, không phụ thuộc wall-clock.
- Grass xuất hiện trên grassland và mọc lại sau 3 ticks kể từ harvest.
- Carrot cần soil, tốn 2 hay, phát triển trong 6 ticks và thu hoạch được 2 carrots.
- `till()` chuyển đổi grassland ↔ soil và làm trống tile.
- Drone movement hỗ trợ wrap-around qua biên farm.

### 2.6. Game API hiện được đăng ký
| Nhóm | API | Điều kiện unlock / ghi chú |
|---|---|---|
| Core | `move(direction)` | Expand; wrap-around farm |
| Core | `get_world_size()` | Expand |
| Core | `get_pos_x()`, `get_pos_y()` | Senses |
| Farming | `can_harvest()` | Senses |
| Farming | `harvest()` | Grass |
| Farming | `plant(entity)` | Plant và node của entity |
| Farming | `till()` | Carrots |
| Farming | `get_entity_type()`, `get_ground_type()` | Senses |
| Advanced | `num_items(item)` | Senses |

Các hằng số và namespace hiện có gồm `North/East/South/West`, `Entities`, `Grounds`, `Items`.

Các API `can_move`, `measure`, `get_companion`, `spawn_drone` chưa có gameplay logic thực sự.

### 2.7. Research Tree và Progression
- Research Tree là nguồn dữ liệu unlock API.
- Player mới có các node `Loops`, `Speed`, `Expand`; ban đầu chỉ có thể sử dụng nhóm API đã mở.
- Game Core kiểm tra unlock trước mỗi lần gọi Game API.
- API bị khóa trả về `APILockedError` với hướng dẫn node cần nghiên cứu.
- Cú pháp Python không bị khóa theo progression; progression chỉ khóa gameplay API.
- **Tạm thời:** click vào node đang available sẽ unlock trực tiếp; chi phí hiển thị trên cây chưa bị trừ và chưa có lesson-completion system.

### 2.8. Inventory
- Inventory bar hiển thị tài nguyên và số lượng.
- Inventory thực tế được Game Core quản lý và API `num_items(item)` có thể đọc số lượng.
- Các hành động farm có thể làm thay đổi inventory; dữ liệu chưa có durable save qua reload hoặc đồng bộ thiết bị.

## 3. Giới hạn và trạng thái chưa có

- Chưa có hệ thống lesson/mission authoring và xác nhận hoàn thành nhiệm vụ.
- Chưa có backend authoritative để xác thực kết quả, inventory, progression hoặc score.
- Chưa có durable save qua page reload hoặc giữa các thiết bị.
- Chưa có Fairy AI tutor hoạt động.
- Web Worker giúp tránh khóa UI nhưng không phải security sandbox; dữ liệu client không được tin cậy cho cạnh tranh hoặc leaderboard.
- Runtime cần cross-origin isolation với COOP/COEP headers để dùng SharedArrayBuffer; cấu hình đã có cho Vite dev/preview và hướng dẫn hosting, nhưng nền tảng production cuối cùng chưa được chọn.
- Unit test, CPython-backed integration test và browser E2E script đã được bổ sung. Tuy nhiên PR #3 ghi rõ GitHub Actions chưa có kết quả CI xanh do giới hạn billing/payment-method của tài khoản; không nên diễn giải là toàn bộ pipeline đã pass. Manual QA được báo cáo gần như ổn, còn một số tình huống FarmState chưa kết luận hoàn toàn.

## 4. Pull Requests

### PR #1 — Rework web foundation: Vite + React + Babylon.js
- [PR #1](https://github.com/YozoraRei/Verdant/pull/1) — **Merged vào main**.
- Merge commit: [70d98ed](https://github.com/YozoraRei/Verdant/commit/70d98ed19670dae57087570cb94be716162b4977).
- Chuyển nền tảng web từ Next.js sang Vite + React + TypeScript, giữ Babylon.js làm renderer 3D; thiết lập pnpm workspace và các script phát triển/build.

### PR #2 — Feat/layer 1 workspace editor
- [PR #2](https://github.com/YozoraRei/Verdant/pull/2) — **Merged vào main**.
- Merge commit: [4af0321](https://github.com/YozoraRei/Verdant/commit/4af03216a1ed89056465e4fecb934611e7e2582a).
- Thêm Layer 1 workspace/editor với nhiều cửa sổ editor và các thao tác quản lý cửa sổ.

### PR #3 — feat(python): add Python runtime and farm simulation
- [PR #3](https://github.com/YozoraRei/Verdant/pull/3) — **Merged vào nhánh `feat/code-editor`**, không merge trực tiếp vào `main`.
- Merge commit trên nhánh feature: [9ad9d66](https://github.com/YozoraRei/Verdant/commit/9ad9d6614e95905f5fb9b90b63513c26533ba894).
- Bổ sung Pyodide Worker runtime, Game Core, Game API, farm simulation, Run/Stop/Step, giới hạn thực thi, autocomplete, tests và browser E2E.

### PR #4 — Feat/code editor
- [PR #4](https://github.com/YozoraRei/Verdant/pull/4) — **Merged vào main**.
- Merge commit: [2ef3863](https://github.com/YozoraRei/Verdant/commit/2ef3863c652ea39339ab5171347a7ab5c8167e6f).
- Base: `main`; head: `feat/code-editor`.
- Đưa nhánh `feat/code-editor` (đã chứa merge commit PR #3) vào `main`. Vì vậy runtime và farm simulation từ PR #3 đã được đưa vào main thông qua PR #4.

## 5. Commit history ngày 30/11/2026

GitHub trả về **59 commit thuộc ngày 30/11/2026** trong 100 commit gần nhất của repository. Danh sách bên dưới được nhóm theo chủ đề; thời gian hiển thị là UTC. Hai commit merge cuối cùng đưa thay đổi lên main.

### 5.1. Merge và đồng bộ tài liệu
- [2ef3863](https://github.com/YozoraRei/Verdant/commit/2ef3863c652ea39339ab5171347a7ab5c8167e6f) — Merge pull request #4 from YozoraRei/feat/code-editor
- [9ad9d66](https://github.com/YozoraRei/Verdant/commit/9ad9d6614e95905f5fb9b90b63513c26533ba894) — Merge pull request #3 from YozoraRei/feat/python-runtime
- [ebcd783](https://github.com/YozoraRei/Verdant/commit/ebcd783b91a5a2e33365202ce5dd7be2b771f9c0) — docs(readme): align implementation status with Python runtime
- [b73337c](https://github.com/YozoraRei/Verdant/commit/b73337c0f813bb3e261aff033977aac26970d3ef) — docs(runtime): document automatic Stop recovery preload
- [2e0ab51](https://github.com/YozoraRei/Verdant/commit/2e0ab512569c6cee99e82d9310f7f209d0fe9352) — docs(runtime): document Stop recovery, Step mode and wrap tween
- [d70bc32](https://github.com/YozoraRei/Verdant/commit/d70bc32f03a2bedaeaf1133a5cb825d3f3e22710) — docs(runtime): document wrap flight and updated verification
- [6c40265](https://github.com/YozoraRei/Verdant/commit/6c40265deb69e01989053fc30fdac48820d641df) — docs(runtime): correct wrap movement description
- [048d338](https://github.com/YozoraRei/Verdant/commit/048d338785301d6c529be19f28c8b1b23a9a441f) — docs(e2e): clarify local Playwright setup and remove unused helper
- [6808e86](https://github.com/YozoraRei/Verdant/commit/6808e86590abfc5425a3a055d0dbd0f26eafdc88) — docs(runtime): describe wrapped movement as a flight

### 5.2. Python Runtime, Worker lifecycle, Stop và recovery
- [8f98b9e](https://github.com/YozoraRei/Verdant/commit/8f98b9efe45641be588c0399d79859526f5d636a) — fix(runtime): automatically reload Python after Stop recovery
- [8ea8889](https://github.com/YozoraRei/Verdant/commit/8ea8889577bb433ec67cdc4754d7639d908d79ee) — fix(runtime): make Stop idempotent and recover worker on timeout
- [dc7941f](https://github.com/YozoraRei/Verdant/commit/dc7941fe9670f2744269815c7a36eaee4d487a11) — fix(runtime): recover unresponsive worker after Stop and support stepped runs
- [359deee](https://github.com/YozoraRei/Verdant/commit/359deee73fde742a3340332b38fbfe5f7dabe420) — fix(runtime): complete Stop recovery and step pause handling
- [31d2e86](https://github.com/YozoraRei/Verdant/commit/31d2e86e356afa5d6bb3f4f6cac8297c4446dbb0) — fix(runtime): preserve Stop outcome in completion race
- [4c85449](https://github.com/YozoraRei/Verdant/commit/4c85449a8242a1c03dd2da48e785325a1cef8fe6) — fix(runtime): repair Stop timeout cleanup syntax
- [47dbb5b](https://github.com/YozoraRei/Verdant/commit/47dbb5b6de0621f76565c3c27455e025f03c4d70) — fix(worker): tolerate spurious Step gate wakeups
- [59f6596](https://github.com/YozoraRei/Verdant/commit/59f6596dd539eb581b2fecd4d31c31110a3f562d) — fix(runtime): keep lifecycle stable across Strict Mode remounts
- [b1d6755](https://github.com/YozoraRei/Verdant/commit/b1d675510e92ff46b1ba8ebb0fa537fc09c0d4bc) — test(runtime): cover automatic Python reload after Stop recovery
- [abd1a31](https://github.com/YozoraRei/Verdant/commit/abd1a31ad451382ad9855733c5cfd506a9694c6f) — test(runtime): ensure Stop wakes a paused Step worker
- [87d0ad9](https://github.com/YozoraRei/Verdant/commit/87d0ad9a48847edb0a096eb700c02043434fa4bf) — fix(runtime): count committed actions even when animation fails
- [dce47d0](https://github.com/YozoraRei/Verdant/commit/dce47d0a2846870261f5707fe1e429b07deae876) — test(runtime): support python and python3 executables

### 5.3. Step mode và editor integration
- [310a65a](https://github.com/YozoraRei/Verdant/commit/310a65ab3b37bf15cbe14249297f8e11f9a81f8f) — feat(runtime): add step-mode worker protocol
- [1ebb98b](https://github.com/YozoraRei/Verdant/commit/1ebb98bdc523aec0831a8a7ea71c4809b9666dc2) — feat(worker): pause after each Game API call in Step mode
- [e9502b2](https://github.com/YozoraRei/Verdant/commit/e9502b27e1fb04974618e31f763a4b43884ad5f0) — feat(ui): expose stepped execution from runtime hook
- [9ca10e1](https://github.com/YozoraRei/Verdant/commit/9ca10e19450598b030c0b8ce6c72d5f08e54582a) — feat(editor): enable Step button for single Game API calls
- [77d13b4](https://github.com/YozoraRei/Verdant/commit/77d13b42120e9fb07ff16b1f7df39239d382aa49) — feat(app): wire Step button to stepped Python execution
- [f596817](https://github.com/YozoraRei/Verdant/commit/f5968174cd7b6c3fe2eb5d013d2c7ceaa66977b2) — fix(app): wire Step handler cleanly
- [c29aba3](https://github.com/YozoraRei/Verdant/commit/c29aba35185427ae63edd980ab06c59e229bfde9) — fix(editor): label paused step state
- [b851b4a](https://github.com/YozoraRei/Verdant/commit/b851b4a1e1e479f201fb79f3379684a4c26bee3c) — fix(app): associate stepped execution with its editor window

### 5.4. Drone movement và renderer
- [4470c54](https://github.com/YozoraRei/Verdant/commit/4470c549d4de5f8c9cc4f32ffc4a7e53f3745c6c) — feat(renderer): animate wrap-around as a return flight
- [76c7106](https://github.com/YozoraRei/Verdant/commit/76c7106273a17f2bf45182e1a7b3dcafff8f808b) — refactor(renderer): isolate wrapped flight interpolation
- [217814d](https://github.com/YozoraRei/Verdant/commit/217814db98c4e70fb8ef7338df96b1dccb13d0f6) — test(renderer): cover wrap-around flight interpolation
- [9b52022](https://github.com/YozoraRei/Verdant/commit/9b5202276598799c1cb80961caf38613cbd50578) — test(renderer): assert wrapped moves reuse standard tween
- [978d877](https://github.com/YozoraRei/Verdant/commit/978d87797e045ac56927597794d377720c0272af) — fix(renderer): animate wrap with the standard move tween
- [5809176](https://github.com/YozoraRei/Verdant/commit/58091761b69c3092cf6fa789eb4de4d1fdc735ca) — fix(renderer): keep wrap-flight endpoints exact
- [1ef2d97](https://github.com/YozoraRei/Verdant/commit/1ef2d975d6b8d6f201483d9e522a0ccd71016a75) — fix(renderer): correct wrapped movement comment
- [5bc32ef](https://github.com/YozoraRei/Verdant/commit/5bc32efd7dbbab438e22ef82dab6490a338ec1b6) — fix(renderer): repair wrapped movement comment
- [7d0fbff](https://github.com/YozoraRei/Verdant/commit/7d0fbffd3f08352f755ee5cf8b2fee92b257995c) — fix(web): restore complete drone renderer animation

### 5.5. Tests, E2E và CI
- [d3da83d](https://github.com/YozoraRei/Verdant/commit/d3da83da5abcd3e22366450da7fa61a26053c15b) — ci(runtime): run quality gates and Pyodide browser E2E
- [47943b3](https://github.com/YozoraRei/Verdant/commit/47943b3940b890a80b5dbc284137b6cff04677da) — chore(e2e): add browser runtime verification script
- [937fefb](https://github.com/YozoraRei/Verdant/commit/937fefb0341e240a18503d53e5a701888ec1b9f4) — test(e2e): wait for each run transition and cover wrap movement
- [ce54eac](https://github.com/YozoraRei/Verdant/commit/ce54eac66a3123123abafb4b40489e18081b9083) — test(runtime): assert wrap actions request return-flight animation
- [4b77936](https://github.com/YozoraRei/Verdant/commit/4b779364113abe15acc5ab7ffb743ce4c93f0fc9) — test(runtime): cover Strict Mode lifecycle remount
- [0c9e45b](https://github.com/YozoraRei/Verdant/commit/0c9e45b4ada7058deeb5ef14684afbe98bf9543c) — fix(e2e): pass actual multiline Python programs
- [3ee9b96](https://github.com/YozoraRei/Verdant/commit/3ee9b9676153cd8cf0e735cadbafb953db93fe85) — fix(test): preserve multiline Python source in wrap test
- [09a5803](https://github.com/YozoraRei/Verdant/commit/09a58037414c37d2cdc57d78c59931ecd715a760) — test(e2e): cover repeated Stop recovery and Step controls
- [4c05861](https://github.com/YozoraRei/Verdant/commit/4c058615026a060e89e434ee659ba492011ad7db) — test(runtime): cover repeated Stop and worker recovery
- [bb8717b](https://github.com/YozoraRei/Verdant/commit/bb8717b2bc46e0b84691b0da0976553b55dac693) — test(runtime): verify stepped action pause and resume
- [9517902](https://github.com/YozoraRei/Verdant/commit/95179021134e617efe213355926f711e4c3c1286) — test(e2e): harden repeated Stop and Step progression
- [7743e3f](https://github.com/YozoraRei/Verdant/commit/7743e3f9091ea7b38c336a3fd194e9d2358a5dbf) — test(runtime): wait for second Step pause state
- [7ad63fd](https://github.com/YozoraRei/Verdant/commit/7ad63fd3155b343760abc1c105f85da5b106ed26) — test(runtime): simulate Step pause and resume in worker harness
- [388fdcb](https://github.com/YozoraRei/Verdant/commit/388fdcbd124ca5b2ddcf402415be99f1806556c3) — test(e2e): verify Stop recovery without stale button clicks
- [ab45988](https://github.com/YozoraRei/Verdant/commit/ab45988938077a400176f189fcfd76c5b013f76c) — fix(test): repair scripted worker method formatting
- [b7eddb0](https://github.com/YozoraRei/Verdant/commit/b7eddb06ab5a9010f370a6e4e8f4c91f62b92a36) — fix(ci): trigger runtime checks for the current PR base branch
- [31ab8bd](https://github.com/YozoraRei/Verdant/commit/31ab8bd45b59b946af7044dd38215cb00dcf876c) — test(runtime): count committed actions on animation failure

### 5.6. Editor update commits
- [836cb62](https://github.com/YozoraRei/Verdant/commit/836cb62b4daa30dc40542bfcfb2f18b0a9d33361) — Claude Code Editor Update
- [1fe6766](https://github.com/YozoraRei/Verdant/commit/1fe676645aa1f80927e8491198f6b1267b3891e2) — Claude Code Editor Update

## 6. Prompt chính đã sử dụng

- Prompt 1:
  # Task: Implement Basic Drone Control via CodeMirror 6 in Verdant

You are working on **Verdant**, a web-based educational programming game inspired by *The Farmer Was Replaced*.

Your task is to implement the next development milestone: **Basic Drone Control through a Code Editor**, using **CodeMirror 6**.

Do not blindly implement the specification without inspecting the existing codebase. First understand the current architecture, identify reusable components, and then implement the feature in a way that fits the project's existing conventions.

---

## 1. First: Inspect the Existing Project

Before making changes:

1. Inspect the repository structure and relevant source files.
2. Examine the current Code Editor implementation and determine how it is integrated into the application.
3. Inspect `FarmScene.tsx`, drone rendering, coordinate calculations, tile dimensions, and farm boundaries.
4. Inspect existing state management and component communication patterns.
5. Inspect package dependencies and workspace configuration.
6. Identify whether any existing game-core, simulation, or command execution logic can be reused.

Do not replace existing implementations unnecessarily.

After inspection, briefly report:
- Current architecture relevant to this feature.
- Files that need modification.
- New files that need to be created.
- Potential compatibility issues.

Then proceed with implementation.

---

## 2. Code Editor: CodeMirror 6

Use **CodeMirror 6** as the code editor engine.

Requirements:

- Integrate CodeMirror 6 into the existing Code Editor window.
- Support a Python-like syntax highlighting experience.
- Provide line numbers.
- Support indentation.
- Provide a clean, readable coding interface consistent with Verdant's current UI.
- Support editing multiline programs.
- Preserve the editor's current layout and window behavior.
- Keep the editor component reusable and separate from game execution logic.

Important:
- Use CodeMirror 6 packages and APIs, not the legacy CodeMirror 5 API.
- Do not implement a complete Python interpreter.
- The editor is only responsible for editing and exposing source code.
- Command parsing and execution must be handled separately.

---

## 3. Drone Movement Commands

Implement the following command:

`move(direction)`

Supported directions:

| Command | Coordinate change |
|---|---|
| `move("up")` | Y + 1 |
| `move("down")` | Y - 1 |
| `move("right")` | X + 1 |
| `move("left")` | X - 1 |

Coordinate conventions:

- X: horizontal axis of the farm.
- Y: vertical axis of the farm.
- Z: drone height, not used for movement in this milestone.
- Initial drone position: `[0, 0]`.

Example program:

```python
move("up")
move("up")
move("right")
move("down")
move("left")
```

The drone must execute commands sequentially, one command at a time.

Each successful movement must:
1. Update the logical drone position.
2. Animate the drone to the corresponding tile.
3. Wait until the animation finishes before executing the next command.

The logical game state must remain independent of Babylon.js rendering.

---

## 4. Farm Boundaries and Automatic Return to Origin

This is an important gameplay requirement.

The drone must never remain outside the valid farm boundaries.

When a movement command would cause the drone to leave the farm's valid coordinate range:

1. Detect the invalid destination before applying the movement.
2. Do not move the drone into the invalid tile.
3. Automatically initiate a return-to-origin sequence.
4. Move the drone back to `[0, 0]`.
5. Animate each movement step so the return is visually clear.
6. Stop executing the remaining user commands after the return sequence finishes.
7. Notify the player that the drone attempted to leave the farm and automatically returned to its starting position.

Example:

Assume the drone starts at `[0, 0]`, and the farm's maximum X coordinate is `4`.

```python
move("right")
move("right")
move("right")
move("right")
move("right")
move("up")
```

When the fifth `move("right")` attempts to move outside the farm:

- The drone must not enter the invalid tile.
- The drone automatically returns from `[4, 0]` to `[0, 0]`.
- The `move("up")` command must not execute.
- The execution state becomes completed after the return animation finishes.
- The player receives a clear boundary warning.

### Return Path

For this milestone, use a deterministic Manhattan return path:

1. Move along the X axis until X = 0.
2. Move along the Y axis until Y = 0.

Example:

Current position: `[3, 2]`

Return sequence:

`[3,2] → [2,2] → [1,2] → [0,2] → [0,1] → [0,0]`

All return movements must remain inside the valid farm boundaries.

Do not simply teleport the drone to `[0,0]`.

The return logic should be implemented in the game execution layer, not inside the Babylon.js renderer.

If the farm boundary configuration is dynamic, derive the valid range from the existing farm configuration rather than hardcoding arbitrary dimensions.

---

## 5. Architecture and Separation of Responsibilities

Keep the implementation modular.

Preferred responsibility separation:

### Code Editor
- Uses CodeMirror 6.
- Stores and exposes the source code.
- Emits Run and Stop actions.

### Command Parser
- Parses the supported `move()` syntax.
- Converts source code into typed commands.
- Validates syntax before execution.

### Game Core
- Stores the logical drone position.
- Validates movement against farm boundaries.
- Calculates automatic return paths.
- Must not depend on React or Babylon.js.

### Execution Controller
- Executes commands sequentially.
- Coordinates movement animations.
- Handles Run, Stop, completion, and errors.
- Initiates automatic return when a boundary violation is detected.

### Babylon.js Renderer
- Displays the drone.
- Animates the drone between world positions.
- Does not own the authoritative drone position.

Suggested project structure (adapt to the existing repository conventions):

```text
packages/
  game-core/
    src/
      drone/
        drone-state.ts
        drone-controller.ts
      commands/
        command-types.ts
        command-parser.ts
      runtime/
        execution-controller.ts
      index.ts

apps/
  web/
    src/
      components/
        CodeEditorWindow.tsx
      adapters/
        babylon-drone-renderer.ts
```

Do not force this exact structure if the repository already has a better architectural convention.

---

## 6. Execution Controls

Implement functional Run and Stop controls.

### Run
- Read the current editor source.
- Validate the entire program before execution.
- Reject invalid syntax before any movement begins.
- Execute commands sequentially.
- Prevent multiple simultaneous executions.
- Preserve the drone's current position when running a new program.

### Stop
- Stop executing subsequent commands.
- Safely cancel the current animation.
- Keep the drone at its actual current logical position.
- Do not reset the drone to `[0,0]` unless a boundary violation has triggered automatic return.

### Execution States

Provide clear execution states:

- `idle`
- `running`
- `returning`
- `completed`
- `stopped`
- `error`

The UI should communicate the current execution state to the player.

A boundary violation should display an appropriate warning and transition into the `returning` state before completion.

---

## 7. Animation and Coordinate Mapping

Integrate the drone renderer with the existing Babylon.js scene.

Important:
- Inspect the actual coordinate system used by the existing scene.
- Do not assume Babylon.js uses the conventional Y-up coordinate system in this project.
- Preserve the existing drone height and visual appearance.
- Reuse the existing tile-to-world coordinate conversion.

The current project may use a mapping similar to:

```ts
worldX = x * TILE_PITCH + TILE_PITCH / 2;
worldY = y * TILE_PITCH + TILE_PITCH / 2;
```

Verify this against the actual implementation before using it.

Movement animation:
- Default duration: approximately 400ms per tile.
- Smooth interpolation.
- No teleportation during normal movement or automatic return.
- Do not use `setInterval` for animation.
- Ensure animation cancellation is safe.

Keep animation duration configurable.

---

## 8. Parser and Validation

For this milestone, support only:

```python
move("up")
move("down")
move("left")
move("right")
```

The parser should:
- Accept multiple commands on separate lines.
- Handle blank lines.
- Provide useful syntax error messages.
- Validate all commands before starting execution.

Reject unsupported commands and invalid directions, including:

```python
move()
move("forward")
move("UP")
move(123)
print("hello")
```

Do not use `eval()` or execute arbitrary JavaScript.

Do not implement loops, variables, functions, conditionals, or a complete Python interpreter.

---

## 9. Testing

Add tests for the game logic and parser.

At minimum, test:

### Parser
- Valid movement commands.
- Multiple commands.
- Blank lines.
- Invalid directions.
- Invalid syntax.
- Unsupported commands.

### Drone State
- Initial position is `[0,0]`.
- Correct X/Y updates.
- Valid movement.
- Boundary detection.

### Automatic Return
- Return from `[4,0]`.
- Return from `[0,4]`.
- Return from `[3,2]`.
- Return path stays within farm boundaries.
- Invalid movement does not change the logical position.
- Remaining commands are not executed after automatic return.

### Execution Controller
- Sequential execution.
- Run while already running.
- Stop during movement.
- Automatic return after boundary violation.
- Correct final state after return.

Tests for game-core should not require Babylon.js or a browser environment.

---

## 10. Performance and Code Quality

Follow these principles:

- TypeScript strict typing.
- Avoid unnecessary React re-renders.
- Keep the authoritative game state outside rendering components.
- Avoid duplicated state between React, game-core, and Babylon.js.
- Avoid unnecessary dependencies.
- Avoid unnecessary abstractions.
- Ensure event listeners and animation resources are cleaned up.
- Handle asynchronous execution and cancellation safely.
- Follow existing linting and formatting conventions.

Do not introduce backend infrastructure for this milestone.

---

## 11. Acceptance Criteria

The implementation is complete only when:

- [ ] CodeMirror 6 is integrated into the Code Editor.
- [ ] The player can write multiline movement programs.
- [ ] The four movement commands work correctly.
- [ ] The drone starts at `[0,0]`.
- [ ] X/Y coordinate behavior is correct.
- [ ] The drone animates one tile per command.
- [ ] Commands execute sequentially.
- [ ] Invalid programs are rejected before execution.
- [ ] Farm boundaries are respected.
- [ ] Attempting to leave the farm triggers automatic return to `[0,0]`.
- [ ] The return is animated, not instantaneous.
- [ ] Commands after a boundary violation are not executed.
- [ ] Run and Stop work correctly.
- [ ] The UI communicates execution status.
- [ ] Game logic is independent of React and Babylon.js.
- [ ] Relevant tests pass.
- [ ] Existing functionality is not unintentionally broken.

---

## 12. Final Report

After implementation:

1. Summarize what was implemented.
2. List all modified and newly created files.
3. Explain the architecture and execution flow.
4. Explain how automatic return to `[0,0]` works.
5. Report tests executed and their results.
6. Report build, typecheck, and lint results.
7. Identify any incomplete functionality or technical limitations.

Do not claim that a test, build, or feature works unless you have actually verified it.

**Priority:** Build a clean, reliable foundation for future Verdant gameplay systems. Do not overengineer this milestone, and do not sacrifice the existing architecture for a quick implementation.

- Prompt 2:
  # TASK: Fix Pyodide Cross-Origin Isolation and Implement Verdant Game API Registry (M2)

Bạn đang tiếp tục phát triển dự án **Verdant**, một web educational coding game lấy cảm hứng từ *The Farmer Was Replaced (TFWR)*.


## 1. Bối cảnh kiến trúc hiện tại

Verdant đã có milestone M1 với các thành phần:

- Pyodide 314.0.8 chạy trong module Web Worker.
- Python Runtime Controller điều phối việc thực thi.
- Python gọi Game API thông qua Worker ↔ Main Thread RPC.
- Sử dụng `SharedArrayBuffer` để hỗ trợ cú pháp Python đồng bộ giống TFWR, ví dụ `move(North)`.
- Mỗi Game API action phải đợi animation hoàn thành trước khi Python thực thi action tiếp theo.
- Trạng thái drone và farm được giữ nguyên giữa các lần Run.
- Namespace Python được tạo mới cho mỗi lần Run.
- Người chơi không được import thư viện Python tùy ý.
- Hiện tại Game API mới có `move()` và các direction constants: `North`, `East`, `South`, `West`.

Các file quan trọng cần kiểm tra:

- `apps/web/src/workers/python-runtime.worker.ts`
- `apps/web/src/game-core/runtime/python-runtime-controller.ts`
- `apps/web/src/game-core/runtime/python-runtime-protocol.ts`
- `apps/web/src/hooks/useDroneRuntime.ts`
- `apps/web/src/game-core/drone/drone-controller.ts`
- `apps/web/src/components/CodeEditorWindow.tsx`
- `apps/web/vite.config.ts`
- `apps/web/public/_headers`
- `docs/PYTHON_RUNTIME.md`

**Yêu cầu:** Đọc code thực tế trên branch trước khi sửa. Không giả định code hiện tại giống hoàn toàn với mô tả này.

---

# PART 1 — Fix Cross-Origin Isolation

## Lỗi hiện tại

Khi nhấn Run, ứng dụng báo:

`Python runtime needs cross-origin isolation. Serve Verdant with Cross-Origin-Opener-Policy: same-origin and Cross-Origin-Embedder-Policy: require-corp.`

Đây là blocker cần xử lý trước khi phát triển thêm Game API.

## Yêu cầu sửa lỗi

Cần tìm nguyên nhân thực tế khiến:

- `globalThis.crossOriginIsolated` trả về `false`, hoặc
- `SharedArrayBuffer` không khả dụng.

Kiểm tra toàn bộ luồng môi trường chạy:

1. Vite development server.
2. Vite preview server.
3. Production build.
4. Static hosting và cấu hình deployment.
5. Response headers của trang HTML thực tế.
6. Worker và quá trình tải Pyodide, JavaScript, WASM từ CDN.

### Headers bắt buộc

Trang web cần được serve với:

`Cross-Origin-Opener-Policy: same-origin`

`Cross-Origin-Embedder-Policy: require-corp`

Kiểm tra và sửa:

- `apps/web/vite.config.ts`
- `apps/web/public/_headers`
- Cấu hình deployment nếu repository có sử dụng Vercel, Netlify, Cloudflare Pages hoặc nền tảng khác.
- Các file cấu hình hosting liên quan.

Lưu ý: File `_headers` không phải cấu hình phổ quát cho mọi hosting. Phải xác định Verdant đang deploy bằng nền tảng nào và cung cấp cấu hình đúng cho nền tảng đó.

### Kiểm tra tài nguyên bên thứ ba

COEP `require-corp` có thể ảnh hưởng đến việc tải tài nguyên cross-origin.

Cần xác minh:

- Pyodide JavaScript loader.
- WASM runtime.
- Các package và tài nguyên phụ thuộc.
- Worker module.

Nếu CDN không đáp ứng CORS/CORP, hãy tìm phương án phù hợp như tải tài nguyên bằng CORS hoặc self-host Pyodide trong ứng dụng.

Không được chỉ thêm headers rồi kết luận đã sửa thành công.

### Runtime diagnostics

Thêm thông tin chẩn đoán hữu ích khi khởi tạo Python:

- `crossOriginIsolated`
- `SharedArrayBuffer` availability
- Môi trường hiện tại.
- Thông báo cụ thể khi thiếu COOP hoặc COEP.

Thông báo lỗi phải hướng dẫn người phát triển cách sửa, không chỉ hiện một thông báo chung.

### Acceptance criteria

- `globalThis.crossOriginIsolated === true` trong môi trường hỗ trợ.
- `typeof SharedArrayBuffer !== "undefined"`.
- Pyodide khởi tạo thành công.
- Worker có thể thực hiện RPC với Main Thread.
- Người chơi chạy được chương trình Python mà không gặp lỗi trên.
- Development, preview và production có hướng dẫn cấu hình rõ ràng.

---

# PART 2 — Implement Game API Registry

Sau khi xử lý Part 1, tiếp tục xây dựng nền tảng Game API có khả năng mở rộng.

## Mục tiêu

Verdant cần có Game API tương tự TFWR.

Người chơi phải cảm nhận rằng mình đang viết Python thực sự, không phải một DSL giả lập Python.

Ví dụ cú pháp mong muốn:

```python
for i in range(5):
    move(North)

if can_harvest():
    harvest()
```

Không yêu cầu người chơi viết `await` trước mỗi Game API.

Python syntax cần tương thích gần nhất có thể với TFWR.

## 2.1. Game API Registry

Thiết kế một hệ thống Registry tập trung để đăng ký Game API.

Mỗi API nên có metadata phù hợp, chẳng hạn:

- Tên API.
- Mô tả.
- Tham số.
- Kiểu dữ liệu trả về.
- Nhóm chức năng.
- Điều kiện unlock.
- Trạng thái đã mở khóa.
- Handler thực thi.
- Chi phí hoặc giới hạn hành động nếu có.

Không hardcode toàn bộ Game API trực tiếp trong Python worker.

Worker chỉ nên chịu trách nhiệm expose các hàm Python và chuyển request đến Game Core.

Game Core phải kiểm tra quyền sử dụng API và xử lý logic thực tế.

Thiết kế cần hỗ trợ thêm API mới mà không phải viết lại Python Runtime.

## 2.2. Các nhóm Game API

Thiết kế theo các nhóm:

**Core**
- `move(direction)`
- `get_pos_x()`
- `get_pos_y()`
- `get_world_size()`
- `can_move(direction)`

**Farming**
- `harvest()`
- `can_harvest()`
- `plant(entity)`
- `till()`
- `get_entity_type()`
- `get_ground_type()`

**Advanced — để dành cho progression sau**
- `measure()`
- `get_companion()`
- `spawn_drone()`
- `num_items(item)`

Không cần triển khai tất cả Advanced API trong milestone này.

Ưu tiên Core và Farming.

Chỉ triển khai API khi Game Core đã có hoặc được bổ sung logic thực tế tương ứng. Không tạo các API giả chỉ trả về kết quả hardcode.

## 2.3. Progression và Unlock

Game API cần được mở khóa theo tiến trình học.

Ví dụ:

- Ban đầu người chơi có thể sử dụng `move()`.
- Sau khi hoàn thành bài học tương ứng, người chơi được mở `harvest()`.
- Sau đó mở `plant()`, `till()` và các API khác.

Yêu cầu:

1. Registry lưu điều kiện unlock.
2. Game Core xác minh API đã được mở khóa trước khi thực thi.
3. API chưa mở khóa phải trả về lỗi dễ hiểu cho người học.
4. Việc unlock không được làm mất trạng thái farm.
5. Không khóa Python syntax như `if`, `for`, `while`, `def`, list hoặc dictionary.
6. Phân biệt rõ tính năng Python chuẩn với Game API do Verdant cung cấp.

Trước khi tạo progression mới, hãy kiểm tra hệ thống level, lesson, unlock hoặc game state hiện tại để tích hợp vào kiến trúc có sẵn, tránh tạo hai hệ thống progression song song.

---

# PART 3 — Farm Simulation

Kiểm tra mô hình farm hiện tại trước khi triển khai Farming API.

Nếu chưa có, thiết kế mô hình tối thiểu cho:

- Farm grid.
- Ground type.
- Entity trên mỗi tile.
- Trạng thái cây trồng.
- Trạng thái có thể thu hoạch.
- Inventory.
- Vị trí drone.

Các hành động cần có logic thực tế:

### `can_harvest()`

Kiểm tra tile hiện tại có entity và entity đó đã sẵn sàng thu hoạch hay chưa.

### `harvest()`

- Kiểm tra điều kiện thu hoạch.
- Xóa entity đã thu hoạch.
- Cập nhật inventory.
- Cập nhật farm state.
- Chờ animation hoàn thành nếu có animation.

### `plant(entity)`

- Kiểm tra tile có thể trồng.
- Kiểm tra entity hợp lệ.
- Kiểm tra inventory hoặc điều kiện unlock nếu game design yêu cầu.
- Cập nhật farm state.

### `till()`

- Thay đổi ground type theo quy tắc game.
- Kiểm tra điều kiện hợp lệ.
- Cập nhật farm state.

Các hàm truy vấn phải đọc dữ liệu thật từ farm state.

Không được để Python Runtime trực tiếp sửa state của farm.

---

# PART 4 — Execution và State

Giữ nguyên những quyết định kiến trúc đã thống nhất:

1. Mỗi hành động đợi animation hoàn thành.
2. Farm state được giữ nguyên giữa các lần Run.
3. Python namespace mới được tạo cho mỗi lần Run.
4. Không cho phép người chơi import thư viện tùy ý.
5. Không yêu cầu `await` trong Game API.
6. Stop phải xử lý được khi Python đang đợi animation.
7. Mỗi action phải được kiểm tra trước khi thực thi.

Ví dụ:

```python
move(North)

if can_harvest():
    harvest()

move(East)
plant(Entities.Carrot)
```

Chương trình phải chạy tuần tự đúng thứ tự.

Không để hai action chạy đồng thời ngoài ý muốn.

Đặc biệt chú ý việc Stop, timeout, lỗi Game API và Worker crash không làm trạng thái drone/farm bị sai lệch.

---

# PART 5 — Editor Experience

Cập nhật editor để phù hợp với Game API mới:

- Syntax highlighting Python.
- Autocomplete cho Game API đã unlock.
- Tooltip hoặc documentation cho API.
- Hiển thị lỗi cú pháp Python.
- Hiển thị lỗi Game API.
- Phân biệt API chưa unlock với API không hợp lệ.
- Console hiển thị `print()`.

Autocomplete phải lấy dữ liệu từ Game API Registry thay vì duy trì danh sách API hardcode riêng.

Không cần xây dựng editor quá phức tạp trong milestone này.

---

# PART 6 — Testing và Validation

Viết test cho ít nhất các trường hợp sau:

### Runtime

- Pyodide khởi tạo.
- Python code chạy thành công.
- `for`, `if`, biến và function hoạt động.
- `move(North)` chờ animation hoàn thành.
- Hai action chạy tuần tự.
- Stop trong lúc animation.
- Timeout.
- Worker initialization failure.
- Không cho phép import tùy ý.

### Game API

- API đã unlock thực thi thành công.
- API chưa unlock trả lỗi.
- API sai tham số trả lỗi.
- `can_harvest()` trả kết quả theo farm state.
- `harvest()` cập nhật entity và inventory.
- `plant()` cập nhật đúng farm state.
- `till()` cập nhật ground type.
- Farm state giữ nguyên qua nhiều lần Run.

### Cross-Origin Isolation

- Kiểm tra headers trong development.
- Kiểm tra headers trong preview.
- Kiểm tra hướng dẫn production hosting.
- Kiểm tra Pyodide WASM và Worker tải thành công.

Sau khi hoàn thành:

Chạy các lệnh phù hợp với monorepo:

```bash
pnpm install
pnpm --filter @verdant/web test
pnpm typecheck
pnpm build
pnpm lint
```

Nếu có lỗi, hãy sửa và chạy lại.

Không được báo test thành công nếu chưa thực sự chạy.

---

# PART 7 — Git và báo cáo

- Làm việc trên branch `feat/python-runtime`.
- Không sửa trực tiếp `feat/code-editor`.
- Không merge PR.
- Giữ các thay đổi M1 hiện có.
- Commit theo từng nhóm logic hợp lý.
- Cập nhật PR #3 với nội dung mới.
- Không xóa test cũ hoặc thay thế logic cũ chỉ để test pass.

Khi hoàn thành, báo cáo:

1. Nguyên nhân chính xác của lỗi Cross-Origin Isolation.
2. Cách đã sửa và môi trường đã xác minh.
3. Kiến trúc Game API Registry.
4. Các API đã triển khai thực tế.
5. Cách progression unlock hoạt động.
6. Các file đã thay đổi.
7. Kết quả test, typecheck, build và lint.
8. Những phần còn thiếu và đề xuất milestone tiếp theo.

## Nguyên tắc quan trọng

- Ưu tiên kiến trúc sạch, dễ mở rộng.
- Không phá vỡ Python Runtime M1.
- Không giả lập chức năng chưa có.
- Không hardcode progression.
- Không để Worker trở thành nơi chứa game logic.
- Không tin tưởng client-side state nếu sau này có backend xác minh.
- Không đánh đổi tính đúng đắn của game state để lấy việc hoàn thành nhanh.
- Nếu phát hiện vấn đề kiến trúc quan trọng, hãy giải thích trước khi thực hiện thay đổi phá vỡ tương thích.

**Thứ tự ưu tiên bắt buộc:**

1. Đọc và hiểu code hiện tại.
2. Sửa Cross-Origin Isolation và xác minh Pyodide chạy được.
3. Thiết kế Game API Registry tích hợp progression hiện tại.
4. Triển khai Farming API và farm simulation.
5. Cập nhật editor.
6. Test toàn bộ và cập nhật Pull Request.

Hãy bắt đầu kiểm tra repository và thực hiện công việc trực tiếp, không chỉ trả về kế hoạch hoặc code ví dụ.

- Prompt 3:
  # TASK: Fix Python Runtime, Preload, Autocomplete & Game Execution Issues – Verdant

Bạn hãy tiếp tục phát triển dự án **Verdant** 

## 1. Nguyên tắc làm việc

- Trước khi sửa, đọc code hiện tại để xác minh từng lỗi. Không mặc định code vẫn giống báo cáo trước đó.
- Giữ nguyên các quyết định kiến trúc đã thống nhất.
- Không viết lại toàn bộ Python Runtime nếu không thực sự cần thiết.
- Không tạo API giả hoặc dữ liệu giả chỉ để làm autocomplete.
- Không bỏ qua test đang thất bại bằng cách skip hoặc vô hiệu hóa test.

## 2. Các quyết định kiến trúc phải giữ nguyên

1. Sử dụng Pyodide để thực thi Python thực sự trên trình duyệt.
2. Python Runtime chạy trong Web Worker.
3. Người chơi viết Python thực, không phải DSL giả Python.
4. Cú pháp Python không bị khóa theo progression.
5. Chỉ Game API mới bị khóa/mở theo progression.
6. Mỗi Game API action phải chờ animation hoàn tất trước khi Python thực thi action tiếp theo.
7. Farm state tồn tại giữa các lần Run.
8. Python namespace được tạo mới mỗi lần Run.
9. Không cho phép arbitrary imports từ code người chơi.
10. Stop phải hoạt động kể cả khi Python đang chờ animation.
11. Không để nhiều action chạy đồng thời làm sai trạng thái game.
12. Game Core là nơi sở hữu và thay đổi trạng thái farm, không để Python Worker trực tiếp sửa farm state.

---

# PHẦN A – PRELOAD PYTHON RUNTIME NGAY KHI TRUY CẬP

## 3. Vấn đề

Hiện tại Pyodide chỉ được khởi tạo khi người chơi nhấn Run lần đầu.

Điều này khiến lần Run đầu tiên bị chậm vì phải:
- Tạo Worker.
- Tải Pyodide.
- Khởi tạo Python interpreter.
- Thiết lập namespace và Game API bridge.

## 4. Yêu cầu sửa

Thiết kế cơ chế preload Python Runtime ngay khi người chơi bắt đầu truy cập game.

### Hành vi mong muốn

1. Khi ứng dụng game mount, tự động bắt đầu preload runtime trong background.
2. Không yêu cầu người chơi nhấn Run.
3. Không block UI hoặc làm chậm việc render farm/editor.
4. Khi người chơi nhấn Run, nếu preload đang chạy thì chờ Promise hiện tại.
5. Nếu runtime đã sẵn sàng thì thực thi ngay.
6. Không tạo nhiều Worker hoặc tải Pyodide nhiều lần.
7. Không terminate Worker sau mỗi lần Run.
8. Giữ nguyên Python interpreter đã khởi tạo, nhưng tạo namespace mới cho từng lần Run.

### API đề xuất

Bổ sung phương thức công khai:

```ts
preload(): Promise<void>
```

Cần đảm bảo:
- Preload có thể được gọi nhiều lần nhưng chỉ khởi tạo một lần.
- Có thể retry khi khởi tạo thất bại.
- Có cơ chế xử lý lỗi rõ ràng.
- Tránh race condition giữa preload, Run và Stop.

### Trạng thái Runtime

Tạo trạng thái riêng:

```ts
type PythonRuntimeStatus =
  | "not-loaded"
  | "loading"
  | "ready"
  | "error";
```

Không sử dụng execution state để biểu diễn trạng thái preload.

### UI

Hiển thị trạng thái phù hợp:
- Python đang khởi tạo.
- Python đã sẵn sàng.
- Không thể tải Python, có thể thử lại.

Không khiến người chơi nhầm rằng chương trình đang chạy khi thực tế chỉ đang preload.

### React lifecycle

Kiểm tra `useDroneRuntime.ts` và nơi khởi tạo Game Core.

Đảm bảo:
- Preload được gọi đúng thời điểm.
- React Strict Mode không tạo hai Worker.
- Không tạo Worker lặp lại khi component rerender.
- Không có race condition khi component unmount trong lúc preload.

---

# PHẦN B – SỬA TAB VÀ AUTOCOMPLETE

## 5. Lỗi Tab

Hiện tại Tab có thể thực hiện indentation thay vì chấp nhận autocomplete.

Nguyên nhân cần kiểm tra: `indentWithTab` và autocomplete keymap có thể đang cạnh tranh quyền xử lý phím Tab.

### Hành vi bắt buộc

| Trạng thái | Phím Tab |
|---|---|
| Autocomplete đang mở | Chấp nhận suggestion đang chọn |
| Không có autocomplete | Indent |
| Chọn nhiều dòng | Indent nhiều dòng |
| Shift + Tab | Dedent |
| Autocomplete không có suggestion | Indent bình thường |

### Cách triển khai

Kiểm tra CodeMirror autocomplete API và sử dụng `completionStatus(view.state)` kết hợp `acceptCompletion(view)`.

Có thể triển khai custom Tab handler:

```ts
const smartTab = {
  key: "Tab",
  run(view) {
    if (completionStatus(view.state)) {
      return acceptCompletion(view);
    }

    return indentWithTab.run(view);
  }
};
```

Đây chỉ là hướng triển khai. Hãy kiểm tra đúng API của phiên bản CodeMirror hiện tại trước khi sử dụng.

Không để `indentWithTab` chạy trước khi autocomplete có cơ hội xử lý Tab.

## 6. Hoàn thiện Autocomplete

Hiện tại autocomplete chủ yếu lấy tên Game API từ Registry.

Điều này chưa đủ để hỗ trợ Python và Game API.

Hãy xây dựng completion source thống nhất dựa trên các dữ liệu thực tế của dự án.

### Các nhóm suggestion

**A. Game API**

Ví dụ:

```python
move(
harvest()
can_harvest()
plant(
```

Suggestion phải lấy từ Game API Registry.

Thông tin hiển thị:
- Tên API.
- Arguments.
- Mô tả.
- Return type.
- Trạng thái unlocked/locked.
- Điều kiện unlock nếu bị khóa.

**B. Direction constants**

```python
North
East
South
West
```

**C. Namespace và namespace members**

Ví dụ:

```python
Entities.
Grounds.
Items.
```

Chỉ đưa vào autocomplete các namespace/member thực sự tồn tại trong runtime và Game API Registry.

**D. Python built-ins**

Ví dụ:

```python
print()
range()
len()
enumerate()
```

**E. Python keywords**

Ví dụ:

```python
for
while
if
else
elif
in
not
and
or
True
False
None
def
return
```

Không tạo suggestion cho những thành phần không thực sự được hỗ trợ.

### Context-aware completion

Autocomplete phải nhận biết vị trí con trỏ.

Ví dụ:

```python
move(Nor
```

Gợi ý `North`.

```python
plant(Entities.Ca
```

Gợi ý các entity hợp lệ bắt đầu bằng `Ca`.

```python
for step in ran
```

Gợi ý `range()`.

Không hiển thị suggestion Game API trong:
- Comment.
- String literal.
- Những vị trí không phù hợp với Python syntax.

Phải hỗ trợ autocomplete sau dấu chấm `.`.

### Locked API

API bị khóa vẫn có thể xuất hiện trong suggestion nhưng phải hiển thị trạng thái Locked và điều kiện mở khóa.

Khi chọn một API bị khóa:
- Không được tự động thực thi.
- Có thể chèn tên API vào editor.
- Người chơi phải nhận biết API chưa được unlock.

Không được để autocomplete chỉ chứa những API đã unlock, vì như vậy người chơi không biết mình có thể mở khóa những chức năng nào trong tương lai.

---

# PHẦN C – XÁC MINH VÀ SỬA VÒNG LẶP PYTHON

## 7. Vấn đề `for step in range(3)`

Người chơi phản ánh rằng:

```python
for step in range(3):
    move(North)
```

Có vẻ không thực sự thực hiện đủ ba lần.

Không được vội kết luận lỗi nằm ở Python `range()`.

Hãy kiểm tra toàn bộ execution pipeline:

1. Python parser/interpreter.
2. Python Worker.
3. Python-to-JavaScript bridge.
4. Game API dispatch.
5. Game Core.
6. Animation.
7. Worker nhận phản hồi action.
8. Python tiếp tục vòng lặp.

### Các tình huống bắt buộc kiểm tra

```python
for step in range(3):
    print(step)
```

Kết quả phải có đúng:

```text
0
1
2
```

Kiểm tra Game API:

```python
for step in range(3):
    move(North)
```

Phải gọi `move()` đúng ba lần.

Kiểm tra vòng lặp lồng nhau:

```python
for x in range(2):
    for y in range(3):
        print(x, y)
```

Phải có sáu kết quả.

Kiểm tra vòng lặp có nhiều Game API action:

```python
for step in range(3):
    move(North)
    move(East)
```

Phải có đúng sáu action, thực hiện tuần tự.

### Kiểm tra các nguyên nhân có thể gây lỗi

- Worker RPC trả kết quả sai.
- Message ID bị ghi đè.
- Action response bị gửi nhầm request.
- Worker nhận response trễ hoặc trùng.
- Action timeout.
- Stop làm vòng lặp kết thúc sai.
- Promise/animation chưa hoàn thành nhưng Python đã tiếp tục.
- Lỗi tại farm boundary/wrap-around.
- Drone di chuyển đúng nhưng animation không thể hiện rõ.
- Runtime namespace bị reset giữa các action.

### Farm mặc định

Kiểm tra `DEFAULT_FARM_BOUNDS`.

Nếu farm mặc định vẫn là 2x2, hãy cân nhắc tăng lên 4x4 để dễ quan sát chương trình lặp.

Tuy nhiên:
- Phải kiểm tra FarmScene, renderer và collision/bounds trước.
- Không chỉ đổi hằng số nếu các thành phần khác đang hardcode kích thước 2x2.
- Không được làm sai logic wrap-around.
- Farm state phải đồng nhất giữa renderer và Game Core.

### Chương trình mẫu

Đổi ví dụ mặc định sang chương trình dễ quan sát:

```python
for step in range(3):
    print("Step:", step + 1)
    move(North)
```

Không sử dụng ví dụ nhiều action liên tiếp gây wrap-around khó quan sát nếu mục đích là minh họa vòng lặp cơ bản.

### Action counter

Cân nhắc bổ sung số lượng Game API action đã hoàn thành trong mỗi lần Run.

Ví dụ:

```text
Actions: 3 / 3
```

Counter chỉ tăng khi action thực sự hoàn tất thành công, không tăng khi chỉ dispatch hoặc validation thất bại.

---

# PHẦN D – SỬA RUN BUDGET VÀ GAME API VALIDATION

## 8. Lỗi Budget

Có nguy cơ API tiêu hao Run Budget trước khi kiểm tra đầy đủ điều kiện unlock.

Ví dụ:

```python
plant(Entities.Carrot)
```

Người chơi đã unlock `plant()` nhưng chưa unlock `Carrot`.

Nếu handler kiểm tra entity unlock sau khi Budget đã bị trừ, action thất bại nhưng vẫn tiêu hao budget.

Điều này không đúng với nguyên tắc: API bị từ chối không tiêu hao budget.

### Yêu cầu

Thiết kế pipeline:

1. Kiểm tra API có tồn tại.
2. Kiểm tra API đã unlock.
3. Validate arguments.
4. Validate entity/target unlock.
5. Validate trạng thái farm.
6. Kiểm tra action limit.
7. Consume budget.
8. Thực thi handler.
9. Chờ animation hoàn thành.
10. Trả kết quả cho Python.

Không consume budget trước khi hoàn thành validation.

Không để handler tự thực hiện các validation unlock quan trọng sau khi budget đã bị trừ.

### Test bắt buộc

- API không tồn tại: không trừ budget.
- API chưa unlock: không trừ budget.
- Arguments sai: không trừ budget.
- Entity chưa unlock: không trừ budget.
- Target không hợp lệ: không trừ budget.
- API hợp lệ: trừ budget đúng một lần.
- Animation thất bại: xử lý budget nhất quán và có thông báo lỗi.

Không được consume budget hai lần cho cùng một action.

---

# PHẦN E – WORKER LIFECYCLE VÀ RESOURCE CLEANUP

## 9. Kiểm tra lifecycle

Hiện tại cần phân biệt rõ:

- Stop chương trình.
- Reset namespace.
- Reset runtime.
- Dispose Worker.

Không được dùng Stop thay cho Dispose.

### Yêu cầu

Thiết kế các thao tác riêng:

```ts
preload()
run(code)
stop()
dispose()
```

Ý nghĩa:

- `preload()`: khởi tạo Worker/Pyodide nếu chưa có.
- `run(code)`: chạy code trong namespace mới.
- `stop()`: ngắt chương trình hiện tại, giữ runtime để Run lại.
- `dispose()`: giải phóng Worker và tài nguyên khi thực sự rời khỏi game.

Kiểm tra:
- React Strict Mode.
- Component mount/unmount.
- Preload đang chạy khi unmount.
- Run đang chạy khi unmount.
- Worker đang chờ animation khi Stop.
- Worker khởi tạo thất bại.
- Worker crash.
- Run mới bắt đầu khi Run cũ chưa kết thúc.

Không terminate Worker sau mỗi lần Run.

Không tạo memory leak.

---

# PHẦN F – RESEARCH TREE VÀ TÀI LIỆU

## 10. Không khóa Python syntax theo progression

Hiện tại Python syntax được hỗ trợ ngay từ đầu, nhưng Research Tree có mô tả mở khóa vòng lặp.

Điều này mâu thuẫn với quyết định kiến trúc.

Yêu cầu:
- Giữ `for`, `while`, `if`, `range()` hoạt động ngay từ đầu.
- Không khóa cú pháp Python.
- Cập nhật mô tả Research Tree.
- Research Node có thể mở khóa Game API, nâng cấp gameplay hoặc hướng dẫn, nhưng không được mô tả như điều kiện cho phép dùng cú pháp Python.

Kiểm tra `research-tree.ts` và các lesson liên quan.

---

# PHẦN G – TESTING VÀ QUALITY GATE

## 11. Unit tests

Bổ sung hoặc sửa test cho:

- Runtime preload.
- Preload gọi nhiều lần.
- Run trong lúc preload.
- Retry sau lỗi preload.
- Không tạo nhiều Worker.
- Stop trong lúc preload.
- Stop trong lúc action đang chạy.
- Dispose.
- React Strict Mode.
- Game API validation.
- Run Budget.
- Autocomplete.
- Tab/Shift+Tab.
- Locked API suggestions.
- Namespace completions.
- Python built-ins.
- Range loops.

## 12. Integration tests

Ưu tiên test thực tế với Pyodide.

Không chỉ dùng CPython local để kết luận runtime hoạt động chính xác.

Kiểm tra:

1. Pyodide khởi tạo trong Web Worker.
2. Python code chạy được.
3. `range(3)` chạy đủ ba lần.
4. `print()` hiển thị đúng output.
5. Ba lần `move()` thực hiện tuần tự.
6. Farm state được giữ sau Run.
7. Namespace được reset giữa hai lần Run.
8. Stop hoạt động khi action đang chờ animation.
9. Run tiếp theo vẫn hoạt động sau Stop.
10. Không có deadlock hoặc message race.

## 13. Chạy quality gates

Thực hiện các lệnh phù hợp với cấu trúc repository:

```bash
pnpm install
pnpm --filter @verdant/web test
pnpm typecheck
pnpm build
pnpm lint
```

Nếu command không tồn tại hoặc package script khác tên, kiểm tra `package.json` và sử dụng command chính xác.

Không được tuyên bố test pass nếu chưa thực sự chạy.

Nếu môi trường không hỗ trợ SharedArrayBuffer, COOP/COEP hoặc Pyodide:
- Ghi rõ giới hạn môi trường.
- Không giả lập kết quả thành công.
- Cung cấp hướng dẫn kiểm thử trên trình duyệt phù hợp.

---

# PHẦN H – CẬP NHẬT DOCUMENTATION VÀ PULL REQUEST

## 14. Documentation

Cập nhật tài liệu:
- `docs/PYTHON_RUNTIME.md`
- `GAME_API.md`
- Các tài liệu liên quan đến editor, progression nếu có.

Đảm bảo mô tả đúng:
- Runtime preload.
- Runtime lifecycle.
- Python namespace.
- Worker RPC.
- Action sequencing.
- Game API Registry.
- Autocomplete.
- Run Budget.
- COOP/COEP.

## 15. Pull Request

Cập nhật PR #3 để phản ánh đúng implementation mới.

PR cần có:
- Summary.
- Những lỗi đã sửa.
- Kiến trúc runtime.
- API đã hỗ trợ.
- Test đã chạy.
- Test chưa chạy.
- Known limitations.
- Hướng dẫn kiểm thử.

Không merge PR.

---

# PHẦN I – THỨ TỰ TRIỂN KHAI

Thực hiện theo thứ tự:

**Phase 1 – Runtime preload**
- Preload API.
- Runtime status.
- UI status.
- Race condition và retry.

**Phase 2 – Editor**
- Smart Tab.
- Completion source.
- Namespace/member autocomplete.
- Python built-ins và keywords.
- Locked API suggestions.

**Phase 3 – Execution correctness**
- Kiểm tra range loops.
- Worker RPC.
- Action sequencing.
- Farm boundary.
- Action counter.
- Sửa ví dụ mặc định.

**Phase 4 – Game Core**
- Sửa validation pipeline.
- Sửa Run Budget.
- Thêm test.

**Phase 5 – Lifecycle**
- Stop/dispose.
- React Strict Mode.
- Worker cleanup.

**Phase 6 – Documentation và verification**
- Chạy toàn bộ quality gates.
- Cập nhật PR.
- Commit các thay đổi theo nhóm logic.

Không cần hỏi lại tôi trước khi triển khai từng phase. Hãy tự kiểm tra repository và thực hiện công việc.

---

# PHẦN J – BÁO CÁO KẾT QUẢ

Sau khi hoàn tất, hãy báo cáo:

1. Root cause của từng lỗi.
2. Các file đã thay đổi.
3. Những chức năng đã triển khai.
4. Cách preload hoạt động.
5. Cách autocomplete và Tab hoạt động.
6. Kết quả xác minh `range(3)`.
7. Kết quả kiểm thử Game API và Run Budget.
8. Kết quả unit test/integration test.
9. Kết quả typecheck/build/lint.
10. Các vấn đề chưa giải quyết.
11. Commit hash mới.
12. Link PR #3.

**Tiêu chí quan trọng nhất:** Không chỉ làm cho code compile. Hãy đảm bảo Python Runtime thực sự hoạt động đúng trong trình duyệt, người chơi có thể bắt đầu lập trình ngay khi truy cập game, và editor có trải nghiệm autocomplete/Tab đáng tin cậy.

## 7. Tài liệu tham chiếu trong repository
- [README](../README.md)
- [Python Runtime](PYTHON_RUNTIME.md)
- [Game API](GAME_API.md)
- [Technology Stack](TECH-STACK.md)
- [Layer Architecture](LAYER-ARCHITECTURE.md)

> **Lưu ý về tài liệu:** README phần “Current implementation status” đã được cập nhật theo runtime, nhưng dòng “Status” cuối README và một số đoạn trong TECH-STACK / LAYER-ARCHITECTURE / ROADMAP vẫn còn mô tả trạng thái cũ (chưa có Python runtime hoặc chỉ chạy DSL). Báo cáo này phản ánh trạng thái trên `main` theo PR #3/#4 và tài liệu `PYTHON_RUNTIME.md`, `GAME_API.md`, không lấy các đoạn mô tả cũ làm trạng thái hiện hành.
