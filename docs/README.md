# Tài liệu kỹ thuật VERDANT

Tài liệu trong thư mục này mô tả kiến trúc, gameplay và quy trình phát triển. Các trạng thái phải phản ánh source code thực tế; không đánh dấu một tính năng là hoàn tất nếu chưa kiểm thử.

## Tài liệu nền tảng

- [Game Design Document](GDD.md)
- [Đánh giá kiến trúc và hướng rework](ARCHITECTURE.md)
- [Project Status and Gap Analysis](PROJECT-STATUS-AND-GAP-ANALYSIS.md)
- [Roadmap](ROADMAP.md)
- [Hệ thống tick](TICK-SYSTEM.md)
- [Multiple Drone](MULTIPLE-DRONES.md)
- [Python Runtime](PYTHON_RUNTIME.md)
- [Game API](GAME_API.md)
- [Technology Stack](TECH-STACK.md)
- [Layer Architecture](LAYER-ARCHITECTURE.md)
- [TFWR fidelity verification](references/tfwr-verification.md)

## Nguyên tắc cập nhật

1. Mô tả đúng hành vi hiện có, không biến mục tiêu roadmap thành tính năng đã triển khai.
2. Phân biệt mechanic đã xác minh từ TFWR, giả định chưa xác minh và thiết kế gốc VERDANT.
3. Giữ nguyên tên API, identifier, code và thuật ngữ kỹ thuật.
4. Mọi thay đổi runtime/gameplay cần có test tương ứng.
