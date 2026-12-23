# Thử thách và scenario gameplay

Các scenario dưới đây là bài tập/tham chiếu để người chơi thử nghiệm Game API. Không đồng nghĩa repository hiện có mission authoring system, evaluator hoặc hệ thống tiến trình nhiệm vụ được lưu ở server.

| Thử thách | Mục tiêu | API chính | Hướng giải | Nhiều drone |
|---|---|---|---|---|
| Cỏ khô | Thu hoạch hay | harvest, move | Vòng lặp | Không cần |
| Lấy gỗ | Thu thập wood | plant, harvest | Xen kẽ tree/bush | Có ích |
| Cà rốt | Làm đất và trồng | till, plant | Điều kiện trước khi trồng | Chia khu vực |
| Bí khổng lồ | Thu hoạch pumpkin | get_entity_type, harvest | Xử lý bí chết và trồng lại | Có ích |
| Hoa mặt trời | Tối ưu power | measure, harvest | So sánh giá trị đo | Có ích |
| Xương rồng | Sắp xếp cactus | measure, swap | Sorting | Mỗi drone một hàng |
| Mê cung | Tìm treasure | use_item, measure, move | Wall-following hoặc BFS | Có ích |
| N-Queens | Bài toán bù nhìn | scarecrow | Backtracking/constraint solving | Không bắt buộc |
| Dinosaur Hunt | Thu thập Bone và điều khiển đuôi | change_hat, measure, move | Theo dõi apple và tránh đuôi | Tùy chiến lược |

Cơ chế cây trồng tham khảo The Farmer Was Replaced. Các mốc số lượng và một số scenario là quyết định/diễn giải của VERDANT; xem TFWR verification trong references/tfwr-verification.md.

**Lưu ý implementation:** Dinosaur Hunt có logic trong Game Core nhưng visual hat/apple/tail vẫn còn procedural/placeholder. Các scenario trong tài liệu này chưa tự động được chấm điểm bởi backend. clear() reset state theo semantics của Game Core, không phải reset một mission record server-side.
