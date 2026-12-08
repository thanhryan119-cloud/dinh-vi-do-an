# 🍜 Định vị đồ ăn

Web app tìm quán ăn quanh một vị trí, theo **thời gian di chuyển thực tế** (đi bộ / xe máy / ô tô), rồi **gom quán theo món**: Bún riêu 4 quán, Pizza 2 quán…

## Chạy

```powershell
python -m http.server 5173
```

Mở http://localhost:5173. Cần chạy qua `http://localhost` (không mở file trực tiếp) để trình duyệt cho phép định vị.

## Tính năng

| Bước | Cách làm | Nguồn dữ liệu |
|---|---|---|
| Chốt vị trí | Tự định vị khi mở app · nút “Vị trí của tôi” · gõ địa chỉ · bấm hoặc kéo ghim trên bản đồ | Trình duyệt (GPS), Nominatim (OSM) |
| Bán kính theo thời gian | Chọn 🚶 / 🛵 / 🚗 và 5–60 phút → vẽ vùng đi được theo đường thực tế (isochrone) | Valhalla (FOSSGIS, mã nguồn mở) — nếu lỗi thì dùng vòng tròn ước tính |
| Tìm quán | Mọi nhà hàng, quán ăn, đồ ăn nhanh, cà phê, trà sữa, tiệm bánh, quán nhậu… trong vùng | OpenStreetMap (Overpass), có thể thêm Google Places |
| Gom theo món | ~55 nhóm món (bún riêu, bún chả, phở, cơm tấm, lẩu, ốc, pizza, sushi…), một quán có thể thuộc nhiều món | Tên quán + tag `cuisine` của OSM + loại quán của Google |
| Lọc / sắp xếp | Gần nhất · đánh giá tốt nhất (sao × số review) · điểm sao · nhiều review · rẻ nhất · đắt nhất; lọc sao tối thiểu, mức giá, đang mở cửa, tên quán | |
| Xem thêm | Google Maps, chỉ đường, **review TikTok** cho từng quán và từng món | |

## Google Maps (tuỳ chọn, để có sao / review / giá)

OpenStreetMap miễn phí nhưng không có điểm review hay giá (giá chỉ là **ước tính** theo loại quán). Để có số liệu thật:

1. Vào Google Cloud Console, bật **Places API (New)** và tạo API key (nên giới hạn key theo HTTP referrer `http://localhost:5173/*`).
2. Mở mục “⚙️ Nguồn dữ liệu Google Maps” trong app và dán key vào. Key chỉ lưu trong `localStorage` của trình duyệt.

App chia vùng thành lưới (mặc định tối đa 16 ô, mỗi ô tối đa 20 quán) và gọi Nearby Search cho từng ô. Có thể bật thêm “quét theo tên món” (~15 lượt Text Search). Quán trùng giữa Google và OSM được gộp lại theo tên và khoảng cách. Các trường rating, giá, giờ mở cửa thuộc gói tính phí Enterprise của Places API, nên hãy theo dõi hạn mức.

## TikTok

Dữ liệu TikTok lấy qua **API oEmbed chính thức** của TikTok, không cào dữ liệu:

- Mỗi quán có nút **“＋ Gắn video TikTok”**: dán link video review, app gọi `tiktok.com/oembed` để lấy tiêu đề, tác giả, ảnh bìa và lưu vào trình duyệt.
- Thẻ quán hiện “🎵 N video review TikTok”. Có kiểu sắp xếp **“Nhiều video TikTok nhất”** và bộ lọc **“Có video TikTok”**.
- Nút **“Tìm trên TikTok”** (theo tên quán + khu vực) và link “TikTok: <món> ngon quanh đây” giúp tìm video để gắn.

TikTok không có API công khai để tự tìm video theo địa điểm (Research API chỉ cấp cho nghiên cứu học thuật), nên bước chọn video phải do người dùng làm.

## Cấu trúc

```
index.html      giao diện
styles.css
js/app.js       bản đồ, luồng tìm kiếm, lọc/sắp xếp, hiển thị
js/sources.js   Valhalla, Nominatim, Overpass, Google Places, gộp quán trùng
js/dishes.js    từ điển món ăn và hàm phân loại quán theo món
js/geo.js       hình học: điểm trong đa giác, lưới ô, khoảng cách
js/hours.js     đọc giờ mở cửa định dạng OSM
js/cache.js     bộ nhớ đệm IndexedDB (3 ngày) cho dữ liệu OSM
js/tiktok.js    gắn video TikTok cho quán qua oEmbed
```

Thêm món mới: thêm một dòng vào `DISHES` trong `js/dishes.js` (regex cho tên có dấu, regex cho tên không dấu, tag cuisine, loại của Google).

## Giới hạn

- Máy chủ Overpass công cộng đôi khi quá tải. App tự thử lại và đổi máy chủ, kết quả được lưu đệm theo khu vực.
- Độ phủ của OSM tốt ở trung tâm thành phố lớn nhưng thiếu nhiều quán vỉa hè nhỏ. Bật Google để đầy đủ hơn.
- Khoảng cách trên thẻ quán là đường chim bay; “~phút” ước tính theo tốc độ trung bình. Vùng tìm kiếm thì tính theo đường thực tế.
