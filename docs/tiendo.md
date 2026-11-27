# Tiến độ đồ án bầu cử trên blockchain

**Cập nhật phần web: 27/11/2026**. Đối chiếu [phân công](phan-cong-cong-viec.md).

## Tuyên — trạng thái phần hợp đồng

| Mã | Trạng thái và ghi chú |
| --- | --- |
| SC-01 | Đã có đặc tả và frontend/backend đã gọi theo giao diện đó. Hai thành viên còn duyệt bàn giao chung. |
| SC-02 | Có Solidity và đã chạy lại test Hardhat thành công. Bước mở/biên dịch/tương tác Remix còn cần xác minh như tiến độ gốc. |
| SC-03 | Chạy lại 12 test, 12 đạt, 0 lỗi trong đợt tích hợp web. |
| SC-04 | Có script deploy và tài liệu Ganache từ lần bàn giao trước. Đợt web đã kiểm tra qua Hardhat RPC riêng; chưa xác minh lại workspace Ganache Desktop. |
| SC-05 | Giữ số liệu gas Ganache đã bàn giao trong tài liệu gốc; không đo lại Desktop trong đợt web. |
| SC-06 | Có tài liệu kỹ thuật và kịch bản; còn tập demo chung và rà soát bản nộp. |

## Hải — kết quả triển khai

| Mã | Trạng thái | Đầu ra / việc còn lại |
| --- | --- | --- |
| WEB-01 | Đã viết và kiểm thử | `backend/app.py`, `backend/election_client.py`, requirements; 3 API theo đặc tả; 13 test backend đạt; kiểm tra qua RPC thực. |
| WEB-02 | Đã viết và build | HTML/CSS/JavaScript thuần; trang công khai, admin, cử tri; cập nhật định kỳ, cảnh báo dữ liệu cũ; đã xem trên trình duyệt. |
| WEB-03 | Đã viết bộ kết nối ví | ethers.js/MetaMask, giao dịch admin và vote, đổi tài khoản/mạng, theo dõi hash và biên nhận. 11 test logic frontend và 9 bước adapter qua EIP-1193 đạt; còn nghiệm thu tiện ích MetaMask thật. |
| WEB-04 | Đạt phần tự động; chờ nghiệm thu Desktop | 16 kiểm tra Flask + hợp đồng thật trên Hardhat RPC đạt. Vite proxy và Flask phục vụ trang trả 200. Chưa ghi nhận test đủ chuỗi MetaMask thật + Ganache Desktop. |
| WEB-05 | Đã có tài liệu và bản thảo | README, hướng dẫn chạy, `CHAY_WEB.bat`, báo cáo tổng hợp, kịch bản demo. Nhóm còn dàn trang 4–6 trang, thêm bằng chứng Desktop và tập demo 10 phút. |

Xem [kết quả kiểm thử web](ket-qua-kiem-thu-web.md) để phân biệt kết quả thực tế và checklist còn chờ. Bản build `dist/` và cấu hình triển khai là tệp sinh tự động, không đưa vào Git.

## Mốc tiếp theo của nhóm

1. Mở Ganache Desktop, deploy mới, chạy Flask và web; dùng Chrome/Edge có MetaMask thử theo [demo web](demo-web.md).
2. Tuyên xác minh Remix, cả nhóm ghi kết quả thủ công và ảnh/hash thực tế.
3. Rà soát [báo cáo tổng hợp](bao-cao-tong-hop.md), dàn trang bản nộp, tập demo chung; kiểm tra README từ môi trường mới.
4. Commit–reveal là mở rộng sau nghiệm thu bản công khai, chưa triển khai trong đợt này.

