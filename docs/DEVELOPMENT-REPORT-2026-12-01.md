# Verdant — Báo cáo phát triển 01/12/2026

> **Branch:** `main`  
> **Implementation baseline:** [`71e4e7a`](https://github.com/YozoraRei/Verdant/commit/71e4e7a70bb6ba8cc2eb90e9cb8a98d299311231)  
> **Integration:** PR [#5 — Review/claude implementation](https://github.com/YozoraRei/Verdant/pull/5) đã merge vào `main` ngày 2026-12-01 16:36 UTC.  
> **Phạm vi:** ghi nhận implementation sandbox đã được tích hợp và đánh giá những giới hạn còn tồn tại. Báo cáo không khẳng định các quality gate đã chạy thành công.

## 1. Tóm tắt

Trong ngày 01/12, Verdant chuyển từ nền tảng editor/runtime và Game Core sang một sandbox có thể thử farm simulation trực quan hơn:

- FarmScene nhận FarmSnapshot và hiển thị ground/entity theo trạng thái mô phỏng.
- Bổ sung placeholder meshes cho Grass, Bush, Tree, Carrot, Pumpkin/dead pumpkin, Sunflower và Cactus.
- Tạm thời mở tất cả research node và cấp inventory lớn để có thể thử các API/crop mà không cần grind.
- Thay script mặc định bằng crop tour có helper di chuyển, trồng/thu hoạch và ví dụ Python cơ bản.
- Xóa automated tests, E2E script và workflow CI theo yêu cầu trong phiên triển khai.

Các thay đổi trên đã được merge vào `main` qua PR #5. Đây là **sandbox kỹ thuật**, không phải progression/economy hoàn chỉnh dành cho người chơi.

## 2. Implementation được tích hợp

### 2.1. Farm renderer

- `FarmScene` nhận `farm: FarmSnapshot` từ Game Core.
- Ground cap đổi giữa grassland/soil theo tile state.
- Entity được biểu diễn bằng primitive Babylon meshes.
- Farm grid dùng cùng `DEFAULT_FARM_BOUNDS` với Game Core.

Giới hạn: model vẫn là hình khối placeholder; chưa có asset pipeline hay growth animation hoàn chỉnh. Nhánh render dead pumpkin hiện vẫn dùng material pumpkin dù material dead đã được khai báo.

### 2.2. Sandbox và progression

- `INITIAL_UNLOCKED_NODES` bao gồm toàn bộ research node.
- `ProgressionState.unlock()` bỏ qua parent prerequisite trong sandbox.
- Research cost chỉ hiển thị, chưa trừ tài nguyên.
- `useDroneRuntime.ts` khởi tạo inventory thử nghiệm lớn để tránh softlock khi khám phá API.

Cấu hình này phải được tách khỏi player profile trước khi triển khai onboarding/progression thật.

### 2.3. Python crop tour

Script mặc định thử:
- Harvest Grass.
- Plant/harvest Bush và Tree.
- Till soil, plant/harvest Carrot, Pumpkin, Sunflower và Cactus.
- Dùng fertilizer stock để rút ngắn thời gian tăng trưởng.
- Thực hành list comprehension, phép tính, `sum()`, `len()`, `print()`, world size và inventory query.

Script là demo thủ công, chưa được browser smoke-test trong lượt xác minh này. Pumpkin có xác suất chết; demo chưa có retry/recovery hoặc báo cáo kết quả từng bước đủ rõ. Một cây Sunflower/Cactus/Pumpkin không kiểm tra các cơ chế nhóm như bonus/chain/giant pumpkin.

### 2.4. Test và CI

PR #5 đã xóa test files, E2E runtime script và workflow CI. Tại `main` hiện tại:
- Không còn automated test/spec/E2E files trong repository tree.
- Root và web package không có test script.
- Không có workflow quality/E2E còn lại.

Đây là thay đổi có chủ đích theo yêu cầu phiên làm việc, nhưng làm mất regression protection. Không ghi nhận “tests passed”.

## 3. Pull Request và commit

- PR [#5 — Review/claude implementation](https://github.com/YozoraRei/Verdant/pull/5): merged.
- Merge commit: [`71e4e7a`](https://github.com/YozoraRei/Verdant/commit/71e4e7a70bb6ba8cc2eb90e9cb8a98d299311231).
- Các commit triển khai chính: [`3d7592c`](https://github.com/YozoraRei/Verdant/commit/3d7592c68196789604b6c0e72637b7ec07f0c416), [`9325c8c`](https://github.com/YozoraRei/Verdant/commit/9325c8c2768c9e10aabe465b7418d7c190d18bdb), [`a1162fd`](https://github.com/YozoraRei/Verdant/commit/a1162fd90123075c4c897f39bec35c29912fb20c), [`c1d9890`](https://github.com/YozoraRei/Verdant/commit/c1d98907f6948d64847f861ac6a0f5263d85adef), [`8bc4edb`](https://github.com/YozoraRei/Verdant/commit/8bc4edbd2c381cdc65a6defaffc3931dee6b627a).
- Báo cáo này ghi nhận trạng thái sau merge; không còn mô tả branch triển khai là chưa merge.

## 4. Chưa xác minh

Trong lần cập nhật báo cáo này chưa chạy:
- Browser smoke test cho crop tour.
- Visual QA FarmScene và entity models.
- `pnpm typecheck`.
- `pnpm lint`.
- `pnpm build`.

Việc các scripts có mặt trong repository không chứng minh chúng đã pass. Cần chạy trên đúng commit trước khi đánh dấu verified.

## 5. Những phần còn thiếu so với mục tiêu Verdant

- Lesson/mission system có mục tiêu học tập, nhiệm vụ và state-based completion evaluator.
- Fairy AI tutor.
- Player accounts, authentication, profile và durable persistence.
- Server-authoritative validation cho mission completion, inventory và score.
- Leaderboard/achievements có kết quả được server xác minh.
- Player-facing research progression và economy đã cân bằng.
- Automated regression tests, browser E2E và CI.
- Hoàn thiện visual assets, animation và browser QA.

## 6. Đánh giá và hướng tiếp theo

`main` hiện phù hợp để tiếp tục phát triển sandbox kỹ thuật. Chưa nên gọi đây là MVP giáo dục hoàn chỉnh.

Ưu tiên đề xuất:
1. Khôi phục automated tests và browser E2E; bật CI quality gates.
2. Chạy crop tour trên browser, sửa dead pumpkin material và kiểm tra đồng bộ FarmSnapshot.
3. Tách sandbox inventory/unlock-all khỏi cấu hình player.
4. Xác minh lại TFWR costs/yields/research mapping.
5. Làm một lesson/mission end-to-end có điều kiện hoàn thành kiểm chứng được.
6. Chỉ sau đó mở rộng curriculum, Fairy, backend và leaderboard.

## 7. Tài liệu hiện hành

- [Project Status & Gap Analysis](PROJECT-STATUS-AND-GAP-ANALYSIS.md) — đánh giá chuẩn hiện tại.
- [Roadmap](ROADMAP.md)
- [Layer Architecture](LAYER-ARCHITECTURE.md)
- [Technology Stack](TECH-STACK.md)
- [Game API](GAME_API.md)
- [Python Runtime](PYTHON_RUNTIME.md)
- [TFWR verification matrix](references/tfwr-verification.md)

Các báo cáo 29/11 và 30/11 được giữ như historical snapshots, không dùng làm nguồn mô tả trạng thái hiện tại.
