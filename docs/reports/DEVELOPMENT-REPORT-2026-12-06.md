# Verdant — Báo cáo phát triển 06/12/2026

> **Branch:** `main`  
> **Repository:** [YozoraRei/Verdant](https://github.com/YozoraRei/Verdant)  
> **Implementation baseline:** [`2873a04`](https://github.com/YozoraRei/Verdant/commit/2873a0431ce966e883b5c6594390cdbd57b5ad60)  
> **Integration:** PR [#7 — Feat/livestock-world-expansion](https://github.com/YozoraRei/Verdant/pull/7) đã merge vào `main`.  
> **Phạm vi:** tổng hợp thay đổi có trong `main) tại baseline trên và trạng thái xác minh của workflow liên quan. Nội dung kỹ thuật được đối chiếu với source code, PR #7 và tài liệu implementation trong repository. Không khẳng định các quality gate hoặc kiểm thử runtime đã pass khi chưa có kết quả xác nhận.

## 1. Tóm tắt

Trong ngày 06/12, Verdant mở rộng sandbox farm từ hệ thống trồng trọt sang các tương tác terrain, công trình và chăn nuôi, đồng thời bổ sung một số tương tác thế giới:

- Bổ sung **Terrain & Crop Expansion** với loại địa hình Water, thao tác tạo vũng nước và hai loại cây Wheat/Rice.
- Bổ sung **Livestock System** với Barn, Henhouse và năm loài vật nuôi: Cow, Sheep, Pig, Chicken, Duck.
- Bổ sung các hành vi cho vật nuôi: di chuyển trong khu chuồng liên kết, uống nước, cho ăn, tạo sản phẩm, sinh sản và lớn lên.
- Bổ sung **Butcher interaction**: drone chọn một con vật trong khu chuồng liên kết, di chuyển đến slaughterhouse và đưa thịt vào inventory.
- Bổ sung **Maze interaction** trong Game Core, gồm tạo mê cung, giới hạn di chuyển theo tường, tìm kho báu và xử lý khi thu hoạch/reuse.
- Cải thiện cách mô phỏng chuyển động actor và đồng bộ render để chuyển động không phụ thuộc trực tiếp vào tần suất cập nhật React snapshot.
- Điều chỉnh FarmScene và hub presentation; loại bỏ pebble geometry và thay đổi một số chi tiết của drone/camera.
- Bổ sung automated farm tests, lệnh `pnpm test` và GitHub Actions workflow `Verify`.

PR #7 đã được merge vào `main`. Đây là một bước mở rộng lớn của sandbox Game Core, nhưng chưa đồng nghĩa với việc các hệ thống đã được xác minh đầy đủ trong browser hoặc đã hoàn tất độ trung thực gameplay so với TFWR.

## 2. Các thay đổi đã tích hợp

### 2.1. Terrain và Crop Expansion

**Terrain**
- Bổ sung terrain state `water` bên cạnh `grassland` và `soil`.
- Bổ sung API `puddle()` để chuyển ô hiện tại sang Water; gọi trên Water sẽ chuyển ô về Grassland.
- Điều chỉnh `till()` để hỗ trợ các chuyển đổi terrain mới.
- Các thao tác thay đổi terrain tiếp tục xử lý entity trên ô theo logic Game Core hiện tại.

**Crops**
- Bổ sung Wheat và Rice vào hệ thống crop/entity.
- Rice yêu cầu ground là Water; Wheat và các loại cây trồng đất tiếp tục dùng điều kiện ground tương ứng.
- Wheat và Rice tái sử dụng crop lifecycle hiện tại thay vì tạo một hệ thống tăng trưởng riêng.
- Các giá trị thời gian tăng trưởng và chi phí MVP được ghi nhận trong tài liệu implementation; không xem đây là thông số TFWR đã được xác minh.

### 2.2. Buildings và Livestock System

**Công trình**
- Bổ sung Barn và Henhouse.
- Các building cùng loại có thể liên kết khi nằm cạnh nhau theo phương ngang/dọc.
- Khu chuồng liên kết được dùng để xác định capacity, vùng hoạt động và hiệu suất.

**Vật nuôi**
- Bổ sung Cow, Sheep, Pig, Chicken và Duck.
- Vật nuôi được gán vào building phù hợp: Barn dành cho Cow/Sheep/Pig; Henhouse dành cho Chicken/Duck.
- Bổ sung dữ liệu vị trí, trạng thái, tuổi, tiến trình trưởng thành, nhu cầu nước và cooldown sinh sản.
- Vật nuôi có thể di chuyển trong khu chuồng liên kết, sử dụng waypoint/path và giới hạn vùng đi lại.
- Bổ sung hành vi khát và uống nước từ puddle phù hợp trong khu vực chuồng.
- Bổ sung hành vi feed; vật nuôi được cho ăn có thể tạo sản phẩm thụ động theo loài và thời gian.
- Bổ sung breeding với kiểm tra cặp cùng loài, chi phí/cooldown và capacity.
- Con non có trạng thái baby và tiến trình lớn lên thành adult.
- Bổ sung kiểm tra capacity và storage trước khi thay đổi population hoặc ghi sản phẩm.

**Sản phẩm và butcher**
- Cow tạo Milk, Sheep tạo Wool, Chicken/Duck tạo Eggs theo logic thời gian và trạng thái được cho ăn.
- Pig hiện không có passive product trong MVP.
- Bổ sung thao tác butcher; hệ thống chọn vật nuôi trong khu chuồng liên kết, tạo meat tương ứng với loài và thực hiện hoạt ảnh drone đến slaughterhouse rồi quay về.
- Butcher là hành động loại bỏ một con vật để nhận thịt, không phải nguồn passive production.

**Lưu ý về độ trung thực TFWR**

Tài liệu implementation ghi rõ các giá trị như production interval, growth duration, breeding cost/cooldown và một số hệ số hiệu suất là MVP balancing assumptions của Verdant, không phải quy tắc TFWR đã xác minh. Cần giữ sự phân biệt giữa dữ kiện tham chiếu, suy luận và quyết định triển khai.

### 2.3. Maze và World Interaction

- Bổ sung maze state vào Game Core, lưu dữ liệu tường theo cạnh giữa các ô.
- Hỗ trợ tạo mê cung từ cơ chế Weird Substance trên Bush theo hướng mô phỏng đã ghi trong tài liệu.
- Hỗ trợ kiểm tra hướng di chuyển: `move()` bị chặn tại tường và `can_move()` dùng để kiểm tra khả năng đi qua.
- `get_entity_type()` có thể phản ánh Hedge hoặc Treasure trong khu vực mê cung.
- `measure()` trả về tọa độ Treasure.
- Thu hoạch Treasure nhận Gold theo diện tích mê cung; thu hoạch ô mê cung không phải Treasure sẽ phá mê cung mà không nhận thưởng.
- Hỗ trợ reuse Weird Substance tại Treasure để nhận thưởng, di chuyển Treasure và có cơ hội mở thêm lối đi; số lần relocation có giới hạn.
- Bổ sung regression tests cho kết nối mê cung, chặn di chuyển, phần thưởng Treasure, reuse và cleanup.

Chi tiết thuật toán và các điểm khác biệt giữa TFWR reference với Verdant adaptation được ghi trong tài liệu Livestock & World Expansion và cần tiếp tục được phân biệt khi đối chiếu gameplay.

### 2.4. Game Core, Runtime và Actor Simulation

- Game Core tiếp tục là nơi sở hữu trạng thái gameplay; Babylon renderer nhận snapshot/state để hiển thị.
- Bổ sung/điều chỉnh dữ liệu world expansion trong Farm State, bao gồm buildings, animals và maze.
- Tách trạng thái actor đang di chuyển và phần nội suy render khỏi nhịp cập nhật React snapshot.
- World simulation được cập nhật độc lập với tần suất React render.
- Bổ sung chuyển động mượt cho bee và livestock; livestock movement nhận biết ranh giới khu chuồng và đường đi hợp lệ.
- Cập nhật hook/runtime để cung cấp FarmState cho FarmScene và truyền butcher effect đến renderer.
- Cập nhật API registry/definitions và Python vocabulary cho các thao tác terrain, building, livestock và maze được triển khai.

### 2.5. FarmScene và Presentation

- Bổ sung hub platform liền kề farm và điều chỉnh kích thước/căn chỉnh với mép farm.
- Sắp xếp lại vị trí các công trình trong hub và điều chỉnh camera elevation.
- Điều chỉnh hình dạng primitive và material của drone.
- Bổ sung butcher animation flow: drone mang vật nuôi đến slaughterhouse rồi quay lại vị trí ban đầu.
- Loại bỏ pebble geometry trên farm/platform.
- Loại bỏ các inventory icons ở góc trên bên trái trong thay đổi UI tương ứng.

Các thay đổi này chủ yếu là scene presentation và primitive-based rendering. Chúng không chứng minh rằng production-quality 3D assets hoặc model pipeline đã được hoàn thiện.

### 2.6. Automated Tests và CI

- Bổ sung test coverage cho terrain transitions và crop ground requirements.
- Bổ sung kiểm thử Rice lifecycle.
- Bổ sung kiểm thử shelter construction, connected pens và capacity.
- Bổ sung kiểm thử feeding, passive products, breeding, baby growth và butchering.
- Bổ sung kiểm thử maze connectivity, movement constraints, treasure rewards, reuse và cleanup.
- Bổ sung kiểm thử Game API registration và exposed constants.
- Thêm lệnh `pnpm test` ở workspace root và web app.
- Thêm GitHub Actions workflow `.github/workflows/verify.yml` chạy typecheck, test, lint và production build.

## 3. Pull Request và phạm vi thay đổi

- PR [#7 — Feat/livestock-world-expansion](https://github.com/YozoraRei/Verdant/pull/7): merged.
- Merge commit: [`2873a04`](https://github.com/YozoraRei/Verdant/commit/2873a0431ce966e883b5c6594390cdbd57b5ad60).
- Branch nguồn: `feat/livestock-world-expansion`.
- Thay đổi bao gồm Game Core/FarmState, world expansion, Game API registry/definitions, Python runtime integration, FarmScene/Babylon renderer, runtime hooks, farm tests, workspace scripts và GitHub Actions workflow.
- Tài liệu implementation mới: [`docs/implementation/LIVESTOCK-WORLD-EXPANSION.md`](implementation/LIVESTOCK-WORLD-EXPANSION.md).
- Workflow xác minh mới: `.github/workflows/verify.yml`.

## 4. Trạng thái xác minh

Trong lần cập nhật báo cáo này, đã đối chiếu source code, PR #7, merge commit và tài liệu implementation trên `main`.

**Latest CI result**
- Workflow: [Verify — run #150](https://github.com/YozoraRei/Verdant/actions/runs/47674881411).
- Kết quả: **Failed**.
- Các bước hoàn tất: checkout, setup Node, cài pnpm và cài dependencies.
- Bước thất bại: `pnpm typecheck`.
- Lỗi được báo cáo: `apps/web/src/App.tsx(6,1): error TS6133: 'ITEM_IDS' is declared but its value is never read.`
- Các bước `pnpm test`, `pnpm lint` và `pnpm build` chưa chạy do workflow dừng sau lỗi typecheck.

Do đó, chưa có bằng chứng CI pass cho test, lint hoặc production build trên baseline này. Cần sửa unused import `ITEM_IDS` (xóa import nếu không dùng, hoặc sử dụng nếu vẫn cần) và chạy lại toàn bộ workflow.

**Các kiểm thử runtime/browser chưa được xác nhận**
- Browser smoke test cho terrain, crops, shelter, livestock, maze và butcher animation.
- Kiểm thử nhiều khu chuồng liên kết, nhiều loài, capacity và storage ở các tổ hợp biên.
- Kiểm thử vật nuôi bị thiếu nước/thức ăn, di chuyển sát ranh giới hoặc thay đổi cấu trúc chuồng khi đang hoạt động.
- Kiểm thử breeding khi gần đầy capacity, cooldown và storage.
- Kiểm thử butcher khi pen rỗng, có nhiều loài hoặc animation bị ngắt.
- Kiểm thử maze movement/reuse/cleanup qua Python Game API thực tế.
- Kiểm thử tương tác giữa world tick, Python Run/Step/Stop và render interpolation.

Không đánh dấu các mục trên là pass khi chưa thực sự chạy.

## 5. Những phần còn thiếu so với mục tiêu Verdant

Các gap ở cấp độ sản phẩm vẫn cần theo dõi sau milestone này:

- Lesson/mission system có mục tiêu học tập và completion evaluator.
- Fairy AI tutor.
- Player accounts, authentication, profile và durable persistence.
- Server-authoritative validation cho mission completion, inventory và score.
- Leaderboard/achievements có kết quả được server xác minh.
- Player-facing research progression và economy được cân bằng.
- Automated regression protection cần được chạy ổn định trên CI; browser E2E chưa có trong workflow hiện tại.
- Hoàn thiện visual assets, animation và browser QA.
- Xác minh gameplay rules và balancing của terrain, livestock, breeding, products và maze so với TFWR.
- Đồng bộ tài liệu Game API/README với các API và hệ thống mới được merge.

## 6. Đánh giá và hướng tiếp theo

Sau PR #7, Verdant đã mở rộng từ sandbox tập trung vào cây trồng sang mô phỏng farm có terrain, công trình, vật nuôi và maze interaction. Game Core đã có thêm các nhóm state và hành vi để hỗ trợ những vòng lặp gameplay phức tạp hơn. Tuy nhiên, milestone này mới được xác nhận ở mức tích hợp source và test coverage; CI hiện chưa xanh và browser behavior chưa được xác minh.

Ưu tiên đề xuất:

1. **Khôi phục CI xanh:** sửa lỗi unused `ITEM_IDS` trong `apps/web/src/App.tsx`, sau đó chạy lại typecheck, tests, lint và build.
2. **Browser smoke test:** kiểm tra đầy đủ luồng terrain/crop, xây chuồng, thêm vật nuôi, feed, uống nước, sản xuất, breeding, baby growth và butcher.
3. **Kiểm thử maze qua Game API:** tạo maze, di chuyển/chặn tường, đo Treasure, nhận thưởng, reuse và cleanup.
4. **Kiểm tra đồng bộ simulation/render:** xác minh vị trí actor, ranh giới chuồng, snapshot và animation vẫn đúng khi Python chạy, pause, step hoặc stop.
5. **Đồng bộ tài liệu:** cập nhật Game API và README theo API thực tế hiện tại; phân biệt rõ API đang đăng ký với gameplay đã được kiểm thử.
6. **Rà soát TFWR fidelity:** đánh dấu từng mechanic/value là verified, inferred hoặc Verdant-specific MVP assumption; không dùng các giá trị MVP làm dữ kiện TFWR.
7. **Tiếp tục regression protection:** duy trì test cho Game Core và bổ sung browser E2E khi gameplay loop ổn định.
8. **Sau khi sandbox ổn định:** phát triển lesson/mission đầu tiên với điều kiện hoàn thành có thể xác minh.

## 7. Tài liệu liên quan

- [README](../README.md)
- [Project Status & Gap Analysis](PROJECT-STATUS-AND-GAP-ANALYSIS.md)
- [Roadmap](ROADMAP.md)
- [Game Design Document](GDD.md)
- [Layer Architecture](LAYER-ARCHITECTURE.md)
- [Technology Stack](TECH-STACK.md)
- [Game API](GAME_API.md)
- [Livestock & World Expansion](implementation/LIVESTOCK-WORLD-EXPANSION.md)

## 8. Prompt chính đã sử dụng

