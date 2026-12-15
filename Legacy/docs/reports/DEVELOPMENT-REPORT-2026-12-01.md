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

## 8. Prompt chính đã sử dụng

- Prompt 1:
# Task: Implement TFWR-Aligned Game API, Game Mechanics & Crop Placeholder Models for Verdant

You are working on the Verdant project. I will provide you with a ZIP archive containing the current repository.

Your task is to inspect the existing codebase and continue implementing the game system, focusing exclusively on these three areas:

1. Game API
2. Game Mechanics
3. Crop Placeholder Models

The implementation must closely follow **The Farmer Was Replaced (TFWR)**.

This is an implementation task, not a redesign task.

---

## 1. Core Requirements

### 1.1. TFWR Compatibility Is Mandatory

All Game APIs and Game Mechanics must be based on verified TFWR behavior.

You MUST NOT:
- Invent new Game APIs.
- Invent new gameplay mechanics.
- Introduce mechanics inspired by other farming games.
- Change TFWR behavior to make implementation easier.
- Assume an API exists without verifying it.
- Create additional gameplay features based on your own interpretation.

If a mechanic or API cannot be verified from reliable TFWR references, do not implement it as an established TFWR feature.

Clearly distinguish between:
- Verified TFWR behavior.
- Existing Verdant implementation.
- Missing functionality.
- Unverified functionality.

When uncertain, investigate further rather than guessing.

### 1.2. Research Before Implementation

Research TFWR's actual Game API and gameplay behavior using reliable sources, prioritizing:

- Official TFWR documentation and in-game documentation.
- TFWR official or developer-maintained references.
- TFWR community wiki.
- Verified community API references and repositories.

For every API and mechanic, verify:
- Exact API name.
- Parameters.
- Return value.
- Preconditions.
- Side effects.
- Error behavior.
- Relevant unlock requirements.
- Related game mechanics.

Do not use outdated API references without checking whether they are still valid.

### 1.3. Respect the Existing Repository

Before writing code:

1. Inspect the repository structure.
2. Identify the existing game engine and related modules.
3. Identify existing Game APIs.
4. Identify existing crop/entity models.
5. Identify existing gameplay logic.
6. Identify incomplete implementations and inconsistencies.

Preserve the existing architecture and coding conventions wherever possible.

Do not rewrite unrelated modules or introduce unnecessary dependencies.

---

## 2. Game API Implementation

Implement the TFWR Game API based on verified references.

Organize APIs according to their actual gameplay responsibilities, such as:

- Movement
- Farming
- Entity and Ground Inspection
- Measurement
- Inventory and Resources
- Items
- Time and Simulation
- Unlocks and Upgrades
- Drones and Automation
- Utility Functions

These are organizational categories, not permission to invent APIs within them.

For every implemented API, ensure:

- Correct function signature.
- Correct parameter validation.
- Correct return values.
- Correct state changes.
- Correct interaction with game mechanics.
- Correct error and edge-case handling.
- Compatibility with the existing Verdant execution environment.

Maintain TFWR naming conventions and exposed constants wherever applicable.

Do not create alternative APIs merely because they are easier to implement.

---

## 3. Game Mechanics Implementation

Implement the actual TFWR gameplay mechanics.

Research and implement applicable mechanics for:

- Movement and farm boundaries.
- Ground types and tilling.
- Planting and harvesting.
- Crop growth and maturity.
- Crop-specific growth conditions.
- Resource consumption and production.
- Water and fertilizer.
- Crop interaction and adjacency.
- Special crop behaviors.
- Unlock and upgrade dependencies.
- Drone-related mechanics, if supported by the current implementation scope.

Pay particular attention to mechanics that are unique to individual crops.

Examples include:

- Tree growth and neighboring tree effects.
- Pumpkin death, merging and giant pumpkin behavior.
- Sunflower petals and Power generation.
- Cactus size, sorting and chain harvesting.

These examples must follow verified TFWR rules, not simplified interpretations.

Do not implement a mechanic merely because it appears in this list. Verify its actual rules first.

---

## 4. Crop Placeholder Models

Implement or complete the data models for all relevant TFWR crops and entities.

The model must represent actual gameplay properties and support their corresponding mechanics.

Inspect the existing implementation before deciding whether to extend or replace a model.

At minimum, investigate the following crop/entity categories:

- Grass
- Bush
- Tree
- Carrot
- Pumpkin
- Sunflower
- Cactus

Also investigate relevant special entities and states, including:

- Dead Pumpkin
- Hedge
- Treasure
- Other entities required by the verified gameplay API.

For each crop/entity, implement the properties required by its actual behavior, including where applicable:

- Entity identifier.
- Ground compatibility.
- Growth state.
- Growth timing.
- Harvest conditions.
- Harvest output.
- Resource costs.
- Crop-specific properties.
- Special behavior state.
- Unlock dependencies.

Do not assume that every entity is a plant or follows the same growth lifecycle.

Avoid forcing all entities into an identical crop model if their actual gameplay behavior differs.

Use reusable models and behavior abstractions where appropriate, without sacrificing TFWR compatibility.

---

## 5. Implementation Constraints

- Work directly within the provided repository.
- Use the existing technology stack.
- Follow existing code conventions.
- Avoid unnecessary architectural changes.
- Do not implement frontend features.
- Do not implement new quests, levels, tutorials or educational content.
- Do not implement Fairy or AI functionality.
- Do not add unrelated backend features.
- Do not introduce new gameplay mechanics.
- Do not replace existing functionality without a clear technical reason.

The scope is strictly limited to Game API, Game Mechanics and Crop Placeholder Models.

---

## 6. Testing and Validation

Add or update tests for all implemented functionality.

Tests must verify actual TFWR behavior, not merely whether functions execute without errors.

Cover:

- API input validation.
- API return values.
- State transitions.
- Crop growth.
- Harvest conditions.
- Resource changes.
- Ground compatibility.
- Crop-specific mechanics.
- Boundary conditions.
- Invalid actions.
- Interaction between multiple mechanics.

Where possible, use verified TFWR examples as behavioral test cases.

Do not mark a feature as complete if its behavior has not been validated.

---

## 7. Expected Deliverable

Implement the code directly in the repository.

Do not respond with only a proposal, architecture document, implementation plan or pseudocode.

The final result must contain actual code changes.

Keep the scope limited to the requested three areas.

Do not spend time producing lengthy explanations or documentation unrelated to the implementation.

At completion, provide only a concise implementation summary containing:

1. Game APIs implemented.
2. Game Mechanics implemented.
3. Crop/Entity Models implemented.
4. Tests added or updated.
5. Remaining unsupported or unverified TFWR features.

Clearly identify any functionality that could not be verified or implemented.

**Final principle: TFWR fidelity takes priority over feature quantity. Do not invent anything to fill implementation gaps.**

