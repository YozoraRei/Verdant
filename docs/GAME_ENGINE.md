# Game engine

- `FarmState` tiến theo world tick (20 tick/giây) và tự kiểm tra mọi hành động.
- Hành động có thời gian hoàn thành theo world tick: đến hạn trước xong trước, cùng hạn thì theo thứ tự commit.
- Đồng hồ world dừng khi tab bị ẩn.
- Tiến độ thử thách tính từ thu hoạch thật; `clear()` đặt lại.

**Giới hạn:** tick commit của lệnh kế tiếp còn phụ thuộc độ trễ Python worker, nên chưa deterministic hoàn toàn.
