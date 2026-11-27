# Báo cáo tổng hợp — Bầu cử lớp hoặc câu lạc bộ trên Ethereum

**Bản thảo bàn giao để nhóm rà soát và dàn trang bản nộp.**  
Thành viên: Tuyên (hợp đồng, kiểm thử, gas), Hải (backend, frontend, ví và tích hợp).  
Cập nhật phần web: 27/11/2026.

## 1. Bài toán và phạm vi

Hệ thống tổ chức một cuộc bầu cử công khai cho lớp hoặc câu lạc bộ trên mạng Ethereum cục bộ. Ban tổ chức đăng ký địa chỉ ví của người được quyền bỏ phiếu, thêm ứng viên, mở và đóng cuộc bầu cử. Cử tri dùng MetaMask ký giao dịch chọn một ứng viên. Kết quả được lưu và tính trong hợp đồng, đồng thời được trang web hiển thị cho người xem không cần ví.

Mỗi địa chỉ đủ điều kiện chỉ được ghi nhận một phiếu hợp lệ. Ban tổ chức chịu trách nhiệm đối chiếu một người thật với địa chỉ được đăng ký; hợp đồng không tự xác minh danh tính hay ngăn một người sở hữu nhiều ví. Mỗi lần triển khai Election tạo một cuộc bầu cử riêng.

Bản bắt buộc sử dụng bỏ phiếu công khai. Địa chỉ gửi và mã ứng viên được thể hiện qua giao dịch và sự kiện, nên không có tính bí mật lá phiếu. Commit–reveal được xác định là phần mở rộng sau nghiệm thu bản công khai.

## 2. Kiến trúc hệ thống

Luồng đọc: **Trình duyệt → API Flask → Web3.py → Ganache / Election**. Luồng ghi: **Trình duyệt → ethers.js → MetaMask ký → Ganache / Election**.

| Thành phần | Công nghệ và vai trò |
| --- | --- |
| Smart contract | Solidity 0.8.24: kiểm tra quyền, giai đoạn, tư cách cử tri và ghi nhận phiếu |
| Triển khai | Hardhat: biên dịch và deploy, xuất ABI cùng địa chỉ hợp đồng |
| Backend | Python, Flask, Web3.py: đọc dữ liệu và cung cấp API công khai |
| Frontend | HTML, CSS, JavaScript thuần; Vite đóng gói; ethers.js kết nối ví |
| Ví | MetaMask: quản lý tài khoản và ký giao dịch từ trình duyệt |
| Blockchain demo | Ethereum workspace trong Ganache Desktop |

Script triển khai sinh `deployments/local.json` chứa RPC, Chain ID, địa chỉ hợp đồng và ABI. Flask đọc tệp bằng đường dẫn tính từ repository. Trang web nhận địa chỉ, Chain ID và ABI qua API. Backend không quản lý private key, không ký giao dịch và không cần cơ sở dữ liệu riêng.

Khi dùng chế độ phát triển, Vite phục vụ giao diện ở cổng 5173 và proxy `/api` sang Flask cổng 5000. Khi trình diễn bản build, Flask phục vụ trực tiếp `dist/index.html`, các tài nguyên trong `dist/assets` và API trên cùng cổng 5000. Cách này giảm số terminal cần mở trong demo.

## 3. Thiết kế hợp đồng và quy tắc nghiệp vụ

Vòng đời chỉ đi theo chiều **Setup → Open → Closed**. Trong Setup, chỉ owner được thêm cử tri và ứng viên. Mở bầu cử yêu cầu có ít nhất một cử tri và một ứng viên; danh sách được khóa sau khi mở. Trong Open, cử tri đủ điều kiện được bỏ phiếu cho mã ứng viên tồn tại. Sau Closed, không nhận phiếu và không mở lại.

Hợp đồng lưu owner bất biến, phase, số cử tri đã đăng ký, mảng ứng viên gồm tên/số phiếu và mapping `voterStatus`. Trạng thái cử tri có ba giá trị Unregistered, Eligible, Voted. Hàm `vote` kiểm tra giai đoạn, trạng thái và mã ứng viên trước khi đánh dấu đã bỏ phiếu và tăng bộ đếm. Các trường hợp không hợp lệ bị revert, không tiêu thụ tư cách bỏ phiếu.

Các thao tác thành công phát sự kiện VoterRegistered, CandidateAdded, VotingOpened, VoteCast, VotingClosed để đối chiếu qua biên nhận giao dịch. Mã ứng viên bắt đầu từ 0; tên trùng vẫn được phân biệt bằng mã. Kết quả đọc được ở cả ba giai đoạn. Hợp đồng không có hàm để admin tự sửa số phiếu.

## 4. Backend và giao ước API — phần Hải

`backend/election_client.py` kiểm tra cấu hình deployment, định dạng địa chỉ, ABI, RPC, Chain ID và bytecode hợp đồng. Trong mỗi lần đọc kết quả, backend lấy một số block rồi dùng cùng `block_identifier` cho owner, phase, candidateCount, từng ứng viên và voterStatus. Điều này tránh trả dữ liệu của nhiều thời điểm trong cùng một phản hồi.

| API | Chức năng |
| --- | --- |
| `GET /api/health` | Xác minh RPC và đọc được hợp đồng, trả trạng thái/Chain ID/địa chỉ |
| `GET /api/deployment` | Cung cấp ABI, địa chỉ và Chain ID cho frontend |
| `GET /api/results` | Trả giai đoạn, ứng viên, số phiếu, owner và block cập nhật |
| `GET /api/results?voter=0x...` | Bổ sung trạng thái của một địa chỉ cử tri |

Số phiếu uint256 được chuyển thành chuỗi thập phân để tránh mất chính xác khi JSON được JavaScript xử lý. Phase và voterStatus được trả dưới dạng tên có ý nghĩa. Khi không có địa chỉ ví, voterStatus là null.

API trả 400 cho địa chỉ sai, 503 cho RPC không kết nối/sai Chain ID/không có deployment và 502 cho lỗi đọc/giải mã hợp đồng. Các phản hồi API có Cache-Control no-store. Mã lỗi kỹ thuật được ghi log, còn giao diện nhận thông báo tiếng Việt để hướng dẫn khắc phục. API chỉ cung cấp thao tác đọc.

## 5. Frontend và tích hợp MetaMask — phần Hải

Trang công khai hiển thị giai đoạn, số ứng viên, tổng phiếu, block cập nhật và số phiếu từng ứng viên. Người xem không cần kết nối ví. Frontend làm mới khoảng ba giây sau khi lần đọc trước hoàn tất; các yêu cầu không chồng lên nhau khi RPC chậm. Dữ liệu đã tải vẫn được giữ khi mất kết nối, có nhãn cảnh báo dữ liệu cũ và các nút ghi bị khóa.

Sau khi người dùng bấm kết nối, frontend yêu cầu truy cập tài khoản qua MetaMask, đọc Chain ID và kiểm tra vai trò. Ví owner nhìn thấy khu vực quản trị theo giai đoạn; ví đủ điều kiện nhìn thấy thao tác chọn ứng viên và bỏ phiếu khi đang Open. Ví chưa đăng ký hoặc đã bỏ phiếu có thông báo tương ứng.

Trước giao dịch, bộ kết nối ví kiểm tra lại mạng, tài khoản, phiên thao tác và bytecode ở địa chỉ hợp đồng. Giao dịch được gửi bằng ethers.js với signer từ ví; giao diện hiện chờ ký, chờ xác nhận, hash và kết quả cuối. Sau biên nhận, trang đọc lại API. Nút gửi bị khóa trong lúc xử lý để tránh gửi trùng do bấm nhiều lần.

Sự kiện đổi tài khoản hoặc đổi mạng làm mất hiệu lực phiên cũ, bỏ lựa chọn và cập nhật quyền. Dữ liệu trả về cho phiên cũ không được áp vào phiên mới. Khi ví ngắt kết nối, trang trở về xem công khai. Tên ứng viên được đưa vào DOM qua textContent; số phiếu và tổng dùng BigInt.

## 6. Phân quyền và giới hạn bảo mật

Hợp đồng là nơi thực thi quyền cuối cùng, kể cả khi có người gọi trực tiếp mà không qua giao diện. Các nút ẩn/khóa trên web phục vụ thao tác đúng; không thay thế kiểm tra Solidity. Admin cần quản lý tài khoản triển khai và công bố quy trình mở/đóng, vì admin có thể đóng khi cuộc bầu cử đang Open.

Private key và mnemonic không đi qua Flask, API hay repository. Các bài kiểm thử chỉ dùng tài khoản thử nghiệm của node cục bộ. Cấu hình deployment sinh tự động và dữ liệu test được gitignore. Khi reset Ganache hoặc triển khai lại, phải khởi động lại Flask và tải lại trang để tránh trỏ nhầm địa chỉ. Hai workspace có thể trùng Chain ID nên người chạy còn phải đối chiếu RPC và địa chỉ hợp đồng.

Bản này dành cho đồ án mạng cục bộ; chưa có quy trình xác minh danh tính thực, bỏ phiếu kín, quản trị nhiều cuộc bầu cử trong một hợp đồng hoặc vận hành dịch vụ công khai.

## 7. Kiểm thử và kết quả

Lần xác minh phần web dùng Windows, Node 22.15.0, Python 3.13.0, Flask 3.0.3, Web3.py 8.0.0, ethers.js 6.17.0 và Vite 8.4.0.

| Nhóm kiểm tra | Kết quả và phạm vi |
| --- | --- |
| Hợp đồng | 12 test đạt; luồng thành công, sự kiện, trái quyền, sai giai đoạn, bỏ phiếu trùng, mã sai |
| Backend | 13 test đạt; snapshot cùng block, số phiếu lớn, API và phân loại lỗi |
| Logic frontend | 11 test đạt; quyền, giai đoạn, ví, lỗi hủy ký, số phiếu lớn và đồng phiếu |
| Tích hợp Flask và blockchain | 16 bước đạt trên Hardhat RPC 31337 với hợp đồng mới và giao dịch thực |
| Bộ kết nối ví | 9 bước đạt qua EIP-1193 shim trên Hardhat RPC: giao dịch admin/phiếu, sai mạng, phiên cũ, hủy ký |
| Build và HTTP | Build thành công; trang Vite, API qua proxy và trang Flask trả HTTP 200 |
| Trình duyệt không ví | Hiển thị kết quả thật từ node thử nghiệm; Làm mới hoạt động; có hướng dẫn khi thiếu MetaMask |

Các test ví dùng provider giả lập giao thức, chưa phải test trên tiện ích MetaMask thật. Máy chưa chạy Ganache Desktop tại thời điểm kiểm tra. Vì vậy cần nghiệm thu riêng luồng MetaMask + Ganache Desktop theo `docs/demo-web.md`; không dùng kết quả Hardhat thay cho bằng chứng của bước đó. Các kết quả có thể tái lập theo `docs/ket-qua-kiem-thu-web.md`.

## 8. Gas và tối ưu lưu trữ — số liệu Tuyên đã bàn giao

Bảng dưới trích từ `docs/ket-qua-do-gas.md`, được tài liệu gốc ghi nhận trên Ganache Desktop với Solidity 0.8.24, EVM paris, optimizer 200 runs. Đợt làm phần web không đo lại gas trên Desktop.

| Thao tác | Election một mapping | Bản hai mapping |
| --- | ---: | ---: |
| Deploy | 703.888 | 710.363 |
| Đăng ký cử tri thứ nhất | 69.793 | 69.761 |
| Đăng ký cử tri thứ hai | 52.693 | 52.661 |
| Thêm ứng viên đầu | 73.511 | 73.511 |
| Mở bầu cử | 48.587 | 48.587 |
| Phiếu đầu cho ứng viên 0 | 54.998 | 74.194 |
| Phiếu tiếp theo cho ứng viên 0 | 37.898 | 57.094 |
| Đóng | 27.285 | 27.285 |

Lưu một mapping trạng thái cho phép cập nhật từ Eligible sang Voted thay vì ghi thêm một ô hasVoted ban đầu bằng zero. Tài liệu đo ghi nhận tiết kiệm 19.196 gas mỗi phiếu, với chi phí tăng 32 gas mỗi lượt đăng ký trong phép đo. Phiếu đầu cho ứng viên tốn hơn phiếu sau do bộ đếm chuyển từ zero sang khác zero.

## 9. Bàn giao và nghiệm thu cuối

Mã nguồn của Hải gồm backend, frontend, kiểm thử API/giao diện/tích hợp, cấu hình Vite, script kiểm tra và hướng dẫn chạy. README có lệnh tái lập và bản build được Flask phục vụ. Kịch bản demo bao gồm thao tác admin, chuyển ví, bỏ phiếu, theo dõi kết quả, từ chối thao tác sai và đóng bầu cử.

Nhóm còn cần thực hiện buổi nghiệm thu với Ganache Desktop và MetaMask thật, Tuyên xác minh Remix, chụp bằng chứng cần thiết và dàn trang báo cáo theo giới hạn 4–6 trang của lớp. Bản Markdown này là nội dung tổng hợp để ghép và rà soát; chưa tuyên bố đã đạt số trang của bản nộp hay đã hoàn thành buổi demo. Mở rộng commit–reveal không nằm trong phần bắt buộc đã triển khai.

