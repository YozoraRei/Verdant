# Bù nhìn (Scarecrow) và bài toán N-Queens

Cơ chế riêng của VERDANT, **không có** trong The Farmer Was Replaced.

## API (mở khóa cùng Senses)
- `scarecrow()`: lần đầu đặt ở ô ngẫu nhiên (luôn giải được nếu bàn cờ có lời giải); các lần sau đặt tại ô của drone. Trả về `False` nếu ô đã có bù nhìn.
- `n_queens_solved()`: kiểm tra điều kiện hoàn thành.

## Sản lượng
Hệ số `1 + 1/(1+d)` trên hàng, cột, đường chéo; `d` là số ô. Ngoài tầm: 1×. Nhiều bù nhìn: lấy giá trị cao nhất. Sản lượng được làm tròn; không áp dụng cho vàng.

## Điều kiện giải xong
Đúng N bù nhìn trên nông trại N×N, không cặp nào cùng hàng, cột hoặc đường chéo. Ràng buộc này độc lập với hệ số sản lượng. Đặt sai thì dùng `clear()` để làm lại.

Gợi ý hướng giải: backtracking theo từng hàng.
