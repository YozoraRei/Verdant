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

<!-- Người viết sẽ tự bổ sung prompt chính tại đây. -->

## 7. Tài liệu tham chiếu trong repository
- [README](../README.md)
- [Python Runtime](PYTHON_RUNTIME.md)
- [Game API](GAME_API.md)
- [Technology Stack](TECH-STACK.md)
- [Layer Architecture](LAYER-ARCHITECTURE.md)

> **Lưu ý về tài liệu:** README phần “Current implementation status” đã được cập nhật theo runtime, nhưng dòng “Status” cuối README và một số đoạn trong TECH-STACK / LAYER-ARCHITECTURE / ROADMAP vẫn còn mô tả trạng thái cũ (chưa có Python runtime hoặc chỉ chạy DSL). Báo cáo này phản ánh trạng thái trên `main` theo PR #3/#4 và tài liệu `PYTHON_RUNTIME.md`, `GAME_API.md`, không lấy các đoạn mô tả cũ làm trạng thái hiện hành.
