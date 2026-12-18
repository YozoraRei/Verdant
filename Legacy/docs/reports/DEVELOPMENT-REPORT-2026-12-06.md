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

## 8. Prompt chính đã sử dụng

- Prompt 1:
# VERDANT — LIVESTOCK & WORLD EXPANSION
## Autonomous Research, Implementation & Testing

Bạn đang làm việc trên dự án **Verdant**, một nền tảng web học lập trình thông qua trò chơi mô phỏng nông trại, lấy cảm hứng từ gameplay tự động hóa của *The Farmer Was Replaced (TFWR)*.

Repository: `YozoraRei/Verdant`  
Base branch: `main`  
Working branch: `feat/livestock-world-expansion`

## 1. Mục tiêu

Mở rộng gameplay hiện tại của Verdant với các hệ thống:

1. Terrain interaction: Soil và Water.
2. Crop expansion: bổ sung Carrot và Rice.
3. Buildings: Barn và Henhouse.
4. Livestock: quản lý, cho ăn và thu hoạch sản phẩm từ động vật.
5. Animal breeding: sinh sản động vật thông qua command `breed()`.
6. Maze: mở rộng gameplay khám phá mê cung theo cơ chế của The Farmer Was Replaced.

Mục tiêu là tích hợp các tính năng này vào hệ thống hiện tại một cách nhất quán, có thể chơi được và dễ bảo trì.

**Đây là nhiệm vụ autonomous implementation.** Bạn được chủ động thực hiện toàn bộ quy trình nghiên cứu, phân tích, thiết kế, triển khai và kiểm thử trong phạm vi đã xác định. Không cần dừng lại để yêu cầu người dùng phê duyệt từng proposal hoặc từng giai đoạn.

Tuy nhiên, không được tự ý mở rộng phạm vi sang các hệ thống không liên quan.

## 2. Nguyên tắc bắt buộc

### 2.1. Source code hiện tại là nguồn tham chiếu chính

Trước khi triển khai:

- Kiểm tra cấu trúc repository và kiến trúc hiện tại.
- Đọc các module liên quan đến game engine, terrain, crops, commands, simulation và task validation.
- Tìm và đọc chính xác implementation hiện tại của `till()` cùng những command có liên quan.
- Tìm hiểu cách dữ liệu terrain được lưu trữ, cập nhật và kiểm tra.
- Tìm hiểu cách crop được trồng, phát triển, thu hoạch và tương tác với terrain.
- Tìm hiểu cách command được đăng ký, thực thi và xác thực.

Không được suy đoán implementation chỉ từ tên hàm hoặc tài liệu mô tả.

**Mọi tính năng mới phải tuân theo coding convention, kiến trúc và pattern thực tế của source code hiện tại.**

Không áp đặt một cách triển khai cụ thể như switch-case, state machine hoặc một design pattern mới nếu source code hiện tại không sử dụng hoặc không có lý do kỹ thuật thuyết phục.

Nếu cần thay đổi kiến trúc, chỉ thực hiện thay đổi nhỏ nhất cần thiết và bảo đảm tương thích với hệ thống hiện có.

### 2.2. Autonomous workflow

Thực hiện theo quy trình:

**Research → Analysis → Design → Implementation → Testing → Final Report**

- Tự nghiên cứu và phân tích trước khi code.
- Tự quyết định các chi tiết kỹ thuật chưa được chỉ định, miễn là phù hợp với kiến trúc hiện tại và phạm vi đã xác nhận.
- Không yêu cầu phê duyệt proposal trước khi triển khai.
- Không dừng lại chỉ để báo cáo tiến độ.
- Nếu gặp một vấn đề không thể giải quyết an toàn hoặc thiếu thông tin quan trọng, ghi nhận rõ vấn đề và tránh đưa ra giả định có thể phá vỡ dữ liệu hoặc gameplay.
- Không tự ý thay đổi những hành vi đã được xác định rõ trong tài liệu này.

## 3. Terrain System

### 3.1. Terrain types

Trong phạm vi này chỉ sử dụng ba loại terrain:

- Grassland
- Soil
- Water

Không tạo thêm terrain type mới.

### 3.2. Command `till()` và `puddle()`

Cả hai command đều có thể chuyển đổi terrain giữa Soil và Water.

Quy tắc:

- Nếu sử dụng command trên terrain khác loại terrain đích, chuyển terrain sang loại tương ứng.
- Nếu sử dụng command trên chính loại terrain đích, chuyển terrain về Grassland.

Bảng hành vi bắt buộc:

| Current terrain | `till()` | `puddle()` |
|---|---|---|
| Grassland | Soil | Water |
| Soil | Grassland | Water |
| Water | Soil | Grassland |

Chi tiết:

- `till()`:
  - Grassland → Soil
  - Soil → Grassland
  - Water → Soil

- `puddle()`:
  - Grassland → Water
  - Soil → Water
  - Water → Grassland

Mỗi command chỉ tác động lên plot hiện tại, không ảnh hưởng các plot lân cận.

Không thay đổi bảng hành vi này.

### 3.3. Implementation requirements

- Kiểm tra implementation hiện tại của `till()` trước khi thay đổi.
- Giữ nguyên cách tổ chức và xử lý command đang được sử dụng trong source.
- Bổ sung `puddle()` theo cùng convention.
- Đảm bảo terrain state được cập nhật chính xác trong game engine.
- Đảm bảo các hệ thống phụ thuộc terrain nhận được trạng thái mới chính xác.
- Kiểm tra các trường hợp chuyển đổi liên tiếp và sử dụng command nhiều lần trên cùng plot.

Không viết lại toàn bộ terrain system nếu không cần thiết.

## 4. Crop Expansion

Bổ sung hai loại crop:

- Carrot
- Rice

Các crop hiện có và crop mới phải tiếp tục sử dụng cơ chế trồng, tăng trưởng và thu hoạch của hệ thống hiện tại.

### 4.1. Crop và terrain

| Crop | Required terrain |
|---|---|
| Wheat | Soil |
| Carrot | Soil |
| Pumpkin | Soil |
| Rice | Water |

### 4.2. Requirements

- Carrot chỉ có thể được trồng trên Soil.
- Rice chỉ có thể được trồng trên Water.
- Không cho phép trồng crop trên terrain không phù hợp.
- Tích hợp với crop lifecycle hiện tại.
- Đảm bảo growth và harvest hoạt động theo pattern hiện có.
- Không phá vỡ những crop đã tồn tại.

Không tạo một hệ thống crop riêng biệt nếu hệ thống hiện tại đã hỗ trợ mở rộng crop type.

## 5. Building System

Bổ sung hai loại building:

- Barn
- Henhouse

### 5.1. Commands

Sử dụng:

- `build(barn)`
- `build(henhouse)`

Tuân theo cú pháp và command registration hiện tại của Verdant.

### 5.2. Building merge

Các building cùng loại có thể merge khi đáp ứng điều kiện khoảng cách và adjacency phù hợp với implementation hiện tại.

Quy tắc:

- Barn chỉ merge với Barn.
- Henhouse chỉ merge với Henhouse.
- Barn không được merge với Henhouse.
- Không cho phép merge các building không cùng loại.

### 5.3. Building expansion

Building sau khi merge có thể cung cấp các lợi ích:

- Tăng livestock capacity.
- Tăng product storage capacity.
- Cải thiện production efficiency.
- Cải thiện reproduction efficiency.

Hãy kiểm tra hệ thống building hiện tại để lựa chọn cách biểu diễn kích thước, capacity và các thuộc tính phù hợp.

Không hardcode những giá trị không cần thiết nếu có thể sử dụng cơ chế cấu hình hiện tại.

## 6. Livestock System

### 6.1. Animal types

**Barn:**

- Cow
- Sheep
- Pig

**Henhouse:**

- Chicken
- Duck

Animal phải thuộc đúng building type.

### 6.2. Feeding

| Animal | Food |
|---|---|
| Cow | Wheat |
| Sheep | Wheat |
| Pig | Carrot |
| Chicken | Rice |
| Duck | Rice |

Yêu cầu:

- Animal cần được cung cấp đúng loại thức ăn.
- Thức ăn được tiêu thụ theo cơ chế phù hợp với simulation hiện tại.
- Không cho phép sử dụng thức ăn không hợp lệ.
- Feeding phải ảnh hưởng đúng đến trạng thái và khả năng sản xuất của animal.

### 6.3. Production

| Animal | Product |
|---|---|
| Cow | Milk |
| Sheep | Wool |
| Chicken | Eggs |
| Duck | Eggs |
| Pig | Không có passive product |

Các sản phẩm thông thường được tạo ra thông qua production system.

Không tự ý thêm passive product cho Pig.

### 6.4. Slaughter products

Meat được tạo ra thông qua hành động slaughter, không phải passive production.

| Animal | Meat |
|---|---|
| Cow | Beef |
| Sheep | Mutton |
| Pig | Pork |
| Chicken | Chicken meat |
| Duck | Duck meat |

Tách biệt rõ:

- Sản phẩm thông thường từ animal production.
- Meat thu được thông qua slaughter.

Không để slaughter hoạt động như một cơ chế passive production.

### 6.5. Livestock management

- Quản lý số lượng animal trong từng building.
- Đảm bảo không vượt quá capacity.
- Building phải xác định được loại animal được phép chứa.
- Các thao tác feeding, production và slaughter phải cập nhật dữ liệu nhất quán.
- Tránh tạo animal hoặc product vượt quá giới hạn được quy định.

Sử dụng cách quản lý state phù hợp với simulation architecture hiện tại.

## 7. Animal Breeding

Bổ sung command:

`breed()`

### 7.1. Breeding behavior

Khi người chơi gọi `breed()`:

1. Hệ thống tự động tìm hai animal đủ điều kiện sinh sản.
2. Kiểm tra điều kiện breeding.
3. Kiểm tra building và capacity.
4. Kiểm tra breeding resource hoặc breeding cost.
5. Tiêu thụ resource/cost tương ứng.
6. Tạo animal mới nếu tất cả điều kiện hợp lệ.
7. Cập nhật population.
8. Đặt reproduction cooldown cho các animal tham gia.

### 7.2. Rules

- Chỉ animal cùng loại mới được breeding với nhau.
- Animal phải thuộc building phù hợp.
- Không được vượt quá maximum population.
- Không cho phép breeding khi không đủ điều kiện.
- Không cho phép breeding liên tục nếu animal vẫn đang trong cooldown.
- Building expansion có thể cải thiện reproduction efficiency.

### 7.3. Separation of concerns

Phân biệt rõ:

- Food consumption: phục vụ duy trì trạng thái và production thông thường.
- Breeding resource/cost: phục vụ hành động sinh sản.

Không tự động breeding chỉ vì animal được cho ăn.

`breed()` phải là hành động chủ động được gọi thông qua command.

Nếu source code hiện tại chưa có hệ thống resource phù hợp, hãy chọn cách tích hợp tối giản, nhất quán với kiến trúc hiện tại. Không tự ý xây dựng economy system hoàn chỉnh.

## 8. Maze — Faithful to The Farmer Was Replaced

Maze là phần cần nghiên cứu kỹ trước khi triển khai.

**Yêu cầu quan trọng: Bám sát gameplay và cơ chế Maze thực tế của The Farmer Was Replaced, không tự do thiết kế một mini-game mê cung theo ý tưởng riêng.**

### 8.1. Research requirements

Trước khi code:

- Nghiên cứu gameplay Maze của The Farmer Was Replaced.
- Xác minh cách maze được tạo và cấu trúc của maze.
- Xác minh cơ chế di chuyển trong maze.
- Xác minh các command hoặc API liên quan đến di chuyển và phát hiện tường.
- Xác minh cách người chơi xác định vị trí, định hướng và tìm treasure.
- Tìm hiểu những chiến lược giải maze được sử dụng trong gameplay.
- Phân biệt rõ cơ chế được xác nhận từ TFWR với những phần cần điều chỉnh để phù hợp với Verdant.

Ưu tiên nguồn gameplay thực tế, tài liệu chính thức và các nguồn đáng tin cậy.

Không được trình bày suy đoán thành cơ chế chính thức của TFWR.

### 8.2. Adaptation requirements

Sau khi nghiên cứu, triển khai phiên bản Maze phù hợp với Verdant nhưng giữ đúng tinh thần gameplay của TFWR.

Các yếu tố cần xem xét dựa trên kết quả nghiên cứu:

- Maze generation.
- Maze navigation.
- Movement commands.
- Wall detection.
- Treasure detection.
- Maze completion condition.
- Khả năng giải maze bằng thuật toán.

Có thể hỗ trợ các chiến lược như Wall Following, BFS hoặc DFS khi chúng phù hợp với cơ chế đã xác minh và command API của Verdant.

Không tự ý thêm các cơ chế không có cơ sở từ TFWR.

### 8.3. Implementation principles

- Gameplay phải dựa trên command/programming, không biến Maze thành mini-game điều khiển thủ công.
- Người chơi phải có thể giải quyết Maze bằng code.
- Command API cần phù hợp với command interpreter hiện tại.
- Game engine chịu trách nhiệm xử lý và xác minh trạng thái Maze.
- Không để frontend quyết định kết quả thắng/thua.
- Không sao chép source code, asset hoặc nội dung có bản quyền từ TFWR.
- Chỉ tham khảo và chuyển thể gameplay mechanics.

Nếu một cơ chế của TFWR không thể áp dụng trực tiếp vào kiến trúc Verdant, hãy điều chỉnh tối thiểu và ghi rõ lý do trong báo cáo.

## 9. Architecture & Engineering Requirements

### 9.1. Maintain existing architecture

- Không tự ý thay đổi toàn bộ game engine.
- Không tạo module trùng lặp với chức năng đã có.
- Tận dụng các abstraction và utility hiện tại.
- Giữ separation of concerns.
- Hạn chế coupling giữa terrain, crops, buildings, livestock và maze.
- Không over-engineer.

### 9.2. Game engine authority

Game engine/backend phải chịu trách nhiệm xác minh các hành động quan trọng:

- Terrain transformations.
- Crop planting and harvesting.
- Building placement and merge.
- Livestock feeding and production.
- Animal breeding.
- Slaughter.
- Maze movement and completion.

Frontend chỉ hiển thị và gửi hành động phù hợp, không tự quyết định kết quả simulation.

### 9.3. Command interpreter

Các command mới phải:

- Được đăng ký đúng cơ chế hiện tại.
- Có validation phù hợp.
- Xử lý đúng input.
- Trả về kết quả hoặc lỗi theo convention hiện có.
- Không phá vỡ command cũ.

## 10. Out of Scope

Không triển khai các nội dung sau trong task này:

- Shop system.
- Inventory UI.
- Full economy system.
- Pumpkin merge.
- Các mini-game mới không liên quan.
- Các tính năng không được xác định trong scope.

Không tự ý mở rộng task chỉ vì thấy có thể phát triển thêm.

## 11. Suggested Implementation Order

Có thể điều chỉnh thứ tự khi phát hiện dependency thực tế trong source code, nhưng cần bảo đảm các hệ thống được tích hợp và kiểm thử đầy đủ.

1. Repository inspection và research.
2. Terrain: `till()` và `puddle()`.
3. Crop expansion: Carrot và Rice.
4. Building system: Barn, Henhouse và merge.
5. Livestock: population, feeding, production và slaughter.
6. Breeding: `breed()`.
7. Maze: nghiên cứu TFWR và triển khai faithful adaptation.
8. Integration testing và regression testing.

## 12. Testing Requirements

Không chỉ kiểm tra code có compile hay không. Phải kiểm tra gameplay behavior.

### Terrain

Kiểm tra toàn bộ 6 trường hợp trong bảng chuyển đổi terrain.

Kiểm tra:
- Gọi command liên tiếp.
- Chuyển đổi Soil ↔ Water.
- Không ảnh hưởng plot khác.
- Các hệ thống phụ thuộc terrain nhận được state chính xác.

### Crops

- Wheat, Carrot, Pumpkin trên Soil.
- Rice trên Water.
- Không trồng được crop trên terrain sai.
- Growth và harvest hoạt động bình thường.
- Không làm hỏng crop hiện có.

### Buildings

- Build Barn.
- Build Henhouse.
- Merge cùng loại.
- Không merge khác loại.
- Capacity và building properties được cập nhật chính xác.

### Livestock

- Tạo và quản lý từng animal type.
- Kiểm tra building compatibility.
- Feeding đúng và sai loại.
- Production đúng.
- Pig không có passive product.
- Slaughter tạo đúng meat.
- Capacity được kiểm tra chính xác.

### Breeding

- Hai animal đủ điều kiện.
- Không đủ animal.
- Khác animal type.
- Không đủ breeding resource.
- Đầy capacity.
- Cooldown.
- Population sau breeding.

### Maze

- Maze được tạo hợp lệ.
- Movement đúng.
- Wall detection đúng.
- Treasure detection đúng.
- Có thể hoàn thành Maze bằng code.
- Các chiến lược giải maze phù hợp hoạt động.
- Không thể vượt qua giới hạn hoặc gian lận trạng thái bằng frontend.

### Regression

- Chạy toàn bộ test hiện có.
- Kiểm tra các command cũ.
- Kiểm tra các gameplay system không nằm trong scope.
- Đảm bảo không có regression.

Nếu chưa có test framework phù hợp, hãy kiểm tra cấu trúc test hiện tại và bổ sung test theo convention của repository.

## 13. Git Requirements

- Làm việc trên branch `feat/livestock-world-expansion`.
- Không commit trực tiếp lên `main`.
- Không xóa hoặc ghi đè các thay đổi không thuộc task.
- Kiểm tra git status trước khi chỉnh sửa.
- Không tự ý tạo branch khác nếu không có lý do kỹ thuật cần thiết.

## 14. Final Report

Sau khi hoàn thành, cung cấp báo cáo gồm:

### A. Research
- Những phần source code đã kiểm tra.
- Implementation hiện tại của `till()` và các hệ thống liên quan.
- Các nguồn đã nghiên cứu về TFWR Maze.
- Cơ chế Maze nào được xác minh và cách chuyển thể.

### B. Implementation
- Những tính năng đã triển khai.
- Những file/module đã thay đổi.
- Những command mới.
- Các quyết định kỹ thuật đáng chú ý.

### C. Testing
- Test đã chạy.
- Kết quả từng nhóm test.
- Regression test.
- Những vấn đề còn tồn tại.

### D. Limitations
- Những phần chưa hoàn thành.
- Những cơ chế đã phải điều chỉnh so với TFWR.
- Những giả định kỹ thuật đã sử dụng.
- Những vấn đề cần quyết định thêm nếu có.

### E. Git
- Branch đang làm việc.
- Commit đã tạo (nếu có).
- Trạng thái working tree.

---

## Final Instruction

Hãy chủ động thực hiện nhiệm vụ từ nghiên cứu đến triển khai và kiểm thử hoàn chỉnh.

**Ưu tiên hàng đầu:**

1. Bám sát source code hiện tại của Verdant.
2. Bám sát gameplay Maze của The Farmer Was Replaced dựa trên nghiên cứu có kiểm chứng.
3. Tuân thủ chính xác terrain behavior đã xác nhận.
4. Tích hợp các hệ thống mới vào kiến trúc hiện tại thay vì xây dựng những hệ thống song song.
5. Giữ phạm vi MVP, tránh over-engineering.
6. Không dừng lại chờ approval giữa các giai đoạn.

Không được tuyên bố tính năng đã hoàn thành nếu chưa thực sự triển khai và kiểm thử.
- [Game API](GAME_API.md)
- [Livestock & World Expansion](implementation/LIVESTOCK-WORLD-EXPANSION.md)

## 8. Prompt chính đã sử dụng

