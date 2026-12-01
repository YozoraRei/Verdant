# Verdant — Báo cáo phát triển 01/12/2026

> **Repository:** [YozoraRei/Verdant](https://github.com/YozoraRei/Verdant)  
> **Branch kiểm tra:** `review/claude-implementation`  
> **Mốc mới nhất được kiểm tra:** commit [`8bc4edb`](https://github.com/YozoraRei/Verdant/commit/8bc4edbd2c381cdc65a6defaffc3931dee6b627a) — 01/12/2026 16:03:25 UTC (23:03:25, giờ Việt Nam).  
> **So sánh với:** `main` tại merge base [`7f0ddd8`](https://github.com/YozoraRei/Verdant/commit/7f0ddd86f47530872d89d24abc6682ebaf28b6f7).  
> **Phạm vi:** thay đổi hiện có trên branch triển khai, tập trung vào Farm renderer, sandbox gameplay, dữ liệu mô phỏng, Python demo và việc loại bỏ automated tests. Báo cáo không đại diện cho trạng thái của `main`.

## 1. Tình trạng tổng quan trên branch

Tại thời điểm kiểm tra, `review/claude-implementation` đang **ahead of `main` 5 commits, behind 0 commits**. Các thay đổi chưa được merge vào `main`; `main` không bị thay đổi bởi loạt commit này.

Mục tiêu của lượt triển khai ngày 01/12 là chuyển phần farm simulation từ trạng thái chủ yếu được quản lý trong Game Core sang có biểu hiện trực quan trong FarmScene, đồng thời tạo một sandbox thuận tiện để thử các entity và Game API đã mô phỏng.

Các thay đổi chính:

- Kết nối `FarmSnapshot` từ Game Core tới Babylon.js FarmScene.
- Hiển thị mô hình đơn giản cho các entity đang có trong farm state.
- Bật chế độ sandbox: mở sẵn toàn bộ research node và cấp lượng tài nguyên thử nghiệm lớn.
- Đổi Python script mặc định thành chương trình tham quan các loại cây/entity và thực hành một số cấu trúc Python.
- Xóa automated tests, E2E verification script và workflow CI theo yêu cầu của phiên làm việc.

**Lưu ý:** branch hiện là môi trường sandbox/đánh giá implementation, chưa phải cấu hình progression và economy dành cho người chơi cuối.

## 2. Tính năng và thay đổi hiện có

### 2.1. FarmScene — kết nối Farm State với hình ảnh 3D

- `App.tsx` truyền `farm` snapshot vào `FarmScene`.
- `FarmScene` đồng bộ snapshot từ Game Core trước mỗi frame render; khi snapshot thay đổi, các model entity trên tile được tạo lại theo trạng thái mới.
- Bổ sung soil surface và chuyển đổi hiển thị giữa grass cap và soil cap theo ground type của từng tile.
- Bổ sung primitive Babylon.js cho các entity: Grass, Bush, Tree, Carrot, Pumpkin/dead-pumpkin, Sunflower và Cactus.
- Model entity hiện được tạo từ các hình khối cơ bản như sphere, cylinder và box; chưa phải asset 3D hoàn thiện.
- Entity chưa trưởng thành hiện được scale nhỏ hơn (0.78); đây là biểu diễn đơn giản, chưa phải hệ thống animation theo từng growth stage.

**Giới hạn đã xác định trong code hiện tại:**
- Nhánh render `pumpkin` và `dead-pumpkin` vẫn cùng gán material `pumpkin`. Material `dead` đã được khai báo nhưng chưa được nối vào nhánh dead pumpkin. Commit `8bc4edb` vì vậy chưa giải quyết triệt để khác biệt hình ảnh của dead pumpkin.
- Carrot hiện chỉ có phần root, chưa có lá; Cactus và Sunflower cũng đang là model tối giản.
- Chưa có kết quả browser visual QA để xác nhận tỷ lệ, hướng model, vị trí trên tile và đồng bộ trong các tình huống gameplay thực tế.

### 2.2. Game Core và Farm Simulation

Các thay đổi trên branch chạm tới những phần sau:

- Mở rộng `farm-entities.ts`, `farm-state.ts`, `items.ts` và API definitions/types.
- Bổ sung các module `naming.ts`, `rng.ts`, `ticks.ts` cho xử lý tên, random source và tick/time.
- Điều chỉnh Game Core, API registry, drone state/controller và Python bootstrap.
- Bổ sung tài liệu đối chiếu cơ chế TFWR tại `docs/references/tfwr-verification.md`.

Tài liệu verification phân loại cơ chế theo mức độ xác minh, bao gồm các nội dung còn suy luận/chưa xác minh và các nhóm chưa triển khai. Không nên hiểu việc có tên API hoặc entity trong registry là bằng chứng mọi gameplay behavior của TFWR đã hoàn chỉnh.

Một số nhóm được tài liệu ghi rõ là chưa triển khai gồm polyculture/`get_companion`, multi-drone, Hedge/Treasure/Dinosaur, infection, hats, một số world/runtime control API và upgrade levels.

### 2.3. Research Tree và Progression — Temporary Sandbox Mode

- `INITIAL_UNLOCKED_NODES` hiện được tạo từ toàn bộ `RESEARCH_NODES`, vì vậy sandbox khởi tạo với tất cả research node đã mở.
- `ProgressionState.unlock()` không yêu cầu parent prerequisite trong chế độ hiện tại.
- Comment trong code đánh dấu rõ đây là **TEMPORARY SANDBOX MODE**.
- Code cũng ghi chú cần khôi phục parent/cost checks sau khi cân bằng research tree, economy và lesson progression.

Đây là thay đổi có chủ đích để thử API và entity, không phải thiết kế progression cuối cùng. Chi phí research chưa được trừ khỏi inventory.

### 2.4. Inventory — tài nguyên thử nghiệm

`useDroneRuntime.ts` khởi tạo FarmState với lượng tài nguyên lớn:

| Resource | Số lượng ban đầu |
|---|---:|
| Hay | 20,000 |
| Wood | 20,000 |
| Carrot | 20,000 |
| Pumpkin | 5,000 |
| Cactus | 1,000 |
| Gold | 1,000 |
| Bone | 1,000 |
| Power | 1,000 |
| Water | 1,000 |
| Fertilizer | 1,000 |
| Weird Substance | 1,000 |

Đây là test inventory để tránh phải grind tài nguyên khi thử gameplay. Comment trong code ghi rõ cần thay bằng starting economy đã cân bằng khi chi phí crop/research được xác minh.

### 2.5. Python default program — Sandbox crop tour

Script mặc định trong `App.tsx` được thay bằng chương trình tham quan farm:

- Có helper `go_to(x, y)` dùng `get_pos_x()`, `get_pos_y()` và `move()` để di chuyển.
- Thử harvest Grass.
- Thử trồng và harvest Bush, Tree, Carrot, Pumpkin, Sunflower và Cactus.
- Tilling trước các crop cần soil.
- Dùng Fertilizer trong helper `grow_and_harvest()` để rút ngắn thời gian phát triển trong sandbox.
- Thực hành list comprehension, phép nhân, `sum()`, `len()`, tính average và `print()`.
- In world size và số lượng một số inventory item qua `num_items()`.

Script nhằm tạo một lượt demo có thể quan sát được, không phải lesson/tutorial hoàn chỉnh.

**Chưa xác minh:** script chưa được chạy thực tế trên browser trong lượt triển khai này. Pumpkin có xác suất chết theo mô phỏng và script chưa có retry/recovery logic. Một Pumpkin đơn lẻ không kiểm tra giant pumpkin; một Sunflower không kiểm tra ngưỡng bonus theo nhóm; một Cactus không kiểm tra chain-harvest/sắp xếp cactus.

### 2.6. Automated tests và CI

Theo yêu cầu của phiên làm việc, branch đã xóa:

- 20 file test thuộc các nhóm Game Core, Farm State, Progression, Python Runtime, API registry, editor, renderer và isolation.
- `apps/web/e2e/verify-runtime.mjs`.
- Workflow `.github/workflows/python-runtime-quality-e2e.yml`.
- Các test scripts liên quan trong root và web package; command `test` trong `main.py`.

README và một số tài liệu cũng được cập nhật để mô tả sandbox mode.

Việc xóa tests là thay đổi có chủ đích theo yêu cầu, nhưng đồng nghĩa branch hiện không còn automated regression coverage từ các test đã bị xóa. Không nên xem trạng thái này là quality gate đã pass.

## 3. Giới hạn và trạng thái chưa có

### 3.1. Những phần chưa hoàn thiện trong phạm vi vừa triển khai

- Farm models mới là primitive meshes, chưa có asset art hoàn chỉnh, animation growth stage hoặc visual polish.
- Dead pumpkin material chưa được gắn đúng vào nhánh render.
- Chưa có browser smoke test hoặc screenshot QA cho farm renderer.
- Python crop tour chưa được chạy trên browser; chưa xác nhận toàn bộ API call và thứ tự hành động đều thành công.
- Script chưa xử lý tình huống Pumpkin chết ngẫu nhiên hoặc xác nhận rõ từng bước thành công/thất bại.
- Sandbox inventory và unlock-all không phản ánh economy/progression dành cho player.
- Chi phí research và lesson-completion chưa được kết nối thành progression loop.
- Việc xóa automated tests làm giảm khả năng phát hiện regression trong các thay đổi Game Core/Runtime.

### 3.2. Những phần còn thiếu so với mục tiêu sản phẩm Verdant

- Lesson/mission system có mục tiêu, hướng dẫn, điều kiện hoàn thành và đánh giá kết quả.
- Fairy AI tutor với hint theo ngữ cảnh, giải thích lỗi và hỗ trợ người học.
- Backend authoritative để xác thực tiến độ, inventory, score và kết quả nhiệm vụ.
- Đăng ký/đăng nhập, profile, durable save và đồng bộ tiến trình.
- Leaderboard với kết quả được server xác minh.
- Bộ asset 3D, animation, feedback và polish cho trải nghiệm farm.
- Gameplay balance và progression tương thích mục tiêu học tập cũng như các cơ chế TFWR đã xác minh.
- Quy trình kiểm thử thay thế hoặc quality gates khác trước khi branch được xem xét merge.

### 3.3. Verification chưa thực hiện

Trong lượt cập nhật này chưa có bằng chứng xác nhận các lệnh sau đã chạy thành công trên HEAD hiện tại:

```bash
pnpm typecheck
pnpm lint
pnpm build
```

Chưa có browser run, visual QA hoặc automated test run trên HEAD mới. Do tests đã bị xóa theo yêu cầu, cần đặc biệt tránh ghi nhận “tests passed” cho branch này.

## 4. Pull Requests và trạng thái merge

- Branch: [`review/claude-implementation`](https://github.com/YozoraRei/Verdant/tree/review/claude-implementation).
- Branch đang ahead `main` 5 commits, behind 0 commits tại thời điểm kiểm tra.
- Chưa tìm thấy Pull Request có head branch `review/claude-implementation` trong danh sách PR của repository.
- Chưa merge vào `main`; không có thay đổi nào trong lượt này được ghi trực tiếp lên `main`.

**Khuyến nghị trạng thái:** tiếp tục giữ branch này như sandbox/review branch. Chưa nên merge trước khi sửa dead pumpkin material, chạy browser smoke test, xác minh Python demo và quyết định lại chiến lược automated quality checks.

## 5. Commit history trên branch

Branch hiện có 5 commits ahead of `main`:

1. [`3d7592c`](https://github.com/YozoraRei/Verdant/commit/3d7592c) — `Claude Implementation`.
2. [`9325c8c`](https://github.com/YozoraRei/Verdant/commit/9325c8c2768c9e10aabe465b7418d7c190d18bdb) — `feat: connect farm visuals and add sandbox crop tour`.
3. [`a1162fd`](https://github.com/YozoraRei/Verdant/commit/a1162fd90123075c4c897f39bec35c29912fb20c) — `chore: remove remaining automated test`.
4. [`c1d9890`](https://github.com/YozoraRei/Verdant/commit/c1d98907f6948d64847f861ac6a0f5263d85adef) — `fix: clear dead crops in sandbox tour`.
5. [`8bc4edb`](https://github.com/YozoraRei/Verdant/commit/8bc4edbd2c381cdc65a6defaffc3931dee6b627a) — `fix: render dead pumpkin model material`.

Thời gian của bốn commit triển khai cuối cùng là khoảng 16:01–16:03 UTC ngày 01/12/2026. Báo cáo này được bổ sung sau các commit trên.

## 6. Prompt chính đã sử dụng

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

## 7. Tài liệu tham chiếu trong repository

- [README](../README.md)
- [Game API](GAME_API.md)
- [Python Runtime](PYTHON_RUNTIME.md)
- [Technology Stack](TECH-STACK.md)
- [Roadmap](ROADMAP.md)
- [TFWR fidelity verification matrix](references/tfwr-verification.md)

> **Lưu ý về phạm vi:** báo cáo 30/11 mô tả trạng thái `main` tại commit `2ef3863`. Báo cáo này mô tả branch `review/claude-implementation` tại commit `8bc4edb`; hai báo cáo có phạm vi branch khác nhau. README trên branch có một số đoạn Status cũ chưa đồng bộ với phần Current implementation status và Sandbox mode, vì vậy không dùng riêng dòng Status cuối README làm căn cứ đánh giá implementation.
