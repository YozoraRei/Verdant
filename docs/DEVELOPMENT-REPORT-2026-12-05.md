# Verdant — Báo cáo phát triển 05/12/2026

> **Branch:** `main`  
> **Repository:** [YozoraRei/Verdant](https://github.com/YozoraRei/Verdant)  
> **Implementation baseline:** [`16b0e85`](https://github.com/YozoraRei/Verdant/commit/16b0e85949556fb1f17c8c56b3c024612e379b3f)  
> **Integration:** PR [#6 — Feat/bee-flower-system](https://github.com/YozoraRei/Verdant/pull/6) đã merge vào `main` ngày 2026-12-05 lúc 16:50 UTC (23:50 giờ Việt Nam).  
> **Phạm vi:** tổng hợp thay đổi có trong `main` sau PR #6 và các commit liên quan ngày 05/12. Nội dung kỹ thuật được đối chiếu với source code và tài liệu trong repository. Chưa khẳng định các quality gate hoặc kiểm thử runtime đã pass.

## 1. Tóm tắt

Trong ngày 05/12, Verdant mở rộng sandbox farm với hệ sinh thái hoa — ong — tổ ong, đồng thời cải thiện runtime Python, workspace editor và cách mô phỏng thời gian:

- Bổ sung **Bee & Flower System** trong Game Core: hoa có thể được ong tìm đến, thu thập phấn, mang về tổ và thụ phấn cho cây trên đường bay.
- Bổ sung **Beehive** có ong khởi tạo, giới hạn số ong và sức chứa honey; người chơi có thể thu hoạch honey từ tổ.
- Tách **world time** khỏi **execution units**: mô phỏng thế giới chạy theo fixed tick 20 TPS, độc lập với chi phí lệnh Game API.
- Bổ sung workspace-only Python imports để các script trong editor tái sử dụng helper của nhau; hỗ trợ `if __name__ == "__main__"` để tránh chạy gameplay khi import.
- Cải thiện editor workspace: tên script theo Python identifier, xử lý drag/resize theo gesture scale, tạo cửa sổ mới theo vị trí workspace transform.
- Cải thiện FarmScene: điều chỉnh camera/coordinate picking và bổ sung hover inspector hiển thị thông tin ô đất.
- Bổ sung tài liệu về Tick System, Python workspace imports và các hướng điều tra performance.

PR #6 đã được merge vào `main`. Các thay đổi này nâng mức độ hoàn thiện của sandbox kỹ thuật, nhưng chưa đồng nghĩa với việc đã có lesson/progression loop hoặc MVP giáo dục hoàn chỉnh.

## 2. Các thay đổi đã tích hợp

### 2.1. Bee & Flower System

**Game Core**
- Bổ sung ba loại hoa: `flower.red`, `flower.blue`, `flower.yellow`.
- Sunflower cũng được tính là nguồn hoa để ong tìm kiếm và thu thập phấn.
- Bổ sung API `build(beehive)` để xây tổ ong tại vị trí drone.
- Tổ ong mới khởi tạo một bee; cấu trúc Game Core hỗ trợ tối đa ba bee cho mỗi tổ.
- Tổ ong có sức chứa tối đa 5 honey; API harvest có thể thu honey từ tổ khi đã có honey.
- Bee có các trạng thái `IDLE`, `SEARCHING`, `COLLECTING`, `RETURNING`, `POLLINATING`.
- Bee tìm hoa, thu thập phấn, quay về tổ và có thể thụ phấn cho hoa trên đường bay.
- Hoa đã được thụ phấn nhận growth speed multiplier 1.5; sản lượng harvest của entity được thụ phấn nhân đôi theo logic hiện tại.
- Snapshot của farm hiện bao gồm danh sách beehives và bees để renderer/UI có thể hiển thị trạng thái.

**Game API và editor**
- Bổ sung kiểu tham số `building` cho API xây dựng.
- Chuyển cách biểu diễn cây trồng sang các constant trực tiếp như `grass`, `bush`, `carrot`, `tree`, `pumpkin`, `sunflower`, `cactus`; flower dùng namespace `flower`.
- Cập nhật completion engine và Python vocabulary để gợi ý các constant/namespace mới.
- Inventory UI bổ sung tài nguyên Honey.

**Giới hạn cần lưu ý**
- Đây là hệ thống mô phỏng trong Game Core; chưa có bằng chứng về cân bằng gameplay, progression/shop thực tế hoặc kiểm thử nhiều tình huống runtime.
- Cấu hình sandbox hiện vẫn cần được phân biệt với cấu hình onboarding/player progression cuối cùng.

### 2.2. World Tick và Execution Units

Đã tách hai khái niệm thời gian:

- **World tick:** 20 TPS, mỗi tick tương ứng 50 ms; điều khiển tăng trưởng cây, water decay, passive income, bee movement, pollen collection/pollination và honey delivery.
- **Execution units:** chi phí thực thi Game API; action thành công tiêu tốn 200 units, action thất bại và query không miễn phí tiêu tốn 1 unit, query miễn phí tiêu tốn 0.
- `get_time()` phản ánh world time theo giây.
- `get_tick_count()` tiếp tục phản ánh execution units của Run, không phải world tick.
- `WorldTickController` tích lũy thời gian từ `requestAnimationFrame`, giới hạn tối đa 5 tick catch-up mỗi frame.
- Khi tab bị ẩn, accumulator được reset; quay lại tab không mô phỏng thời gian offline.
- World simulation tiếp tục chạy khi Python đang chạy hoặc pause ở step mode; Stop Python không dừng world clock.
- API `clear()` reset farm, beehives, bees, drone position và hai bộ đếm thời gian, đồng thời giữ nguyên số lượng inventory hiện tại.

Chi tiết: [Tick System](TICK-SYSTEM.md).

### 2.3. Python workspace imports

- Cho phép script trong cùng workspace import lẫn nhau bằng `import` hoặc `from ... import ...`.
- Chỉ cho phép import các script có trong workspace hiện tại; external libraries vẫn không khả dụng.
- Module import được cache và khởi tạo tối đa một lần trong mỗi Run.
- Module được import chạy với `__name__` là tên module; script được Run trực tiếp chạy với `__name__ == "__main__"`.
- Starter script được chuyển vào hàm `main()` và gọi qua main guard để có thể import helper mà không tự động chạy toàn bộ farm tour.
- Runtime validation được cập nhật để kiểm tra các module workspace được import.

Chi tiết: [Python Runtime — Workspace script imports](PYTHON_RUNTIME.md).

### 2.4. Editor Workspace và FarmScene

- Tên script dùng Python identifier, không nhập phần mở rộng `.py`; tên phải hợp lệ và không trùng với script khác.
- Run/Step truyền các script khác trong workspace sang Python runtime như module có thể import.
- Drag/resize lưu scale tại thời điểm bắt đầu gesture để tránh sai lệch delta khi workspace zoom thay đổi.
- Pan/zoom được quản lý bằng một workspace transform thống nhất.
- New file được đặt theo viewport và transform hiện tại thay vì dùng vị trí cố định.
- Điều chỉnh FarmScene camera distance/zoom và tọa độ pointer picking theo render buffer.
- Bổ sung hover card cho plot inspector; hover card không nhận pointer input.
- Starter tour có thêm ví dụ trồng ba màu hoa và xây beehive.

### 2.5. Performance investigation notes

Bổ sung [Performance Optimization Notes](PERFORMANCE-OPTIMIZATION-NOTES.md). Tài liệu ghi nhận các điểm cần profiling/đánh giá, gồm:
- Scene setup và số lượng mesh/texture của farm.
- Snapshot synchronization quét tile.
- Farm simulation lặp qua các tile.
- Flower/hive lookup trong bee simulation.
- Allocation nhỏ trong bee renderer.
- Snapshot construction cost.

Đây là **review và kế hoạch tối ưu**, không phải báo cáo rằng performance đã được cải thiện. Tài liệu nêu rõ chưa có browser profiling hoặc benchmark cho các đề xuất này.

## 3. Pull Request và phạm vi thay đổi

- PR [#6 — Feat/bee-flower-system](https://github.com/YozoraRei/Verdant/pull/6): merged.
- Merge commit: [`16b0e85`](https://github.com/YozoraRei/Verdant/commit/16b0e85949556fb1f17c8c56b3c024612e379b3f).
- Branch nguồn: `feat/bee-flower-system`.
- Thay đổi bao gồm Game Core/FarmState, Game API registry và definitions, Python bootstrap/worker/runtime, editor completion/vocabulary, App/editor window, FarmScene, InventoryBar, hook runtime, CSS và tài liệu.
- Tài liệu mới: `docs/TICK-SYSTEM.md`, `docs/PERFORMANCE-OPTIMIZATION-NOTES.md`.
- Tài liệu cập nhật: `docs/PYTHON_RUNTIME.md`.

## 4. Trạng thái xác minh

Trong lần cập nhật báo cáo này, đã đối chiếu source code, PR #6, merge commit và các tài liệu liên quan trên `main`.

**Chưa có bằng chứng đã chạy thành công** các bước sau:
- `pnpm typecheck`
- `pnpm lint`
- `pnpm build`
- Browser smoke test cho Bee & Flower System.
- Kiểm thử tổ ong đầy honey, nhiều tổ/nhiều ong, không có hoa, hoa bị thay thế/thu hoạch và pollination.
- Kiểm thử `clear()` trong lúc bee đang di chuyển hoặc Python đang chạy/step.
- Kiểm thử import nhiều module, import vòng, tên module không hợp lệ và Stop/timeout khi đang import.
- Benchmark world tick, scene initialization, frame time và memory.

Không đánh dấu các mục trên là pass khi chưa thực sự chạy.

## 5. Những phần còn thiếu so với mục tiêu Verdant

Các gap được nêu trong báo cáo 01/12 vẫn cần theo dõi:
- Lesson/mission system có mục tiêu học tập và completion evaluator.
- Fairy AI tutor.
- Player accounts, authentication, profile và durable persistence.
- Server-authoritative validation cho mission completion, inventory và score.
- Leaderboard/achievements có kết quả được server xác minh.
- Player-facing research progression và economy được cân bằng.
- Automated regression tests, browser E2E và CI.
- Hoàn thiện visual assets, animation và browser QA.
- Xác minh gameplay rules và cân bằng Bee & Flower System trong các tình huống thực tế.

## 6. Đánh giá và hướng tiếp theo

Sau PR #6, `main` có thêm một vòng mô phỏng tự động (bee/flower/honey) và runtime time model rõ ràng hơn. Đây là nền tảng tốt để phát triển các bài học về state, conditionals, loops, functions và automation.

Ưu tiên đề xuất:
1. Chạy typecheck, lint và production build trên đúng merge commit.
2. Browser smoke test end-to-end: trồng hoa → ong tìm hoa → thu phấn → pollination → ong về tổ → honey → harvest.
3. Bổ sung automated tests cho bee state machine, flower eligibility, pollination multiplier, honey capacity và reset behavior.
4. Kiểm tra workspace imports trong các trường hợp module dependency và Stop/timeout.
5. Profiling farm 32×32 trước khi triển khai các tối ưu trong Performance Optimization Notes.
6. Tiếp tục khôi phục regression protection/CI trước khi mở rộng thêm gameplay.
7. Sau khi sandbox ổn định, triển khai một lesson/mission có điều kiện hoàn thành được xác minh.

## 7. Tài liệu liên quan

- [README](../README.md)
- [Project Status & Gap Analysis](PROJECT-STATUS-AND-GAP-ANALYSIS.md)
- [Roadmap](ROADMAP.md)
- [Game Design Document](GDD.md)
- [Layer Architecture](LAYER-ARCHITECTURE.md)
- [Technology Stack](TECH-STACK.md)
- [Game API](GAME_API.md)
- [Python Runtime](PYTHON_RUNTIME.md)
- [Tick System](TICK-SYSTEM.md)
- [Performance Optimization Notes](PERFORMANCE-OPTIMIZATION-NOTES.md)

## 8. Prompt / thông tin bổ sung từ người thực hiện

> Điền phần này để hoàn thiện báo cáo theo hoạt động thực tế trong ngày. Các mục dưới đây cố ý để trống; nội dung chưa được cung cấp không được tự suy đoán.

### 8.1. Công việc thực tế đã thực hiện
- [ĐIỀN: Những việc bạn trực tiếp làm ngoài các thay đổi đã ghi nhận từ GitHub]

### 8.2. Vấn đề gặp phải
- [ĐIỀN: Bug, lỗi, trở ngại hoặc quyết định kỹ thuật cần ghi nhận]
- [ĐIỀN: Nguyên nhân và cách xử lý, nếu đã xác định]

### 8.3. Kiểm thử đã chạy
- [ĐIỀN: Lệnh/test/browser scenario đã chạy]
- [ĐIỀN: Kết quả pass/fail và log hoặc commit liên quan]

### 8.4. Kết quả / đầu ra
- [ĐIỀN: Tính năng, tài liệu, screenshot, demo hoặc kết quả cụ thể]

### 8.5. Kế hoạch tiếp theo
- [ĐIỀN: Việc ưu tiên cho ngày làm việc tiếp theo]

### 8.6. Prompt mẫu để bổ sung báo cáo

Sao chép prompt dưới đây, điền thông tin trong ngoặc vuông rồi gửi lại:

```text
Hãy bổ sung báo cáo phát triển Verdant ngày 05/12/2026 dựa trên thông tin thực tế sau:

1. Công việc tôi trực tiếp thực hiện:
[Điền nội dung]

2. Vấn đề/bug gặp phải và cách xử lý:
[Điền nội dung]

3. Kiểm thử đã chạy và kết quả:
[Điền command, browser scenario, pass/fail hoặc "chưa chạy"]

4. Kết quả/đầu ra đáng chú ý:
[Điền nội dung]

5. Việc còn dang dở:
[Điền nội dung]

6. Kế hoạch tiếp theo:
[Điền nội dung]

Yêu cầu:
- Giữ nguyên cấu trúc và văn phong báo cáo hiện tại.
- Phân biệt rõ thay đổi đã merge, việc tôi trực tiếp thực hiện, đề xuất và nội dung chưa xác minh.
- Không tự tạo số liệu, kết quả test hoặc kết luận không có trong thông tin cung cấp.
- Chỉ chỉnh sửa các phần liên quan; giữ nguyên các thông tin kỹ thuật đã được xác minh từ repository.
```
