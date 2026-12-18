# Nhiều drone

```python
def task():
    move(North)

drone = spawn_drone(task)   # truyền hàm, không gọi task()
wait_for(drone)             # không bắt buộc
```

- Mỗi drone có ngữ cảnh thực thi riêng; tham số được sao chép.
- Lập lịch hợp tác (cooperative), không phải thread thật.
- Action đang chờ của một drone không chặn drone khác.
- Drone cha lỗi không hủy drone con. Stop hoặc reset hủy tất cả.
- Số drone tối đa: 16 drone tổng cộng, bao gồm drone gốc (root) và tối đa 15 drone được tạo bằng `spawn_drone()`; áp dụng cho cả chế độ chạy và chạy từng bước.
- `num_drones()`, `has_finished()`, `wait_for()` dùng để theo dõi drone.
- Vòng `while True` không có lệnh game vẫn được scheduler ngắt lượt tại các checkpoint.
