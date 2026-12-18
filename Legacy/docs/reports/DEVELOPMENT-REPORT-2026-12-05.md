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

## 8. Prompt chính đã sử dụng
- Prompt 1:
# TASK: TRIỂN KHAI HỆ THỐNG ONG, TỔ ONG VÀ HOA MÀU TRONG VERDANT

## 1. Mục tiêu

Triển khai hệ thống Bee System bao gồm ong, tổ ong và hoa màu trong Verdant, tích hợp trực tiếp vào Game Core, Farm Simulation và Python Game API hiện tại.

**Yêu cầu quan trọng:**
- Đọc và nắm cấu trúc code hiện tại trước khi triển khai.
- Tận dụng các hệ thống, API và cơ chế đang có.
- Không tạo một hệ thống độc lập hoặc thay thế kiến trúc hiện tại.
- Không mở rộng phạm vi ngoài các yêu cầu được mô tả trong task này.
- Tuân thủ quy ước API mới: sử dụng trực tiếp tên entity làm đối số cho API tương ứng, không sử dụng namespace `entity`.

## 2. Mở rộng kích thước nông trại

Tạm thời mở rộng farm từ kích thước hiện tại lên **32×32 ô**.

Yêu cầu:
- Cập nhật giới hạn tọa độ trong Game Core.
- Cập nhật Farm Scene và các thành phần liên quan đến hiển thị.
- Đảm bảo drone có thể di chuyển và tương tác trên toàn bộ khu vực 32×32.
- Các API hiện tại phải hoạt động đúng trong kích thước mới.
- Không làm thay đổi logic gameplay không liên quan.

## 3. Điều chỉnh Debug

Trong chế độ debug:
- Bỏ hiển thị trục Z.
- Giữ nguyên các thông tin debug khác đang có.
- Không xóa hoặc thay đổi những công cụ debug không liên quan.

## 4. Quy ước Python Game API

Điều chỉnh cách gọi API để sử dụng trực tiếp tên entity thay vì namespace `entity`.

Ví dụ:

**Cách gọi cũ:**
```python
entity.carrot
entity.sunflower
```

**Cách gọi mới:**
```python
plant(carrot)
plant(sunflower)
```

Các loại cây trồng được đặt bằng API `plant(...)`.

Đối với các loại công trình, sử dụng API `build(...)`.

Ví dụ:
```python
plant(carrot)
plant(flower.red)
plant(flower.blue)
plant(flower.yellow)

build(beehive)
```

Yêu cầu:
- Tích hợp vào Game API Registry hiện tại.
- Cập nhật API metadata, validation và autocomplete.
- Đảm bảo Python runtime và Game API nhận diện đúng các đối số.
- Không duy trì cách gọi `entity.<name>` như một quy ước API mới.
- Không làm hỏng các API hiện tại không liên quan đến việc điều chỉnh này.

## 5. Hệ thống hoa màu (Flower System)

Bổ sung 3 loại hoa màu mới, được trồng thông qua API `plant(...)`.

### 5.1. API

```python
plant(flower.red)
plant(flower.blue)
plant(flower.yellow)
```

Ba loại hoa tương ứng với ba màu:
- Red Flower
- Blue Flower
- Yellow Flower

### 5.2. Yêu cầu triển khai

- Mỗi loại hoa là một loại cây trồng riêng trong Farm State.
- Có thể được đặt trên các ô farm hợp lệ thông qua `plant(...)`.
- Có mô hình hiển thị riêng trong Babylon.js.
- Sử dụng primitive đơn giản, phân biệt bằng màu sắc.
- Có thể được Bee System nhận diện và tương tác.
- Không yêu cầu thiết kế model chi tiết.

Lưu ý: Hoa hướng dương (Sunflower) hiện có trong game cũng phải được xem là nguồn mật và phấn hợp lệ cho ong. Không được giới hạn hành vi tìm hoa của ong chỉ trong ba loại hoa mới.

## 6. Hệ thống tổ ong (Beehive System)

### 6.1. API xây dựng tổ ong

Sử dụng API:

```python
build(beehive)
```

Khi drone thực thi API tại một ô hợp lệ:
- Tạo một tổ ong tại ô đó.
- Tổ ong được lưu trong Farm State.
- Hiển thị tổ ong trong Babylon.js.
- Khi tạo tổ ong lần đầu, spawn một con ong gắn với tổ ong đó.

Không sử dụng API `beehive()` hoặc `entity.beehive` để tạo tổ ong.

### 6.2. Giới hạn tổ ong

Mỗi tổ ong có:
- Sức chứa tối đa 5 mật ong.
- Sức chứa tối đa 3 con ong.

Số lượng ong ban đầu khi xây dựng tổ là 1.

**Về số lượng ong:**
- Một tổ ong có thể chứa tối đa 3 con ong.
- Ong bổ sung phải được mua thông qua Shop trong tương lai.
- Hiện tại chưa triển khai Shop nên không cần code chức năng mua ong.
- Không tự động tạo thêm ong miễn phí ngoài con ong ban đầu khi xây tổ.
- Thiết kế dữ liệu và logic cần cho phép bổ sung ong từ Shop sau này.

Mỗi con ong phải thuộc về một tổ ong cụ thể. Một con ong chỉ được gán vào một tổ, không được tính trùng ở nhiều tổ.

Ong chỉ được nhận một tổ khi tổ đó còn slot trống. Không được vượt quá giới hạn 3 con ong trên mỗi tổ.

## 7. Bee AI và hành vi của ong

### 7.1. Vòng đời hoạt động

Ong có hành vi tự động:
1. Rời tổ ong.
2. Bay ngẫu nhiên trong farm để tìm hoa.
3. Khi tìm thấy hoa hợp lệ, bay đến hoa.
4. Hút mật và lấy phấn.
5. Mang phấn bay về tổ.
6. Rải phấn trên đường bay trở về tổ.
7. Khi về đến tổ, tăng lượng mật ong trong tổ lên 1.
8. Tiếp tục chu trình nếu tổ còn sức chứa mật.

### 7.2. Các trạng thái của ong

Thiết kế state machine cho ong, tối thiểu gồm:

- `IDLE`: Đang nghỉ hoặc chờ trong tổ.
- `SEARCHING`: Bay ngẫu nhiên để tìm hoa.
- `COLLECTING`: Đang hút mật và lấy phấn tại hoa.
- `RETURNING`: Đang mang mật và phấn trở về tổ.
- `POLLINATING`: Đang thực hiện hành vi thụ phấn trên đường bay về tổ.

Các trạng thái cần được quản lý trong Game Core, không đặt logic AI trong Renderer.

### 7.3. Hành vi tìm hoa

Ong phải tìm được các loại hoa sau:
- Sunflower hiện có trong game.
- Red Flower.
- Blue Flower.
- Yellow Flower.

Yêu cầu:
- Ong bay ngẫu nhiên trong giới hạn farm 32×32.
- Có thể tìm kiếm hoa ở các vị trí khác nhau.
- Khi không tìm thấy hoa, tiếp tục tìm kiếm theo cơ chế có giới hạn hợp lý.
- Không để ong bị kẹt hoặc liên tục di chuyển ngoài phạm vi farm.
- Khi tìm thấy hoa, ong phải chuyển sang trạng thái thu thập.

### 7.4. Thu thập mật và phấn

Khi ong tiếp cận một bông hoa hợp lệ:
- Thực hiện hành vi hút mật.
- Thu thập phấn hoa.
- Chuyển sang trạng thái quay về tổ.
- Phấn hoa được giữ trong trạng thái/dữ liệu của ong để sử dụng cho quá trình thụ phấn.

Không cần mô phỏng sinh học phức tạp.

### 7.5. Thụ phấn trên đường về tổ

Đây là cơ chế gameplay quan trọng.

Khi ong đã thu thập phấn và đang bay về tổ:
- Ong sẽ rải phấn trên đường bay.
- Các ô hoa hợp lệ nằm trên đường bay có thể được thụ phấn.
- Khi một cây hoa được thụ phấn, cây đó được tăng tốc độ phát triển và tăng sản lượng thu hoạch.

Yêu cầu:
- Chỉ thực hiện thụ phấn khi ong đang mang phấn.
- Không thụ phấn liên tục vô hạn trên cùng một cây.
- Có giới hạn hoặc cơ chế chống cộng dồn bonus không kiểm soát.
- Hiệu ứng thụ phấn phải được lưu trong Farm State.
- Tốc độ phát triển và sản lượng phải được tích hợp với hệ thống cây trồng hiện tại.
- Không chỉ cập nhật hiệu ứng hiển thị mà phải ảnh hưởng thực sự đến gameplay.

## 8. Cơ chế lưu trữ mật ong

Khi ong quay về tổ thành công:
- Tăng số lượng mật ong trong tổ lên 1.
- Một tổ ong không được chứa quá 5 mật ong.
- Khi đạt giới hạn 5 mật, ong không tiếp tục thu thập mật mới.
- Ong có thể ở trạng thái nghỉ và chờ drone thu hoạch.

Khi tổ còn mật ong và chưa đầy, ong có thể tiếp tục chu trình tìm hoa.

Khi tổ đầy, không được làm mất dữ liệu mật ong hoặc cộng vượt giới hạn.

## 9. Thu hoạch mật ong

Tận dụng API `harvest()` hiện tại.

Khi drone sử dụng `harvest()` tại ô có tổ ong:
- Thu thập toàn bộ mật ong đang lưu trữ trong tổ.
- Cộng số lượng mật ong vào Inventory.
- Đưa lượng mật ong trong tổ về 0.
- Cho phép ong tiếp tục chu trình thu thập mật sau khi tổ có dung lượng trống.

Nếu tổ ong không có mật:
- Trả về validation/error theo cơ chế hiện tại.
- Không tạo API thu hoạch mật riêng nếu không thực sự cần thiết.

Không làm ảnh hưởng đến hành vi `harvest()` của các loại cây trồng hiện có.

## 10. Quản lý nhiều ong và nhiều tổ

Hệ thống cần hỗ trợ nhiều tổ ong trên farm.

Yêu cầu:
- Mỗi tổ quản lý tối đa 3 con ong.
- Mỗi tổ quản lý lượng mật riêng.
- Mỗi ong có trạng thái hoạt động độc lập.
- Mỗi ong phải biết tổ ong mà nó thuộc về.
- Không cho phép một con ong thuộc đồng thời nhiều tổ.
- Không vượt quá giới hạn số lượng ong hoặc mật trong tổ.
- Các hành vi của ong phải được cập nhật ổn định qua Game Tick.

Đối với việc phân bổ ong vào tổ:
- Ong phải được gán vào tổ còn slot trống.
- Không được gán ong vào tổ đã đủ 3 con.
- Ong đang bay vẫn chiếm một slot của tổ mà nó thuộc về.
- Không tự ý đổi tổ trong quá trình hoạt động bình thường.

Hiện tại chỉ cần khởi tạo 1 ong khi xây tổ. Cấu trúc dữ liệu cần hỗ trợ tối đa 3 ong để tích hợp Shop trong tương lai.

## 11. Hiển thị 3D (Babylon.js)

Sử dụng các primitive đơn giản làm placeholder, không cần model 3D chi tiết.

### 11.1. Bee Model

Một con ong được tạo từ 3 khối:
- 2 khối màu vàng.
- 1 khối màu nâu.

Yêu cầu:
- Kích thước nhỏ, phù hợp với tỷ lệ farm.
- Có thể di chuyển giữa các ô.
- Thể hiện được hướng bay.
- Cập nhật vị trí theo trạng thái AI.

### 11.2. Beehive Model

Tổ ong:
- Sử dụng một khối màu be.
- Được đặt tại vị trí ô farm tương ứng.
- Có thể nhận diện rõ ràng với các công trình khác.

### 11.3. Flower Model

Ba loại hoa màu mới:
- Red Flower.
- Blue Flower.
- Yellow Flower.

Sử dụng primitive đơn giản để phân biệt từng loại hoa.

Hoa hướng dương hiện có cần tiếp tục sử dụng model và logic hiện tại.

### 11.4. Đồng bộ Game Core và Renderer

- Game Core quản lý dữ liệu và hành vi.
- Renderer chỉ chịu trách nhiệm hiển thị.
- Không đưa AI hoặc logic gameplay vào Renderer.
- Các entity phải được tạo, cập nhật và loại bỏ đúng vòng đời.
- Không tạo object 3D mới liên tục gây rò rỉ bộ nhớ.

## 12. Tích hợp Game API và Runtime

Tích hợp các API mới vào hệ thống hiện tại.

Các API cần có:

```python
plant(flower.red)
plant(flower.blue)
plant(flower.yellow)

build(beehive)

harvest()
```

Các loại cây trồng hiện tại cũng cần tuân theo quy ước `plant(<crop>)`, ví dụ:

```python
plant(carrot)
plant(sunflower)
```

Yêu cầu:
- Đăng ký API trong Game API Registry.
- Bổ sung metadata và mô tả API.
- Bổ sung validation cho các loại đối số.
- Cập nhật autocomplete trong Code Editor.
- Đảm bảo Python runtime trong Pyodide và Web Worker có thể gọi các API đúng cách.
- Cập nhật worker manifest hoặc các registry liên quan nếu cần.
- Giữ tương thích với kiến trúc API hiện tại.

## 13. Những nội dung KHÔNG triển khai trong task này

Không mở rộng phạm vi sang các hệ thống sau:

- Shop và giao diện mua ong.
- Fairy AI hoặc AI hỗ trợ lập trình.
- Multiplayer.
- Backend hoặc hệ thống tài khoản.
- Weather và Seasons.
- Livestock.
- Building placement ngoài tổ ong được yêu cầu.
- Market và Economy.
- Upgrade hệ thống ong.
- Mô phỏng sinh học phức tạp.
- Các loại côn trùng khác.
- Các loại hoa khác ngoài ba loại mới và hoa hướng dương hiện có.

Lưu ý: Shop chỉ được đề cập trong mô tả thiết kế rằng ong bổ sung phải được mua qua Shop trong tương lai. Không triển khai Shop trong task này.

## 14. Acceptance Criteria

Task được xem là hoàn thành khi đáp ứng các điều kiện:

### Farm
- [ ] Farm mở rộng thành công lên 32×32.
- [ ] Drone có thể di chuyển và tương tác trên toàn bộ farm.
- [ ] Debug không còn hiển thị trục Z.

### API
- [ ] Có thể sử dụng `plant(flower.red)`.
- [ ] Có thể sử dụng `plant(flower.blue)`.
- [ ] Có thể sử dụng `plant(flower.yellow)`.
- [ ] Các loại cây hiện tại sử dụng được quy ước `plant(<crop>)`.
- [ ] Có thể sử dụng `build(beehive)`.
- [ ] Có thể sử dụng `harvest()` để thu mật từ tổ ong.
- [ ] Autocomplete và validation nhận diện đúng API.

### Flower
- [ ] Ba loại hoa màu được trồng và hiển thị đúng.
- [ ] Hoa hướng dương hiện có vẫn hoạt động bình thường.
- [ ] Ong nhận diện được cả hoa hướng dương và ba loại hoa mới.

### Beehive
- [ ] `build(beehive)` tạo được tổ ong tại ô hợp lệ.
- [ ] Tổ ong hiển thị đúng bằng khối màu be.
- [ ] Khi xây tổ, hệ thống spawn một con ong.
- [ ] Tổ không chứa quá 3 con ong.
- [ ] Tổ không chứa quá 5 mật ong.

### Bee AI
- [ ] Ong bay ngẫu nhiên tìm hoa.
- [ ] Ong có thể hút mật và lấy phấn.
- [ ] Ong quay về đúng tổ của mình.
- [ ] Ong rải phấn trên đường bay về tổ.
- [ ] Hoa được thụ phấn có tốc độ phát triển và sản lượng tăng.
- [ ] Ong không bị kẹt hoặc bay ra ngoài farm.
- [ ] Khi tổ đầy, ong dừng thu thập mật mới.

### Harvest
- [ ] Drone có thể dùng `harvest()` để lấy mật.
- [ ] Mật được cộng vào Inventory.
- [ ] Lượng mật trong tổ trở về 0.
- [ ] Ong có thể tiếp tục hoạt động sau khi tổ được thu hoạch.

### Stability
- [ ] Không làm hỏng hệ thống cây trồng hiện tại.
- [ ] Không làm hỏng các API hiện có.
- [ ] Không tạo memory leak từ các entity 3D.
- [ ] Không vượt quá giới hạn số lượng ong và mật.
- [ ] Không phát sinh lỗi nghiêm trọng trong Game Tick.

## 15. Quy trình triển khai

1. Đọc và phân tích kiến trúc hiện tại của Game Core, Farm State, Farm Renderer, Python Game API và hệ thống cây trồng.
2. Xác định các file và module cần thay đổi.
3. Đề xuất kế hoạch triển khai ngắn gọn trước khi chỉnh sửa.
4. Triển khai thay đổi theo từng phần, ưu tiên tái sử dụng code hiện có.
5. Tích hợp Game Core và Renderer.
6. Tích hợp Python Game API và Code Editor.
7. Kiểm tra các acceptance criteria.
8. Chạy các kiểm tra hiện có của repository và kiểm tra thủ công các luồng gameplay liên quan.
9. Báo cáo các file đã thay đổi, chức năng hoàn thành, kết quả kiểm thử và những vấn đề còn tồn tại.

**Nguyên tắc cuối cùng:** Đây là task bổ sung một hệ thống gameplay vào kiến trúc Verdant hiện tại, không phải task tái cấu trúc toàn bộ dự án. Giữ phạm vi triển khai tập trung vào farm 32×32, ba loại hoa mới, tổ ong, ong, thụ phấn và thu hoạch mật. Không tự ý mở rộng thêm tính năng ngoài yêu cầu.
