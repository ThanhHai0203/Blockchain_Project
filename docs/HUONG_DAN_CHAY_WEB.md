# Chạy ứng dụng bầu cử trên máy của bạn

Ứng dụng có ba phần: Ganache lưu blockchain thử nghiệm; Flask đọc hợp đồng; trang web dùng MetaMask để gửi giao dịch. Kết quả công khai không cần ví.

## 1. Cài thư viện (chỉ cần làm lần đầu)

Mở PowerShell trong thư mục chứa `package.json`:

```powershell
npm.cmd ci
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
npm.cmd run build
npm.cmd run build:web
```

Node.js cần từ 22.13.0. Python từ 3.11 được khuyến nghị; lần kiểm tra này dùng Python 3.13.0. Thư viện Python được ghim trong `backend/requirements.txt`; npm dùng `package-lock.json`.

## 2. Mở Ganache Desktop và triển khai hợp đồng

Mở Ethereum workspace có ít nhất ba tài khoản test, bật Automine. Kiểm tra RPC và Chain ID thực tế. Với cấu hình mặc định:

```powershell
npm.cmd run deploy:ganache
```

Nếu khác mặc định, thay đúng thông số workspace trước khi deploy:

```powershell
$env:GANACHE_RPC_URL = "http://127.0.0.1:7545"
$env:GANACHE_CHAIN_ID = "1337"
npm.cmd run deploy:ganache
```

Script tạo `deployments/local.json`. Tài khoản Ganache đầu tiên được dùng triển khai là admin; đối chiếu địa chỉ `Admin` được in sau deploy. Mỗi lần deploy tạo cuộc bầu cử mới, không tiếp tục cuộc cũ. Khi đổi deployment, khởi động lại Flask và tải lại trang.

## 3. Mở trang web (cách đơn giản)

Sau khi build giao diện, chạy:

```powershell
.\.venv\Scripts\python.exe -m flask --app backend.app run --host 127.0.0.1 --port 5000
```

Giữ terminal mở, truy cập **http://127.0.0.1:5000** bằng Chrome hoặc Edge có MetaMask. Flask phục vụ cả giao diện đã build lẫn API; không cần Vite khi trình diễn bản này. Có thể bấm đúp `CHAY_WEB.bat` sau khi hoàn tất bước cài đặt và deploy.

Để phát triển giao diện với tự cập nhật, giữ Flask chạy rồi mở terminal thứ hai:

```powershell
npm.cmd run dev:web
```

Truy cập **http://127.0.0.1:5173**. Lệnh này dùng rõ `frontend/vite.config.js`, nên proxy `/api` được nạp đúng.

## 4. Chuẩn bị MetaMask

1. Thêm mạng thử nghiệm với URL RPC và Chain ID trùng workspace Ganache; tên mạng có thể đặt `Ganache lớp` và ký hiệu tiền là `ETH`.
2. Nhập **tài khoản test** từ Ganache vào MetaMask bằng chức năng nhập tài khoản. Chuẩn bị ví admin và hai ví cử tri. Không nhập ví thật vào Ganache và không đưa khóa vào mã nguồn.
3. Mở đúng trang web trên trình duyệt có MetaMask, bấm **Kết nối MetaMask**. Kiểm tra địa chỉ ví, mạng và vai trò được hiển thị.
4. Nếu trang không thấy MetaMask, kiểm tra tiện ích có được bật cho trình duyệt/trang đó không. Trình duyệt nhúng trong ứng dụng thường không có tiện ích ví; mở URL bằng Chrome/Edge.

## 5. Dùng thử một cuộc bầu cử

- **Ví admin, giai đoạn chuẩn bị:** đăng ký hai địa chỉ cử tri; thêm hai ứng viên; chờ từng giao dịch được xác nhận; bấm mở bầu cử.
- **Ví cử tri thứ nhất:** đổi tài khoản trong MetaMask. Trang tự cập nhật tư cách. Chọn ứng viên và bấm bỏ phiếu, xác nhận trong ví.
- **Ví cử tri thứ hai:** thực hiện tương tự. Số phiếu và trạng thái cập nhật sau biên nhận.
- **Người xem:** mở cửa sổ khác mà không kết nối ví; số phiếu vẫn được tải từ Flask.
- **Ví admin:** bấm đóng bầu cử. Phiếu mới bị khóa, kết quả vẫn xem được.

Admin không tự có quyền bỏ phiếu: nếu muốn tham gia, phải đăng ký địa chỉ admin trong giai đoạn chuẩn bị. Tên trùng được phân biệt bằng mã ứng viên. Hệ thống không ẩn lựa chọn; một người có nhiều ví vẫn cần được ban tổ chức kiểm soát danh sách bên ngoài.

## 6. Thông báo lỗi thường gặp

| Hiện tượng | Cách xử lý |
| --- | --- |
| Chưa có cấu hình hợp đồng | Mở Ganache, chạy `npm.cmd run deploy:ganache`, khởi động lại Flask. |
| Không kết nối Ganache | Kiểm tra workspace đang chạy và RPC đúng cổng. Dữ liệu cũ vẫn hiện nhưng thao tác ghi bị khóa. |
| Chain ID không khớp | Kiểm tra `eth_chainId`, không dùng nhầm Network ID. Deploy lại với biến môi trường đúng. |
| Ví sai mạng | Chuyển MetaMask sang Ganache đang dùng. Cùng Chain ID chưa đảm bảo cùng workspace; kiểm tra cả URL RPC. |
| Không tìm thấy hợp đồng | Ganache có thể đã reset; deploy lại, khởi động lại Flask và tải lại trang. |
| Ví chưa đăng ký | Dùng địa chỉ đã được admin thêm trước khi mở bầu cử. |
| Đã bỏ phiếu | Mỗi địa chỉ chỉ được gửi một phiếu. Đổi sang cử tri khác để tiếp tục demo. |
| Hủy ký | Chưa ghi nhận giao dịch; có thể thử lại. |
| Chưa build giao diện | Chạy `npm.cmd run build:web` rồi tải lại trang Flask. |
| Cổng đang được dùng | Dừng tiến trình cũ bằng Ctrl+C. Nếu đổi port Flask, cập nhật proxy Vite tương ứng. |

Flask mặc định chỉ đọc `deployments/local.json`. Biến `ELECTION_DEPLOYMENT` chỉ dành cho chỉ định cấu hình riêng; nếu từng dùng để test, xóa khỏi terminal trước khi chạy bản demo thật:

```powershell
Remove-Item Env:ELECTION_DEPLOYMENT -ErrorAction SilentlyContinue
```

## 7. Kiểm tra lại mã nguồn

```powershell
npm.cmd test
npm.cmd run test:web
python -m unittest discover -s backend/tests -v
npm.cmd run build:web
```

Bài tích hợp tự động dùng blockchain Hardhat riêng, không dùng workspace Ganache đang demo. Xem cách chạy và giới hạn xác minh trong `docs/ket-qua-kiem-thu-web.md`.
