# Thử thách

Engine tự xác nhận hoàn thành, dựa trên số thu hoạch thật. `clear()` đặt lại tiến độ.

| Thử thách | Điều kiện | API chính | Hướng giải | Nhiều drone |
|---|---|---|---|---|
| Cỏ khô | 50 hay | `harvest`, `move` | Vòng lặp | Không cần |
| Lấy gỗ | 100 wood | `plant` | Xen kẽ tree/bush | Chia cột |
| Cà rốt | 100 carrot | `till`, `plant` | Điều kiện trước khi trồng | Chia cột |
| Bí khổng lồ | 27 pumpkin một lần | `get_entity_type` | Trồng lại bí chết | Hữu ích |
| Hoa mặt trời | thưởng power | `measure` | Tìm giá trị lớn nhất | Hữu ích |
| Xương rồng | 16 cactus một lần | `measure`, `swap` | Sắp xếp | Mỗi drone một hàng |
| Mê cung | 16 gold | `use_item`, `measure` | Bám tường, BFS | Hữu ích |
| N-Queens | xem `N_QUEENS.md` | `scarecrow` | Backtracking | Không cần |

Cây trồng và cơ chế tham chiếu trang Entities của wiki The Farmer Was Replaced. Các mốc số lượng là quyết định thiết kế của VERDANT. Chưa có cơ chế Dinosaur nên chưa có thử thách tương ứng.
