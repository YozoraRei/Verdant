# VERDANT --- Cybersecurity Review & Checklist

- **Tài liệu:** VERDANT Cybersecurity
- **Phiên bản:** 1.0
- **Ngày lập:** 19/12/2026
- **Phạm vi:** Bảo mật khi công khai backend VERDANT qua Tailscale Funnel và các yêu cầu bảo vệ trước khi mở rộng API.
- **Trạng thái:** Bản đánh giá ban đầu; cần cập nhật khi kiến trúc hoặc endpoint thay đổi.

---

## 1. Mục tiêu và nguyên tắc

Tài liệu này ghi nhận bề mặt tấn công hiện tại, rủi ro khi vận hành Tailscale Funnel liên tục và các kiểm tra bảo mật cần hoàn thành trước khi VERDANT xử lý tài khoản hoặc dữ liệu người dùng.

Nguyên tắc:

1. Chỉ công khai những dịch vụ và endpoint thực sự cần thiết.
2. HTTPS bảo vệ đường truyền, nhưng **không thay thế xác thực và phân quyền**.
3. Mọi endpoint xử lý dữ liệu người dùng phải xác minh danh tính và quyền truy cập ở backend.
4. Secret chỉ được lưu ở phía server hoặc secret manager phù hợp; không đưa vào frontend hay repository.
5. Chỉ triển khai biện pháp bảo mật phù hợp MVP, tránh mở rộng ngoài phạm vi đã thống nhất.
6. Phân biệt rõ trạng thái đã xác minh, chưa kiểm tra và đề xuất.

## 2. Kiến trúc và hiện trạng đã ghi nhận

### 2.1 Luồng truy cập

```text
Internet
   |
   | HTTPS
   v
Tailscale Funnel
   |
   | proxy tới localhost
   v
FastAPI — 127.0.0.1:8000
   |
   +-- GET /api/health
```

Thông tin môi trường được ghi nhận trong quá trình triển khai:

- Máy chủ: Windows tại nhà/trọ.
- Backend: FastAPI, cổng nội bộ `8000`.
- Funnel URL đã được cấp: `https://tuf-dash-f15.tail3d3eba.ts.net/`.
- Endpoint kiểm tra sức khỏe: `/api/health`.
- Truy cập endpoint qua mạng di động (tắt Wi-Fi, dùng 4G/5G) đã được người dùng xác nhận thành công.
- Backend hiện được ghi nhận chỉ có endpoint health; chưa có API tài khoản hoặc dữ liệu người dùng.
- Chưa xác nhận việc chuyển Funnel sang chế độ nền bằng `tailscale funnel --bg` và chưa xác nhận khả năng tự phục hồi sau khi Windows khởi động lại.

**Lưu ý:** URL Funnel là thông tin định tuyến công khai, không phải cơ chế bảo vệ. Bất kỳ endpoint nào được Funnel chuyển tiếp có thể được người dùng Internet truy cập nếu không có lớp kiểm soát phù hợp.

## 3. Đánh giá rủi ro khi chạy Funnel 24/7

| Rủi ro | Mức độ hiện tại | Nhận định |
|---|---|---|
| Endpoint công khai bị gọi bởi người lạ | Trung bình | `/api/health` hiện không yêu cầu đăng nhập. Không ghi nhận endpoint dữ liệu người dùng ở thời điểm lập tài liệu. |
| API bị spam hoặc gửi request quá mức | Trung bình | Chưa ghi nhận rate limiting hoặc cơ chế chống lạm dụng. |
| Lộ dữ liệu | Thấp ở hiện trạng đã biết; có thể tăng cao | Hiện chưa ghi nhận API trả dữ liệu cá nhân. Rủi ro tăng khi thêm tài khoản, hồ sơ hoặc tiến trình. |
| Lỗ hổng ứng dụng/backend | Chưa đánh giá | Chưa thực hiện security review hoặc penetration test. |
| Gián đoạn dịch vụ | Trung bình | Mất điện, mất Internet, máy tắt, backend dừng hoặc Funnel mất kết nối đều có thể làm dịch vụ không truy cập được. |
| Tiêu thụ tài nguyên | Thấp đến trung bình | Request tự động hoặc bất thường có thể tiêu thụ CPU, RAM và băng thông. |
| Rủi ro vận hành máy 24/7 | Thấp đến trung bình | Cần theo dõi nhiệt độ, nguồn điện, cập nhật hệ điều hành và độ ổn định phần cứng. |
| Cấu hình sai làm lộ dịch vụ khác | Chưa xác minh | Cần đảm bảo chỉ Funnel backend, không phải Vite dev server hoặc cổng quản trị, được công khai. |

Mức độ trên là đánh giá định tính dựa trên thông tin hiện có, không phải kết quả kiểm thử bảo mật độc lập.

## 4. Biện pháp bảo vệ bắt buộc theo giai đoạn

### 4.1 Trong giai đoạn phát triển hiện tại

- [ ] Xác minh Funnel chỉ chuyển tiếp đến FastAPI tại `127.0.0.1:8000`.
- [ ] Không công khai Vite dev server, cổng quản trị hoặc các dịch vụ nội bộ khác.
- [ ] Giữ Windows Firewall ở chế độ phù hợp; không mở inbound Internet trực tiếp tới cổng `8000` nếu không cần thiết.
- [ ] Chỉ giữ các endpoint cần thiết; không thêm endpoint debug hoặc thông tin cấu hình nhạy cảm.
- [ ] Không trả stack trace, đường dẫn nội bộ, biến môi trường hoặc secret trong response.
- [ ] Không ghi API key, token, mật khẩu hoặc secret vào log.
- [ ] Cập nhật Windows, Tailscale, Python và các dependency backend định kỳ.
- [ ] Theo dõi log và tài nguyên máy chủ khi có dấu hiệu request bất thường.

### 4.2 Trước khi triển khai đăng nhập

- [ ] Chọn Supabase Auth làm hệ thống định danh theo quyết định kiến trúc của dự án.
- [ ] FastAPI xác minh access token/JWT từ Supabase trước khi xử lý endpoint được bảo vệ.
- [ ] Kiểm tra chữ ký, issuer, audience và thời hạn token theo cấu hình xác thực được chọn.
- [ ] Không tin `user_id` do frontend tự gửi; lấy danh tính từ token đã xác minh.
- [ ] Xây dựng phân quyền tối thiểu: người dùng chỉ được truy cập dữ liệu thuộc quyền của mình.
- [ ] Kiểm tra cả trường hợp chưa đăng nhập, token sai, token hết hạn và người dùng truy cập dữ liệu của người khác.
- [ ] Không đưa Supabase service-role key hoặc secret backend vào mã frontend.
- [ ] Cấu hình CORS chỉ cho các origin frontend thực sự cần thiết; CORS không thay thế xác thực.

### 4.3 Trước khi lưu dữ liệu người dùng

- [ ] Áp dụng nguyên tắc least privilege cho database và backend.
- [ ] Bật và kiểm thử Row Level Security (RLS) cho các bảng có dữ liệu người dùng trong Supabase.
- [ ] Kiểm tra quyền đọc/ghi/sửa/xóa ở cả API và database.
- [ ] Không trả dữ liệu nhạy cảm vượt quá nhu cầu của frontend.
- [ ] Có quy trình backup và kiểm tra khả năng khôi phục dữ liệu.
- [ ] Xác định dữ liệu nào được phép ghi log; tránh lưu token, mật khẩu hoặc dữ liệu nhạy cảm không cần thiết.

### 4.4 Trước khi mở rộng API ra Internet

- [ ] Thiết lập rate limiting phù hợp cho endpoint công khai và endpoint đăng nhập.
- [ ] Giới hạn kích thước request và thời gian xử lý hợp lý.
- [ ] Validate dữ liệu đầu vào bằng schema; không tin dữ liệu từ client.
- [ ] Xử lý lỗi an toàn, không để lộ stack trace.
- [ ] Kiểm tra dependency có lỗ hổng đã biết và cập nhật bản vá phù hợp.
- [ ] Kiểm tra log truy cập, lỗi xác thực và dấu hiệu lạm dụng.
- [ ] Thực hiện kiểm thử quyền truy cập chéo giữa hai tài khoản thử nghiệm.

## 5. Checklist kiểm tra định kỳ

| Hạng mục | Tần suất đề xuất | Trạng thái |
|---|---|---|
| Kiểm tra Funnel status và đích proxy | Khi thay đổi cấu hình; kiểm tra định kỳ | Chưa kiểm tra định kỳ |
| Kiểm tra `/api/health` từ mạng ngoài | Sau thay đổi mạng/backend | Đã xác minh truy cập ngoài thành công |
| Kiểm tra không lộ Vite dev server/cổng khác | Trước mỗi lần mở rộng triển khai | Chưa kiểm tra |
| Rà soát log và request bất thường | Hàng tuần khi chạy công khai | Chưa thiết lập |
| Cập nhật Windows/Tailscale/dependencies | Hàng tháng và khi có bản vá quan trọng | Chưa xác minh quy trình |
| Kiểm tra token và phân quyền | Mỗi lần thay đổi auth/API | Chưa triển khai |
| Kiểm tra RLS và quyền database | Mỗi lần thay đổi schema/policy | Chưa triển khai |
| Kiểm tra backup/restore | Định kỳ sau khi có dữ liệu quan trọng | Chưa triển khai |

## 6. Tiêu chí xử lý sự cố

Nếu phát hiện request bất thường, dữ liệu bị lộ hoặc nghi ngờ máy chủ bị xâm nhập:

1. Ngừng công khai Funnel nếu cần để cô lập dịch vụ.
2. Giữ lại log liên quan; không đăng công khai token hoặc thông tin nhạy cảm.
3. Xác định endpoint, dữ liệu và tài khoản có thể bị ảnh hưởng.
4. Thu hồi hoặc xoay vòng token/secret có nguy cơ bị lộ.
5. Vá nguyên nhân và kiểm thử lại trước khi bật Funnel.
6. Ghi nhận sự cố, thời điểm, ảnh hưởng và biện pháp khắc phục.

## 7. Trạng thái hiện tại và việc tiếp theo

### Đã xác minh

- [x] Backend FastAPI có endpoint `/api/health`.
- [x] Funnel đã được khởi chạy và cung cấp URL HTTPS công khai.
- [x] Người dùng xác nhận truy cập `/api/health` từ mạng di động thành công.

### Chưa xác minh hoặc chưa triển khai

- [ ] Funnel chạy nền bằng `--bg`.
- [ ] Funnel tự hoạt động lại sau khi Windows khởi động lại/đăng nhập.
- [ ] Kiểm tra toàn bộ cổng và dịch vụ đang công khai.
- [ ] Rate limiting và giám sát request.
- [ ] Supabase Auth và xác minh JWT tại FastAPI.
- [ ] Phân quyền dữ liệu và RLS.
- [ ] Kiểm thử bảo mật các API ngoài endpoint health.

### Thứ tự ưu tiên đề xuất

1. Hoàn tất vận hành Funnel ổn định.
2. Giữ bề mặt công khai tối thiểu trong khi backend chưa có xác thực.
3. Triển khai Supabase Auth và xác minh JWT ở FastAPI trước khi thêm API dữ liệu cá nhân.
4. Bổ sung phân quyền, RLS, rate limiting và logging an toàn khi mở rộng API.
5. Kiểm thử lại toàn bộ luồng trước khi đưa người dùng thật vào sử dụng.

---

## 8. Quy tắc cập nhật tài liệu

Mỗi lần thay đổi kiến trúc mạng, xác thực, database hoặc endpoint công khai, cần cập nhật tài liệu này. Không đánh dấu một mục là **Đạt** chỉ vì đã viết code; cần có kết quả kiểm thử tương ứng.

Các trạng thái được dùng:

- **Đã xác minh:** Có kết quả kiểm thử hoặc bằng chứng vận hành.
- **Chưa kiểm tra:** Chưa có bằng chứng xác nhận.
- **Chưa triển khai:** Chưa có chức năng/biện pháp tương ứng.
- **Không đạt:** Đã kiểm tra và phát hiện vấn đề cần khắc phục.
