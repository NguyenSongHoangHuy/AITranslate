# AITranslate

Dùng Node.js 22.20 trở lên. Cài bằng `npm ci`. Chạy `npm run dev` và mở http://127.0.0.1:5173.

## Cấu hình Gemini

Nếu chưa có .env, sao chép .env.example thành .env trong thư mục dự án, điền GEMINI_API_KEY từ Google AI Studio và đặt GEMINI_MODELS theo thứ tự ưu tiên, phân cách bằng dấu phẩy. Chỉ chọn các mô hình mà dự án Google của bạn có quyền dùng. Kiểm tra gói và hạn mức trước khi dùng. Ứng dụng không tự kiểm tra giá. Khởi động lại máy chủ sau khi đổi cấu hình. Không đưa .env lên Git.

Nếu thiếu cấu hình Gemini, có thể thử dán Hello, Thank you hoặc Have a nice day! trong tab văn bản để dịch mẫu cục bộ.

## Cách dùng

- **Dán URL** nhận tối đa ba link chương công khai, mỗi ô một link. Có thể dán danh sách nhiều dòng vào ô đầu tiên.
- **Dịch bằng file** nhận TXT hoặc HTML UTF-8 tối đa 3 MB.
- **Dán văn bản trực tiếp** nhận nội dung từ bàn phím hoặc bộ nhớ tạm.

Nhập nguồn, chọn số chương nếu cần và nhấn **Dịch**. Chỉ khi nhấn Dịch, ứng dụng mới đọc URL và bắt đầu lọc, dịch. Khi đã cấu hình Gemini, ứng dụng gửi từng phần đến Google để dịch, chấm điểm, biên tập và chấm lại. Mỗi phần được biên tập ít nhất một lượt, kể cả khi đạt 100 điểm. Nếu bản tốt nhất vẫn dưới 90 điểm hoặc còn lỗi nghiêm trọng, ứng dụng biên tập thêm một lượt. Chỉ kết quả đã đánh giá mới được hiển thị và xuất tệp. Nếu hiệu đính bị gián đoạn, bấm **Tiếp tục** để dùng lại bản nháp trong phiên hiện tại. Mỗi đoạn dịch tối đa 5.000 đơn vị UTF-16. Các yêu cầu đã gửi có thể tiêu tốn hạn mức dù bạn tạm dừng sau đó.

Mỗi tab giữ kết quả riêng trong trang và có thể tiếp tục chạy khi chuyển tab. Thanh công cụ trên vùng đọc cho phép tạm dừng, tiếp tục, sao chép hoặc tải phần đã dịch. Tên chương được in đậm trên trang. Bản dịch dùng Be Vietnam Pro từ máy chủ cục bộ và chuẩn hóa Unicode NFC. Bản sao giữ văn bản thuần. Hai nút Tải Word và Tải PDF tạo tệp .docx và .pdf ngay trong trình duyệt.

Máy chủ dùng mô hình đầu tiên đến khi nhận HTTP 429, kể cả giới hạn ngắn hạn. Khi đó máy chủ thử lại cùng phần bằng mô hình kế tiếp, giữ mô hình thành công cho các yêu cầu sau. Khi đến cuối danh sách, máy chủ quay vòng, bỏ qua mô hình đang chờ theo Retry-After hoặc retryDelay (mặc định 60 giây). Thời gian này không đảm bảo hạn mức đã được cấp lại. Lỗi khác sẽ dừng dịch. Trạng thái mô hình dùng chung cho các tab và đặt lại khi khởi động lại máy chủ.

Nếu bị dừng, giữ nguyên bản gốc và bấm Tiếp tục sau khi xử lý lỗi hoặc chờ hạn mức. Có thể tải phần đã xong dưới dạng Word (.docx) hoặc PDF. Sau khi sửa nguồn, nhấn Dịch để xử lý nội dung mới. Tải lại trang sẽ xóa tiến độ. Không lưu lịch sử.

## Kiểm tra

Chạy `npm run check` và `npm test`. Kiểm thử chuyển mô hình dùng phản hồi giả lập, không tiêu tốn hạn mức.

### Thử prompt trích xuất

`npm test` mặc định bỏ qua sáu ca gọi Gemini. Các ca giả lập chỉ kiểm tra cách gửi prompt và khôi phục văn bản từ JSON. Để chạy cả sáu ca thật với dữ liệu tự tạo, cấu hình .env rồi chạy trong PowerShell:

```powershell
$env:TEST_GEMINI = '1'
try { node --env-file=.env --test extraction.test.js } finally { Remove-Item Env:TEST_GEMINI }
```

Các lần gọi thật sử dụng hạn mức Gemini. Bộ thử nhận các khối văn bản chuẩn bị sẵn.

## Đọc từ 1 đến 3 URL

Điền FIRECRAWL_API_KEY trong .env và khởi động lại máy chủ. Nhập từng URL vào 3 ô theo thứ tự cần dịch, có thể bỏ trống ô bất kỳ. Bạn cũng có thể dán danh sách mỗi dòng một link vào ô đầu tiên. Số URL quyết định số chương, không cần chỉnh bộ chọn. Ứng dụng bỏ qua dòng trống, từ chối link trùng hoặc danh sách trên 3 URL.

Mỗi lần gọi POST /api/story đọc một URL qua Firecrawl, không cuộn. Chỉ nhập URL công khai vì Firecrawl nhận cả tham số truy vấn. Mỗi yêu cầu có thể tốn credit. Nếu có lỗi, giữ nguyên nguồn và nhấn Tiếp tục để giữ các phần đã xong. Tải một tệp Word hoặc PDF chung theo thứ tự đã nhập.

## Dịch nhiều chương từ tệp hoặc văn bản

Chọn **Số chương dịch tối đa** từ 1 (mặc định) đến 5 cho file hoặc văn bản. Trang tự nhận diện tiêu đề đánh số trên dòng riêng như Chương 3, Chapter 3 hoặc 第3章. Hệ thống lấy từ chương đang mở, bỏ chương trùng và dừng khi thiếu số tiếp theo. Nếu không thấy tiêu đề đánh số, ứng dụng coi nguồn là một văn bản. Kiểm tra phạm vi hiện bên cạnh lựa chọn trước khi dịch.

Mỗi chương từ web được lọc riêng (60.000 ký tự, 1.800 dòng mỗi chương), rồi dịch từng phần tối đa 5.000 đơn vị UTF-16. TXT và văn bản dán vượt giới hạn lọc sẽ được dịch trực tiếp theo từng phần. Tải một tệp Word hoặc PDF cho các chương đã dịch. Đổi giới hạn hoặc sửa nguồn sẽ đặt lại tiến độ.

### Khi trang chỉ tải thêm nếu cuộn

Tiện ích Chrome/Edge tùy chọn chỉ chạy trên tab bạn chọn và lưu văn bản tại máy.

1. Mở chrome://extensions hoặc edge://extensions, bật chế độ nhà phát triển, chọn Load unpacked và trỏ tới thư mục reader-extension của dự án.
2. Mở chương truyện mà bạn có quyền đọc. Bấm biểu tượng tiện ích, chọn từ 1 đến 5 chương, bấm Bắt đầu cuộn và giữ cửa sổ tiện ích mở.
3. Bấm Lưu TXT, mở tệp trong AITranslate, đặt giới hạn chương và kiểm tra trước khi dịch.

Tiện ích cuộn cửa sổ chính, dừng nếu không có thêm nội dung sau ba lần kiểm tra hoặc đạt giới hạn. Không tự mở khóa chương. Trang dùng vùng cuộn riêng, thay hẳn nội dung khi chuyển chương hoặc tải chậm có thể thiếu chương. Kiểm tra đoạn cuối trước khi dịch.









