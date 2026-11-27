# Kết quả kiểm thử phần web của Hải

Ngày ghi nhận: **27/11/2026** (Asia/Bangkok).

## Môi trường đã chạy

- Windows; Node.js 22.15.0; Python 3.13.0.
- Hardhat 3.22.0, Solidity 0.8.24, EVM paris, optimizer 200 runs.
- Flask 3.0.3; Web3.py 8.0.0; ethers.js 6.17.0; Vite 8.4.0.
- Không có Ganache Desktop đang nghe ở cổng 7545/8545 tại lúc kiểm tra. Bài tích hợp dùng Hardhat RPC riêng tại 127.0.0.1:18545, Chain ID 31337.

## Kết quả thực tế

| Kiểm tra | Lệnh | Kết quả |
| --- | --- | --- |
| Hợp đồng hiện có | `npm.cmd test` | 12 đạt, 0 lỗi |
| Backend | `python -m unittest discover -s backend/tests -v` | 13 đạt, 0 lỗi |
| Logic frontend và xử lý ví | `npm.cmd run test:web` | 11 đạt, 0 lỗi |
| Bộ kết nối ví với RPC thật | `node scripts/check-wallet-integration.mjs http://127.0.0.1:18545` | 9 kiểm tra đạt qua EIP-1193 shim, không phải tiện ích MetaMask |
| Build giao diện | `npm.cmd run build:web` | Thành công; xuất `dist/` |
| Giao dịch thực và API | `python -m scripts.check_web_integration --rpc http://127.0.0.1:18545` | 16 kiểm tra đạt |
| HTTP trang Vite | GET `http://127.0.0.1:5173/` | 200 |
| Proxy Vite sang Flask | GET `http://127.0.0.1:5173/api/results` | Đọc đúng Closed, 2 ứng viên, mỗi người 1 phiếu |
| Flask phục vụ bản build | GET `http://127.0.0.1:5000/` | 200 |
| Trình duyệt thực, không có ví | Mở trang, xem kết quả, bấm Làm mới | Hiện đúng hai ứng viên, tổng 2 phiếu; nút bỏ phiếu bị khóa; không có lỗi console ở bước kiểm tra |
| Chưa có MetaMask | Bấm Kết nối MetaMask trong trình duyệt nhúng | Hiện hướng dẫn cài ví; kết quả công khai vẫn xem được |

## Phạm vi bộ kiểm thử

Backend kiểm tra quyền chỉ đọc của API; dữ liệu công khai không cần ví; giữ chính xác số phiếu vượt giới hạn số nguyên JavaScript; dùng một block cho một ảnh chụp kết quả; tư cách cử tri; cấu hình sai; địa chỉ sai; RPC ngừng; sai Chain ID; thiếu bytecode và ABI/lời gọi đọc bị lỗi. API trả mã lỗi và `Cache-Control: no-store` theo đặc tả.

Frontend kiểm tra quyền admin và cử tri theo giai đoạn, mạng, dữ liệu cũ và trạng thái đang gửi; trạng thái đã bỏ phiếu; số phiếu lớn và đồng phiếu; giải thích lỗi hủy ký/revert; yêu cầu truy cập ví chỉ khi bấm kết nối; sai mạng và ví ngắt tài khoản. Đây là test logic với provider giả cho các tình huống ví, không phải bằng chứng thao tác trên tiện ích MetaMask thật.

Bài tích hợp triển khai một Election mới trên Hardhat RPC; đăng ký hai ví; thêm hai ứng viên; mở; gửi hai phiếu; đối chiếu kết quả và tư cách cử tri qua Flask; xác nhận gọi bỏ phiếu trùng/chưa đăng ký/sau khi đóng bị revert; kiểm tra kết quả hòa sau đóng. Giao dịch thử nghiệm được gửi từ tài khoản test đã mở khóa trên node riêng, không thông qua MetaMask.

## Tái lập bài tích hợp

Sau `npm.cmd ci`, cài thư viện Python và `npm.cmd run build` / `npm.cmd run build:web`, mở terminal A:

```powershell
npx.cmd hardhat node --hostname 127.0.0.1 --port 18545
```

Terminal B:

```powershell
python -m scripts.check_web_integration --rpc http://127.0.0.1:18545
node scripts/check-wallet-integration.mjs http://127.0.0.1:18545
```

Bài kiểm tra chỉ cho phép RPC loopback có Chain ID 31337. Mỗi lần chạy tạo hợp đồng mới. Không sửa `deployments/local.json`. Dừng node sau khi kiểm tra bằng Ctrl+C. Không dùng khóa test của node cho ví có tài sản thật.

## Còn cần nghiệm thu thủ công

1. Chạy cùng Ganache Desktop của nhóm; deploy lại để sinh cấu hình cho workspace đó.
2. Dùng Chrome/Edge có MetaMask thực: admin đăng ký, thêm ứng viên, mở; hai cử tri ký phiếu; admin đóng.
3. Trong ví thật của bản demo: đổi tài khoản, đổi mạng, từ chối ký, kiểm tra ETH thử nghiệm không đủ và khôi phục mạng.
4. Đối chiếu hash giao dịch trên Ganache Desktop; mở trang xem công khai ở cửa sổ khác.
5. Tập demo 10 phút, ghép ảnh/chứng cứ vào bản báo cáo cuối và duyệt nội dung chung với Tuyên.

Không coi test provider giả hoặc Hardhat RPC là bằng chứng đã nghiệm thu MetaMask/Ganache Desktop. Phần Remix của Tuyên được giữ nguyên trạng thái chờ xác minh.



## Kiểm tra môi trường cài mới

Đã tạo .venv từ đầu, cài backend/requirements.txt, chạy lại 13 test backend và 16 kiểm tra tích hợp: đều đạt. pip check trả No broken requirements found. Đã build lại giao diện sau khi bổ sung thông báo Flask ngừng hoặc API quá chậm; 11 test frontend đạt.


## Kiểm tra mất kết nối bằng tiến trình thực

Đã dừng Hardhat RPC riêng trong khi Flask và Vite còn chạy. GET /api/results qua Vite trả HTTP 503, mã GANACHE_UNAVAILABLE. Trình duyệt giữ hai ứng viên và số phiếu đã tải, hiện cảnh báo dữ liệu có thể đã cũ và thông báo tạm khóa giao dịch. Sau đó đã đóng trang thử và dừng Flask/Vite/Hardhat thử nghiệm.

