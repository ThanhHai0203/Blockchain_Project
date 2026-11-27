# Kịch bản demo web — phần Hải

Đây là hướng dẫn nghiệm thu, chưa phải biên bản xác nhận nhóm đã diễn tập. Chạy trên Ganache Desktop và MetaMask thật theo `HUONG_DAN_CHAY_WEB.md`.

## Chuẩn bị trước buổi trình bày

- Một workspace Ganache có ít nhất ba tài khoản test; deploy Election mới ở Setup.
- ABI và địa chỉ trong `deployments/local.json` thuộc workspace đang dùng.
- Flask đang chạy, giao diện đã build; mở `http://127.0.0.1:5000` trên Chrome/Edge có MetaMask.
- MetaMask có ví admin và hai ví cử tri; đúng RPC, Chain ID và có ETH thử nghiệm.
- Mở thêm cửa sổ xem công khai không kết nối ví.
- Chuẩn bị hai ứng viên và hai địa chỉ cử tri. Không dùng lần deploy đã Closed để bắt đầu demo.

## Demo chung 10 phút

| Thời gian | Người thực hiện | Nội dung và dấu hiệu đạt |
| --- | --- | --- |
| 0–2 phút | Tuyên | Giới thiệu quy tắc hợp đồng, Remix và deploy; đối chiếu địa chỉ admin và hợp đồng |
| 2–3 phút | Hải | Mở trang công khai, cho thấy Setup và danh sách trống; kết nối ví admin |
| 3–4 phút | Hải | Đăng ký hai cử tri, thêm hai ứng viên; chờ xác nhận từng giao dịch; mở bầu cử |
| 4–5 phút | Hải | Chuyển sang ví cử tri 1; chọn ứng viên; ký phiếu; trình bày hash và trạng thái Đã bỏ phiếu |
| 5–6 phút | Hải | Cửa sổ công khai cập nhật số phiếu mà không kết nối ví; chuyển cử tri 2, bỏ phiếu cho ứng viên khác |
| 6–7 phút | Hải | Chỉ ra tổng hai phiếu và trường hợp hòa; nút của người đã bỏ phiếu bị khóa |
| 7–8 phút | Tuyên | Chạy ca revert bỏ phiếu trùng từ test hợp đồng để cho thấy kiểm tra vẫn có hiệu lực ngoài giao diện |
| 8–9 phút | Hải | Trở về ví admin, đóng; giao diện Closed, kết quả giữ nguyên và mọi nút bỏ phiếu bị khóa |
| 9–10 phút | Tuyên và Hải | Bảng gas; giới hạn bầu cử công khai; phân công và các kết quả kiểm thử |

## Kiểm tra riêng trước khi nghiệm thu

| Ca | Cách làm | Kết quả mong đợi |
| --- | --- | --- |
| Hủy ký | Khi cuộc còn Open, cử tri chưa bỏ phiếu bấm bỏ phiếu rồi từ chối trong MetaMask | Thông báo đã hủy, số phiếu không tăng; thử lại được |
| Đổi tài khoản | Chuyển từ admin sang cử tri hoặc ví chưa đăng ký | Quyền quản trị biến mất, tư cách cử tri cập nhật |
| Sai mạng | Chuyển ví sang mạng khác | Hiện sai mạng, khóa thao tác ghi; vẫn xem kết quả qua API |
| Đổi lại đúng mạng | Chọn Ganache đúng RPC | Quyền phù hợp được khôi phục sau cập nhật |
| Ví chưa đăng ký | Kết nối một tài khoản khác | Hiện Chưa được đăng ký, không cho chọn phiếu |
| Ganache tắt | Dừng workspace khi trang đang mở | Cảnh báo kết nối/dữ liệu cũ, giữ số liệu đã tải, khóa ghi |
| Ganache khôi phục | Mở lại đúng workspace | Trang tự đọc lại và bỏ cảnh báo; nếu reset chain, deploy lại và khởi động Flask |
| Hai ứng viên trùng tên | Thêm hai tên giống nhau trong Setup | Mỗi người có mã khác nhau, web hiển thị cả mã |

Lưu ảnh hoặc hash tại các mốc: thêm dữ liệu, Open, phiếu được xác nhận, trang công khai cập nhật và Closed. Điền ngày chạy, người thực hiện và kết quả thực tế vào báo cáo kiểm thử sau khi đã làm; không đánh dấu trước các bước chưa nghiệm thu.
