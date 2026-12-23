# VERDANT: Model inventory và hướng dẫn setup

## C. Model inventory (lấy từ source)
Hiện **không có file model nào** trong repo. Mọi hình 3D đều là procedural. Không có model "có file nhưng chưa tích hợp", và `MODEL_FILES` đang rỗng nên không có tham chiếu thiếu file. Không tìm thấy rocks, nhà, NPC hay model Fairy (Fairy là UI CSS).

"Hình bắt buộc" nghĩa là gameplay cần nhìn thấy vật đó; **file model luôn tùy chọn** vì đã có placeholder. Cột Loader: **Có** = thêm file + một dòng manifest; **Chưa** = cần sửa code tại nơi dùng.

| Model ID | Tên | Nhóm | Required | Used by | Current status | Format | Variants | Dependencies | Loader | Priority |
|---|---|---|---|---|---|---|---|---|---|---|
| plot soil / grass cap | Khối đất, mặt cỏ | Environment | Bắt buộc | `FarmScene` (dựng world) | Procedural box | GLB nếu thay | grassland, soil, water | material chung | Chưa | Thấp |
| grass | Cỏ | Crops | Bắt buộc | `syncFarm` | Placeholder (4 box) | GLB | lớn dần bằng scale | material `grass` | Có | Trung bình |
| bush | Bụi | Crops | Bắt buộc | `syncFarm` | Placeholder (sphere) | GLB | scale | `bush` | Có | Trung bình |
| tree | Cây | Crops | Bắt buộc | `syncFarm` | Placeholder (trụ + sphere) | GLB | scale | `tree` | Có | Trung bình |
| carrot | Cà rốt | Crops | Bắt buộc | `syncFarm` | Placeholder (nón) | GLB | scale | `carrot` | Có | Cao |
| pumpkin-single, -corner, -edge, -center, -stem | Bí ngô | Crops | single bắt buộc; bộ ghép cần khi side ≥ 2 | `syncFarm`, `pumpkinPiece` | Placeholder (box, trụ) | GLB | 1x1, 2x2, 3x3+ (xoay mảnh) | `pumpkin` | Có | Cao |
| dead-pumpkin | Bí chết | Crops | Bắt buộc | `syncFarm` | Placeholder | GLB | 1 | `dead` | Có | Trung bình |
| sunflower, sunflower-7…15 | Hướng dương | Crops | Bắt buộc | `syncFarm` | Placeholder (số cánh thật) | GLB | 7–15 cánh: **nên có đủ**, một file chung sẽ làm mất thông tin số cánh | `sunflower` | Có | Cao |
| cactus, cactus-size-0…9 | Xương rồng | Crops | Bắt buộc | `syncFarm` | Placeholder (cao, màu theo size) | GLB | 10 size: nên có đủ, hoặc 1 file được scale | material theo size | Có | Cao |
| drone | Drone (cả drone con) | Characters | Bắt buộc | `FarmScene`, `babylon-drone-renderer` (clone) | Placeholder (trụ 6 cạnh) | GLB | dùng chung cho mọi drone | `droneMaterial` | Chưa | Cao |
| straw-hat, dinosaur-hat | Mũ drone | Characters/Props | Bắt buộc | `setHat` | Procedural | GLB | 2 | material riêng mỗi drone | Chưa | Thấp |
| apple | Táo | Props | Bắt buộc | chế độ Dinosaur | Procedural (2 sphere) | GLB | 1 | `dinosaur-apple` | Chưa | Thấp |
| dinosaur body/tail | Thân đuôi | Characters | Bắt buộc | `updateActors` | Procedural (InstancedMesh, kéo giãn) | nên giữ procedural | theo chiều dài | `dinosaur-body` | Chưa | Thấp |
| scarecrow | Bù nhìn | Props | Bắt buộc | `syncFarm` | Placeholder (nón) | GLB | 1 | material mặc định | Chưa | Trung bình |
| maze-wall | Tường mê cung | Environment | Bắt buộc | `syncFarm` | Procedural box | GLB | ngang/dọc (xoay) | `mazeSurface` | Chưa | Thấp |
| maze-treasure | Kho báu | Props | Bắt buộc | `syncFarm` | Placeholder (box) | GLB | 1 | `treasureSurface` | Chưa | Trung bình |
| influence marker, hover outline, debug axes | Chỉ báo | UI/Preview | Bắt buộc (debug: tùy chọn) | `FarmScene` | Procedural | giữ procedural | | | Chưa | Thấp |
| loadingscene.webp | Ảnh loading | UI/Preview | Đã có | `globals.css` | Đã có file | WebP | | | | |

Sản phẩm thu hoạch chỉ hiện bằng emoji trong kho, không cần model. Cây non dùng chính model trưởng thành, được scale theo tiến độ.

**Dùng chung:** drone cho mọi drone; corner/edge của bí cho 4 hướng; một `cactus` cho mọi size nếu chấp nhận chỉ khác kích thước.

## D. Setup guide

### 1–3. Folder, tên, cấu trúc
`apps/web/public/assets/models/{crops,cactus,pumpkin}/`. Texture và material **nhúng trong .glb**, không cần folder riêng. File nguồn (.blend) để ngoài `public/`. ID viết thường, nối bằng `-`; tên file theo bảng trong `public/assets/models/README.md` (ví dụ `cactus_size-9.glb` ứng với ID `cactus-size-9`).

### 4. Format
GLB (glTF 2.0) không nén. Loader là `@babylonjs/loaders/glTF`, chỉ được tải khi manifest có file. **Chưa dùng Draco, meshopt, KTX2:** decoder mặc định lấy từ CDN ngoài, chưa cấu hình và chưa thử với COEP/CSP.

### 5–6. Manifest và variants (`src/config/models.ts`)
```ts
export const MODEL_FILES: Partial<Record<ModelKey, string>> = {
  carrot: "crops/carrot.glb",
  cactus: "cactus/cactus.glb",
  "cactus-size-9": "cactus/cactus_size-9.glb", // ưu tiên hơn cactus chung
  "sunflower-7": "crops/sunflower_petals-7.glb",
};
```
Bí ghép chỉ dùng model khi đủ mảnh cần thiết (2x2: corner; 3x3 trở lên: corner, edge, center), nếu thiếu thì giữ placeholder.

### 7. Load trong Babylon.js
`adapters/model-library.ts` làm sẵn: `LoadAssetContainerAsync` một lần cho mỗi file, rồi `instantiateModelsToScene(..., { doNotInstantiate: true })` cho mỗi ô. File lỗi hoặc thiếu chỉ ghi `console.warn` và giữ placeholder.

### 8. Scale, rotation, position, pivot
1 đơn vị = 1 ô. Pivot ở giữa ô, sát đáy. Apply All Transforms trước khi export, dùng +Y up mặc định. Trong game: Blender +X sang phải, -Y về phía gần camera, Z lên trên. Không cần xoay thủ công. Code đặt node tại z = -0.07 (mặt cỏ) và scale từ 0 đến 1 theo tiến độ lớn. Chiều cao tham chiếu từ placeholder: cỏ 0,3; bụi 0,6; cây 1,1; cà rốt 0,55; bí 0,26; hướng dương 0,75; xương rồng 0,34–1,0.

### 9. Animation
**Chưa hỗ trợ.** Loader dispose animation và skeleton của bản sao. Export tĩnh, không skin. Muốn phát animation cần thêm code quản lý vòng đời.

### 10. Material và texture
Dùng Principled BSDF (PBR), Metallic = 0 cho thực vật vì scene không có environment map. Base color nhúng trong GLB. Cùng một file thì các bản sao dùng chung material; hai file khác nhau **không** tự gộp material.

### 11. Tái sử dụng
Các bản sao dùng chung geometry và material (đã đo: 10 bản sao của file 3 mảnh cho 3 geometry, 3 material). Mỗi mesh của mỗi bản sao vẫn là một draw call, nên hãy join mesh trong Blender thành 1 mesh, 1 material.

### 12. Kiểm tra
Chạy `pnpm dev`, trồng cây, xem hướng, chân chạm đất, lớn dần, console không có cảnh báo `[verdant]`, và thu hoạch rồi trồng lại vài lần.

### Ví dụ hoàn chỉnh: thay cà rốt
1. Trong Blender, dựng cà rốt cao khoảng 0,55, origin ở chân, join thành một mesh, Apply All Transforms.
2. Export glTF Binary thành `apps/web/public/assets/models/crops/carrot.glb`.
3. Trong `src/config/models.ts` thêm `carrot: "crops/carrot.glb"`.
4. `pnpm --filter @verdant/web dev`, cho 2 hay + 2 wood, chạy:
```python
till()
plant(Entities.Carrot)
```
5. Cà rốt xuất hiện trên ô và lớn dần.

Luồng này đã được thử bằng một GLB kiểm tra tạm (3 khối đánh dấu trục), hiển thị đúng hướng; file thử đã gỡ. Chưa thử với model có texture thật.

**Thêm loại chưa có ID** (ví dụ treasure): thêm ID vào `ModelKey`, thêm dòng manifest, và tại chỗ tạo mesh trong `FarmScene` dùng `models.has(id) ? models.create(id) : placeholder`. Phần này là đề xuất, chưa triển khai.

## Tối ưu
Budget đề xuất (chưa đo), dựa trên số bản hiển thị trên farm 8×8 và kích thước trên màn hình (mỗi ô khoảng 100–200 px):

| Nhóm | Tam giác / model | Texture | Lý do |
|---|---|---|---|
| Cỏ | ≤ 150 | palette 256 | Phủ tới 64 ô, chi tiết khó thấy |
| Cà rốt, bụi, bí | ≤ 500 | 512 | Nhiều bản, vật thấp |
| Cây, hướng dương, xương rồng | ≤ 1.000 | 512 | Cao hơn, silhouette mang thông tin |
| Drone | ≤ 4.000 | 1024 | Ít bản, là tâm điểm nhìn |
| Props đơn | ≤ 800 | 256–512 | Ít bản |
| Đất, tường | ≤ 50 | chung | Lặp rất nhiều |

Ưu tiên một palette/atlas và 1 material mỗi model; file dưới khoảng 200 KB cho cây. Instancing hoặc thin instances chỉ nên làm sau khi đo thấy draw calls là vấn đề (đổi `doNotInstantiate`, cần kiểm tra lại scale theo từng ô). LOD chưa cần vì camera gần như cố định và zoom hẹp. Không load lại file (container được cache) và gọi `models.dispose()` khi hủy scene (đã có).
