# Lối chơi

Người chơi viết Python để điều khiển drone trong nông trại dạng grid. Drone có thể di chuyển, thay đổi ground, trồng/tưới/thu hoạch, truy vấn trạng thái tile và phối hợp với drone phụ thông qua Game API.

## Các hệ thống gameplay

- **Nông trại:** tile, Grassland/Soil/Water, inventory, cây trồng và tăng trưởng.
- **Cây trồng:** Grass, Bush, Tree, Carrot, Pumpkin, Sunflower và Cactus. Các chi tiết yield/cost và một số edge case còn có mức độ xác minh khác nhau; xem [TFWR verification](references/tfwr-verification.md).
- **Mê cung:** tạo mê cung/hedge và tìm treasure bằng các Game API tương ứng.
- **Nhiều drone:** spawn và phối hợp các task độc lập; xem [MULTIPLE_DRONE.md](MULTIPLE_DRONE.md).
- **Bù nhìn/N-Queens:** cơ chế đặt scarecrow và tác động theo các đường queen; xem [N_QUEENS.md](N_QUEENS.md).
- **Dinosaur Hunt:** Game Core có logic gameplay liên quan Dinosaur Hat, Apple, đuôi và Bone. Đây là hệ thống logic riêng của VERDANT; hình ảnh/mô hình 3D tương ứng chưa hoàn thiện đầy đủ.

## Research và unlock

Research state và điều kiện unlock có trong Game Core. Tuy nhiên, một số node/cost/prerequisite vẫn thuộc sandbox/prototype; không nên hiểu UI research là hệ thống progression/lesson economy hoàn chỉnh.

## Giới hạn

- Mô phỏng chạy ở client, không được backend replay hoặc xác minh.
- TFWR là nguồn tham khảo, không phải cam kết parity tuyệt đối.
- Một số entity có mặt trong namespace/type registry không chứng minh mọi cơ chế đặc biệt của entity đó đã được mô phỏng.
- Randomness và lịch nhận RPC có thể ảnh hưởng khả năng tái lập kết quả.

Danh sách lệnh đầy đủ: [GAME_API.md](GAME_API.md).
