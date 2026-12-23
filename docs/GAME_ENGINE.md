# Game engine

## Thành phần và ownership

Game Core trong \`apps/web/src/game-core/\` là domain layer của mô phỏng client.

- \`FarmState\`: tile, ground, water, entity, growth, inventory và các feature state.
- \`DroneController\` / \`DroneManager\`: vị trí logic drone gốc và drone phụ.
- \`ProgressionState\`: trạng thái research/unlock.
- \`GameApiRegistry\`: metadata và handler được đăng ký cho Python API.
- \`GameCore\`: kiểm tra và thực thi lời gọi API.
- \`WorldTickController\`: tiến thời gian thế giới.
- Babylon adapter: chuyển effect/snapshot thành hình ảnh, không sở hữu state logic.

## Pipeline Game API

Một lời gọi đi qua các bước chính:

1. Tra cứu tên API trong registry.
2. Kiểm tra unlock/research.
3. Parse và validate tham số.
4. Kiểm tra điều kiện target/entity/state.
5. Áp dụng RunBudget.
6. Handler thực hiện và commit thay đổi domain state.
7. Cập nhật execution accounting và publish snapshot/commit notification.
8. Chạy animation effect nếu có, sau đó trả kết quả về Python.

**Lưu ý:** state logic có thể đã commit trước khi animation hoàn tất. Nếu animation thất bại, không được mặc định rằng gameplay action chưa xảy ra và retry mù quáng.

## Hai hệ thời gian

- **World tick:** clock mô phỏng dùng cho growth và tiến trình tự động; được cập nhật theo frame. Khi tab ẩn, clock dừng/reset theo controller hiện tại và không catch-up offline.
- **Execution tick/unit:** accounting chi phí thực thi API trong một Run. Đây không phải thời gian animation hay wall-clock time.

Không nên mặc định tốc độ tick mô phỏng bằng số tick TFWR. Các con số và quy tắc tương đồng TFWR phải được đối chiếu riêng trong [verification matrix](references/tfwr-verification.md).

## Determinism và giới hạn

- Farm random source có thể inject, nhưng cấu hình mặc định dùng randomness runtime.
- Thứ tự commit có thể bị ảnh hưởng bởi độ trễ Worker/RPC và scheduler.
- Vì vậy không đảm bảo deterministic replay cho mọi chương trình.
- Game Core chạy ở browser; backend không xác minh lại kết quả. Đây không phải authoritative server simulation.

## Rendering

FarmScene tiêu thụ snapshot từ Game Core. Renderer có thể animate drone/entity nhưng không tự quyết định legality, inventory hay harvest result. Xem [kiến trúc chi tiết](DETAILED-ARCHITECTURE.md).
