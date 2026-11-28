# Verdant — Báo cáo tính năng và lịch sử phát triển

> Phạm vi: ghi nhận những gì đã có trong repository, các commit được truy xuất và PR có bằng chứng đã merge. Không bao gồm đánh giá kiến trúc, đề xuất roadmap hoặc phân tích công việc tương lai. Phần prompt chính được để trống để bổ sung thủ công.

## 1. Tính năng hiện có

### 1.1. Nền tảng ứng dụng
- Ứng dụng web sử dụng Vite 7, React 19, TypeScript 5.9 và Babylon.js 8.
- Quản lý workspace bằng pnpm 10.
- Có launcher `main.py` để chạy các lệnh workspace từ thư mục gốc.
- Giao diện React/DOM được tổ chức tách biệt với phần thế giới 3D Babylon.js.

### 1.2. Layer 0 — Farm World
- Hiển thị thế giới farm 3D bằng Babylon.js.
- Có lưới farm gồm 4 plot (2×2), kèm tọa độ thế giới.
- Có địa hình/khối đất, chi tiết cỏ, đá, sương và hiệu ứng ánh sáng/bóng đổ.
- Có drone placeholder.
- Camera góc nhìn phối cảnh; kéo chuột để pan và cuộn chuột để zoom.
- Có hover outline và picking cho plot.
- Có lớp debug trục thế giới bật bằng F12.

### 1.3. Layer 1 — Code Workspace / Editor
- Giao diện workspace dạng DOM/React đặt phía trên vùng hiển thị 3D.
- Hỗ trợ nhiều cửa sổ editor Python.
- Tạo file mới bằng Ctrl+N / Cmd+N; có thể đổi tên file.
- Cửa sổ editor hỗ trợ kéo, thay đổi kích thước, focus/thứ tự hiển thị, minimize và close.
- Workspace có hệ tọa độ và thao tác pan/zoom riêng theo tài liệu Layer Architecture.
- Editor dùng textarea gốc của trình duyệt, có lớp tô màu cú pháp cơ bản và hỗ trợ Tab để thụt lề.
- Các nút Run/Step hiện bị vô hiệu hóa vì chưa có Python runtime; editor hiện là môi trường soạn thảo, chưa thực thi code.

### 1.4. Farm Progression / Research Tree
- Có màn hình tiến trình farm được mở từ khu vực Farm.
- Các node tiến trình được tổ chức theo nhánh và tier.
- Có đường nối giữa các node, bố cục dạng cây, điều chỉnh khoảng cách và kích thước.
- Có xử lý fit toàn cây trên màn hình hẹp và kiểm tra tính liên thông của cây.
- Các commit cho thấy giao diện đã được chuyển từ cửa sổ Farm Upgrade sang lớp Research toàn màn hình.

### 1.5. Inventory UI
- Có thanh inventory tài nguyên dạng compact trong farm workspace.
- Hiển thị các tài nguyên đã mở khóa, icon và số lượng mẫu.
- Có định dạng số thập phân và xử lý hiển thị số 0 ở cuối.
- Có tinh chỉnh style và ngăn việc chọn text ngoài ý muốn.
- Dữ liệu số lượng hiện là dữ liệu mẫu trong giao diện; chưa có bằng chứng về lưu trữ hoặc đồng bộ inventory.

### 1.6. Những phần chưa được triển khai trong trạng thái hiện tại
- Chưa có Python runtime để chạy code người chơi.
- Chưa có hệ thống hành động farm/crop simulation và game command execution hoàn chỉnh.
- Chưa có mission validation, scoring hoặc leaderboard hoạt động.
- Chưa có tài khoản, backend và persistence tiến trình được xác nhận trong implementation hiện tại.
- Fairy AI tutor mới nằm trong định hướng sản phẩm, chưa phải tính năng đang hoạt động.

## 2. Pull Requests đã merge

### PR #2 — Feat/layer 1 workspace editor
- Trạng thái: **Merged**.
- Merge commit: [4af0321](https://github.com/YozoraRei/Verdant/commit/4af03216a1ed89056465e4fecb934611e7e2582a).
- PR: https://github.com/YozoraRei/Verdant/pull/2
- Nội dung chính: triển khai Layer 1 workspace/editor, gồm cửa sổ code editor và các tương tác của workspace.
- Merge commit được ghi nhận ngày 2026-11-29 (giờ Việt Nam).

**Ghi chú:** PR #1 — “Rework web foundation: Vite + React + Babylon.js” xuất hiện trong danh sách PR đã truy xuất, nhưng không tìm thấy merge commit tương ứng trong lịch sử commit được kiểm tra. Vì vậy PR này không được liệt kê là PR đã merge trong báo cáo này.

## 3. Commit history

Danh sách dưới đây là 100 commit gần nhất mà GitHub trả về khi truy xuất lịch sử repository. Các commit được nhóm theo nội dung để dễ đọc; mỗi mã commit dẫn tới trang commit tương ứng. Thời gian của các commit trong đợt này tập trung vào ngày 2026-11-28 (UTC; tương ứng ngày 2026-11-28/29 theo giờ Việt Nam).

### 3.1. Inventory
- [42fda93](https://github.com/YozoraRei/Verdant/commit/42fda93ef1b882c5b03122612ad01808e5c8148c) — Add compact resource inventory bar
- [0b4e67b](https://github.com/YozoraRei/Verdant/commit/0b4e67bf7bedeaa8b6370e818e17551e60e7690e) — Render unlocked resource inventory in farm workspace
- [9dbacab](https://github.com/YozoraRei/Verdant/commit/9dbacabffb28008247e3472456e58946e769faa4) — Style the farm resource inventory bar
- [c113e62](https://github.com/YozoraRei/Verdant/commit/c113e62be07a429a2ae59d1305b4f680bb5f4711) — Clean up inventory component imports
- [c972e82](https://github.com/YozoraRei/Verdant/commit/c972e82bade2d9fca7b000920ef0b73ecd45d930) — Format inventory values with two decimal places
- [6ae8598](https://github.com/YozoraRei/Verdant/commit/6ae85985819d05aaa81ea43ddf95faa6a19457bd) — Show increasing sample inventory quantities
- [4a2460d](https://github.com/YozoraRei/Verdant/commit/4a2460dd3cf904d98fcf681fae61e253c33e6141) — Remove inventory bar background styling
- [45069ff](https://github.com/YozoraRei/Verdant/commit/45069ffff90a88de722a8fbdd3ab0b4c54ee6037) — Update inventory resource icons and number formatting
- [027b5af](https://github.com/YozoraRei/Verdant/commit/027b5afe7ba931f70e92240c25315d3af2eb4a9a) — Fix trailing-zero trimming in inventory amounts
- [9f4ba44](https://github.com/YozoraRei/Verdant/commit/9f4ba44060c5f8fff4551a4f1c7f32bb9612c4cd) — Prevent text selection in inventory bar

### 3.2. Research Tree / Farm Progression
- [606ddaa](https://github.com/YozoraRei/Verdant/commit/606ddaadcb62136de1184fbc960364c2f085f396) — Add farm progression window
- [40c41a1](https://github.com/YozoraRei/Verdant/commit/40c41a1ddb22aaf16eea4db1629bdcc577255e46) — Open farm progression window from Farm button
- [3299b17](https://github.com/YozoraRei/Verdant/commit/3299b17c43559780c33a483ef9128e5197aae991) — Style farm progression window with green unlock tree canvas
- [8b3bd66](https://github.com/YozoraRei/Verdant/commit/8b3bd668868a683eec0094e560298dd9a9e710bb) — Position farm progression window in game workspace
- [5882204](https://github.com/YozoraRei/Verdant/commit/58822040201cec889cbbc3d40cebc424bd8bdbf1) — feat(web): add full-screen farm research layer
- [5063177](https://github.com/YozoraRei/Verdant/commit/50631771ab96ce330473cf07e1ecd19186fb09aa) — style(web): add full-screen farm research presentation
- [ee57f54](https://github.com/YozoraRei/Verdant/commit/ee57f5470842c834fc8be59ce35d62a7d999e107) — feat(web): open farm research as a full-screen layer
- [0b5412c](https://github.com/YozoraRei/Verdant/commit/0b5412c6d92a13e151be7a60057790efbf04b5e8) — style(web): use local system font fallbacks for research layer
- [5b14e55](https://github.com/YozoraRei/Verdant/commit/5b14e55ab677d766ee6212627ae8d2dc3e64c65d) — refactor(web): replace farm window with full-screen research layer
- [c50dd3a](https://github.com/YozoraRei/Verdant/commit/c50dd3abf6b7bdb7753ead25c5f21cd95ca76b7b) — style(web): remove obsolete farm window styles
- [8fa04b3](https://github.com/YozoraRei/Verdant/commit/8fa04b3bbd1c48e6d9393431b8f2e1f99106a504) — fix(web): keep research layer semantic and remove unused shortcut hint
- [6813b18](https://github.com/YozoraRei/Verdant/commit/6813b18833723f25cbcc306655b669648f51de79) — style(web): remove unused search shortcut styling
- [9eac2b9](https://github.com/YozoraRei/Verdant/commit/9eac2b9d99f052469644be6946a2955888aec3a5) — refactor(web): rebuild farm features as a research tree
- [a458b48](https://github.com/YozoraRei/Verdant/commit/a458b483d4da7f65f2bcc907433a02494030c3bc) — style(web): match the research tree presentation
- [17952f3](https://github.com/YozoraRei/Verdant/commit/17952f370dd3beced4baa9d6ccb166c8c47c517a) — fix(web): align expansion branch and remove custom detail popup
- [04e09f4](https://github.com/YozoraRei/Verdant/commit/04e09f4a4d3bcb0dee845154d91c4c2c4e9301d1) — style(web): remove custom research detail popup
- [74b137e](https://github.com/YozoraRei/Verdant/commit/74b137e151d15d3b4c814c822798300cb802a00e) — fix(web): tidy research tree layout and imports
- [c74edc8](https://github.com/YozoraRei/Verdant/commit/c74edc88e0b637bdef14aa94e742c5193b138aef) — refactor(web): match the original farm research tree layout
- [d604f61](https://github.com/YozoraRei/Verdant/commit/d604f61d9fc97016384e811cee6979393c3d99a0) — style(web): match the original farm research tree layout
- [9e81a9e](https://github.com/YozoraRei/Verdant/commit/9e81a9e089a85a220eb9fa2f01b3357fe58b1102) — feat(web): connect research tree controls to workspace actions
- [144b6c2](https://github.com/YozoraRei/Verdant/commit/144b6c289890d2a252dae370f27eeb5120ffb59a) — fix(web): show information window above research tree
- [1295c2c](https://github.com/YozoraRei/Verdant/commit/1295c2cb3a69b969f91771d2960beda1d909cf72) — fix(web): position megafarm on its own research branch
- [eac0b91](https://github.com/YozoraRei/Verdant/commit/eac0b91ea8d0e2827050ff5145bc29c527a3c738) — refactor(web): reproduce the reference research tree layout
- [4d40825](https://github.com/YozoraRei/Verdant/commit/4d40825d491025b1cd583299a95fe16e0d82c535) — style(web): match research node states and connections
- [57071cd](https://github.com/YozoraRei/Verdant/commit/57071cdffeecc4a615375f8f9a072076a0b21d07) — Adjust research tree connections
- [e501a74](https://github.com/YozoraRei/Verdant/commit/e501a74a60072c072a2dd600c84249eec95e0baf) — Update research tree colors
- [e4d2ad4](https://github.com/YozoraRei/Verdant/commit/e4d2ad46b5e1db9efeed4974f2a85e4b1b163896) — Keep fertilizer branch and connect watering to sunflowers
- [2a1fb2d](https://github.com/YozoraRei/Verdant/commit/2a1fb2d413c49019336f149475bf888bc6b9334c) — Adjust vertical research branches
- [9e74c10](https://github.com/YozoraRei/Verdant/commit/9e74c1045954cb6fe98cb2f9b9fa58fbc80abd80) — Update research tree styling
- [c2bf622](https://github.com/YozoraRei/Verdant/commit/c2bf622612e3191198b5a7456cbb0514b868055b) — Match farm scene background color
- [8e28df9](https://github.com/YozoraRei/Verdant/commit/8e28df9e2846c32a1b33f4afb7748ed64cf79a13) — Keep enlarged research borders within node bounds
- [e0d9f88](https://github.com/YozoraRei/Verdant/commit/e0d9f8847eb4928c6a4c23a8913b31241eb74aea) — Rearrange research tree and add pan zoom
- [cf1abc5](https://github.com/YozoraRei/Verdant/commit/cf1abc574a8ee7a5d545919f0d089ef34155675) — Refine research tree styling and navigation
- [1356667](https://github.com/YozoraRei/Verdant/commit/135666797130480d9370030d71a751c0c9ee3b2b) — Finalize research tree sizing and event types
- [f5e87c3](https://github.com/YozoraRei/Verdant/commit/f5e87c3e824ed48e1d3f5423cdb8e0664f2da5ad) — Fit revised research tree canvas
- [e9dc8e4](https://github.com/YozoraRei/Verdant/commit/e9dc8e4f5c56639f76309ba478284b8871236410) — Use explicit React pointer event types
- [72a47f6](https://github.com/YozoraRei/Verdant/commit/72a47f6f901a7225903eb8b4b1d4b0a6ecc82407) — Tighten research node spacing
- [53a9a34](https://github.com/YozoraRei/Verdant/commit/53a9a34984ed940d9905958a31ff011352634ec4) — Update farm terrain palette
- [626d403](https://github.com/YozoraRei/Verdant/commit/626d4031fa3c58d0cf55fa8ec8635471e8a4195d) — Warm sunlight and restore farm terrain details
- [ebe3d37](https://github.com/YozoraRei/Verdant/commit/ebe3d372a0c50eccd97e194e0e159d2569c4e195) — Simplify farm upgrade styling and navigation
- [2e4b446](https://github.com/YozoraRei/Verdant/commit/2e4b44691ca8745ef7a4bb1bb1b97bbb65dc801b) — Refine farm upgrade navigation and tree layout
- [766bc55](https://github.com/YozoraRei/Verdant/commit/766bc5546062e7a86c6a477cb41bbf25e0d6a9b5) — Hide workspace toolbar while viewing farm upgrades
- [b962837](https://github.com/YozoraRei/Verdant/commit/b9628375b4940f99c0c8536088b0beb826005d9b) — Reorganize farm upgrade nodes into clear progression tiers
- [d92c3ed](https://github.com/YozoraRei/Verdant/commit/d92c3edb81951e069f64162e27d39ba46c2a7135) — Refine research node proportions
- [ee54976](https://github.com/YozoraRei/Verdant/commit/ee54976000a6c9be2fd086fbb7d0936cc652abdb) — Remove obsolete upgrade toolbar styles
- [790c055](https://github.com/YozoraRei/Verdant/commit/790c0553b5947c199539b0aee4a5fcd03db81094) — Resize farm soil tiles to 1x1x5
- [484ca5c](https://github.com/YozoraRei/Verdant/commit/484ca5c9664e9cc88276edeb5fc77e8894acee2a) — Refactor research tree layout and orthogonal routing
- [9f40a43](https://github.com/YozoraRei/Verdant/commit/9f40a43fd9a0ae9cc521a75f46d07c09e6e53098) — Restyle research tree nodes and canvas
- [dd3b995](https://github.com/YozoraRei/Verdant/commit/dd3b995d804a6b8106956865e7c77b828af8ec75) — Route complete orthogonal child connector buses
- [b8da838](https://github.com/YozoraRei/Verdant/commit/b8da8381997cf23d37ca8af24480423a9382a7a9) — Improve full-tree fit on narrow screens
- [e4292b5](https://github.com/YozoraRei/Verdant/commit/e4292b58efc0bf34f89a7269c6ee8eb55a1ec75d) — Validate complete research tree connectivity
- [f2c7d82](https://github.com/YozoraRei/Verdant/commit/f2c7d82f44532b5928ff141f99e79f02ee439266) — Pack research tree using compact contour layout
- [b1a34dc](https://github.com/YozoraRei/Verdant/commit/b1a34dc5f456417693778b5d3a76d8e74dfe1634) — Restore research node palette and strengthen card borders

### 3.3. Farm World / Babylon Scene
- [5d52926](https://github.com/YozoraRei/Verdant/commit/5d5292601a13efbea6f39cee9e270f222f13ed92) — Refine farm terrain colors, fog, and stone details
- [b14d110](https://github.com/YozoraRei/Verdant/commit/b14d110dba22c3e38a3ecc2f5f10dff504a1b8d6) — Refine farm tile geometry and remove incorrect fog
- [7aa3beb](https://github.com/YozoraRei/Verdant/commit/7aa3beb25865dca9770b3428beb87966e6b3620f) — Extend uniform soil blocks and add small side-mounted stones
- [55a1006](https://github.com/YozoraRei/Verdant/commit/55a10065765618bca3283f34032456428a4e73cd) — Embed side stones and prevent grass shadow artifacts
- [23dfc68](https://github.com/YozoraRei/Verdant/commit/23dfc68d96bf6c1579360866846e76b9d7ed4ec7) — Add soil plot hover outline and disable drone shadows
- [238149b](https://github.com/YozoraRei/Verdant/commit/238149b38f74397f4e12dd64c39280e7a7522e01) — Fix plot hover matching and clear outline after drag
- [5d363af](https://github.com/YozoraRei/Verdant/commit/5d363af488ce75f31eabae5087aa2516a934cf8e) — Remove unused drone mesh reference
- [f0a678e](https://github.com/YozoraRei/Verdant/commit/f0a678e41833df723c4927f9a71017f1553d871c) — Align soil hover picking and switch outline to mustard
- [95cde7b](https://github.com/YozoraRei/Verdant/commit/95cde7bd2ba820a80c554a4349c1e5aba3d20972) — Restore farm fog and set hover outline to white
- [48c90bc](https://github.com/YozoraRei/Verdant/commit/48c90bcc18791d11dceded15d1d366f46fc23ad0) — Add deep soil blocks fading into a mist ground layer
- [cb2402c](https://github.com/YozoraRei/Verdant/commit/cb2402c4c6b38463d7bbee2a9fba3e7be10ea637) — Blend soil gradient into scene background
- [7dc532c](https://github.com/YozoraRei/Verdant/commit/7dc532cc1c501f0e103161369f650e66991633fc) — Simplify soil fade colors and disable soil shadows
- [367d056](https://github.com/YozoraRei/Verdant/commit/367d0563d655b3c329a8ab5281dcb4f3994be15b) — Adjust soil lighting toward camera-facing side
- [43057d3](https://github.com/YozoraRei/Verdant/commit/43057d3db22fa000ac42d51e1f843fc2ddf519e1) — Add F12 world-axis debug overlay
- [13dd620](https://github.com/YozoraRei/Verdant/commit/13dd6202371fc02bc632db4e1ad9f4e4aceb7501) — Align debug axis labels and lift ground axes for visibility
- [1d7d809](https://github.com/YozoraRei/Verdant/commit/1d7d809374353d9a82d69180cfb55eaae49264bf) — Swap debug X/Y directions and align soil fade to world Z
- [0322e1a](https://github.com/YozoraRei/Verdant/commit/0322e1af3a274e8b1eb8bf796b8a2fbda3ab924a) — Simplify soil vertex position lookup
- [db454f8](https://github.com/YozoraRei/Verdant/commit/db454f808ef95f4d2cfa1f2cea5910a6e0d5a751) — Switch farm scene to Babylon Y-up coordinates and update soil gradient
- [d127da4](https://github.com/YozoraRei/Verdant/commit/d127da402b4383873e1977d96f26cb90056a5869) — Clarify Y-up world coordinate conventions
- [309e683](https://github.com/YozoraRei/Verdant/commit/309e68310b8b370ab1001acf266571888ef2ce30) — Adopt XY ground plane with positive Z down across farm scene
- [c2d17a5](https://github.com/YozoraRei/Verdant/commit/c2d17a5edb98d97efe44d1d8bbe42ad61e9104b6) — Fix debug axis labels and document Z-down scene geometry
- [3a0870b](https://github.com/YozoraRei/Verdant/commit/3a0870bbbd5e3c5caa5518fbcc255264b238db93) — Rotate farm camera 270 degrees and limit stones to upper soil layer
- [2401fa9](https://github.com/YozoraRei/Verdant/commit/2401fa9843e45155ef0b240cfcdbc5faa562fa78) — Remove obsolete camera pivot after fixed-target rotation
- [c0c441c](https://github.com/YozoraRei/Verdant/commit/c0c441cbc297d07b111c31ceb2dff6bf6328b5e7) — Align farm camera axes and tighten soil gradient
- [c2436cb](https://github.com/YozoraRei/Verdant/commit/c2436cb60d5dfc5b1e9e1ee6ee14634ce83d214a) — Restore 60-degree camera and move soil gradient to surface

### 3.4. Workspace / Editor / Information UI
- [64d986b](https://github.com/YozoraRei/Verdant/commit/64d986bf5fa23c3032f1a4572ab73c6e8693a36a) — Add draggable information window with navigation
- [2a29a66](https://github.com/YozoraRei/Verdant/commit/2a29a66b3c26d6b792fd727c4be5b72c46ebdabf) — Move workspace toolbar right and open info window
- [3691dde](https://github.com/YozoraRei/Verdant/commit/3691dde7a9c36d8a765d4461ee2ff4369c281825) — Style information window and right-aligned toolbar
- [3bc6a59](https://github.com/YozoraRei/Verdant/commit/3bc6a59f0329ef25e7d68561952cf0109a7305bf) — Preserve newline behavior for new editor files
- [1718a86](https://github.com/YozoraRei/Verdant/commit/1718a86e1da7a1d754a1cbcb986751d7cb564c73) — Fix newline in newly created editor scripts

### 3.5. Repository / merge records
- [4af0321](https://github.com/YozoraRei/Verdant/commit/4af03216a1ed89056465e4fecb934611e7e2582a) — Merge pull request #2: Feat/layer 1 workspace editor
- [7c47cca](https://github.com/YozoraRei/Verdant/commit/7c47cca88fa8ab306252d53c46ce695e5ba3b6cc) — update
- [636e9fe](https://github.com/YozoraRei/Verdant/commit/636e9fee146be68f6baeee5b0af3627ee29dbb1d) — Delete pnpm-lock.yaml

## 4. Prompt chính đã sử dụng

<!-- Người dùng sẽ tự bổ sung nội dung prompt chính tại đây. -->

