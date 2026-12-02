# Brief template

The shape a brief takes. Sections that have nothing in them are dropped, not left empty —
a brief with six empty headings reads as thorough and is worthless.

## Template

````markdown
/brainstorm <path to this file>

## Bối cảnh
<Hiện trạng: cái gì đang chạy, cái gì rời rạc, vì sao động vào lúc này. 3-6 câu.>

## Mục tiêu cuối
<Một câu. Trạng thái muốn đạt, không phải cách làm.>

## Thực thể / nguồn dữ liệu
<Các danh từ nghiệp vụ và biến thể. Nhóm chúng theo hành vi, vì hành vi khác nhau là
nguồn gốc của mọi nhánh code sau này.>

### Nhóm <tên nhóm>
- `<tên>`: <hành vi, ràng buộc riêng, state lưu ở đâu>

## Hệ quả kiến trúc (tôi đã tự chốt — xác nhận giúp tôi đúng/sai)
<Những giả định user đã tự quyết. Đây là phần giá trị nhất của brief: nó nói cho scout
biết cần KIỂM CHỨNG cái gì, thay vì phải tự khám phá từ đầu.>
- <giả định> → <vì sao user tin thế>

## Trọng tâm cần chuẩn hóa
<Cái ruột của task. Nếu brief chỉ được giữ lại một section thì là section này.>

### <đối tượng 1>
<Nó là gì, hiện đang lệch chỗ nào, cần về đâu.>

## Repos
- Đọc kỹ (trace luồng): `<path>`
- Chỉ xem qua (chỉ cần biết output shape): `<path>`

## Vùng cần điều tra
| Vùng | Cần trả lời gì | Độ khó | Read-only |
|---|---|---|---|
| <tên vùng> | <câu hỏi cụ thể, kiểm chứng được> | thấp/vừa/cao | có/không |

## Ràng buộc
- <backward compat / deadline / cái đã build không được đụng>
- Mọi kết luận phải kèm `file:line`, không suy đoán
- Không tìm thấy code thì nói "không tìm thấy", đừng đoán bừa
````

## Worked example (rút gọn)

````markdown
/brainstorm plans/reports/brief-260727-1430-multisource-contract.md

## Bối cảnh
Mỗi source trả API một format khác nhau, nghiệp vụ đá lẫn nhau. Tool bên ngoài phải
viết riêng cho từng loại.

## Mục tiêu cuối
Một lớp contract chuẩn để mọi tool khác kết nối mà không cần biết source type.

## Thực thể / nguồn dữ liệu

### Nhóm RANDOM (không có kho để cạn)
- `nekocosplay`: random 1 cosplayer → gắn vào profile. Get content: random 1 post → random 1 ảnh.
- `nekodrama`: random 1 film → tuần tự tập 1→6. Ngôn ngữ lưu ở GROUP, tiến trình lưu theo PROFILE.

### Nhóm SEQUENTIAL (có kho, cần alert khi cạn)
- `tiktok_authors`: mỗi profile 1 source, lấy tuần tự từ index 0. Alert cạn kho đã làm sẵn.

## Hệ quả kiến trúc (tôi đã tự chốt — xác nhận giúp tôi đúng/sai)
- Gắn theo PROFILE: tiktok_authors, drive_folders(per_profile), nekocosplay
- Gắn theo GROUP: nekohentai, nekodrama, drive_folders(share_pool)
- nekodrama là ca lai duy nhất: chạy theo group nhưng state per-profile. Nếu code đang
  lưu state ở group thì đó là BUG — mọi profile trong group sẽ upload trùng nhau.

## Trọng tâm cần chuẩn hóa
3 API phải về cùng một family format: `/automation/upload/{platform}/next`,
`/post/farm/content`, `/post/upload/content`. Khác nhau chỉ ở payload đặc thù.
Response bắt buộc nói rõ nội dung đến từ source type nào.

## Repos
- Đọc kỹ: `D:\code\tu\multisource\multisource-api`, `D:\code\tu\multiprofile-v2\multiprofile-v2-api`
- Chỉ xem qua (endpoint random trả format gì): `cosplaytele-api`, `hentai-api`, `dramabox-api`

## Vùng cần điều tra
| Vùng | Cần trả lời gì | Độ khó | Read-only |
|---|---|---|---|
| Inventory endpoint | 3 API hiện trả shape gì, kèm file:line | thấp | có |
| Trace theo source type | Mỗi luồng phân nhánh theo source ở file:line nào | vừa | có |
| Quan hệ /next ↔ /upload/content | Độc lập hay ràng buộc? Gọi 2 lần có lệch không? | cao | có |
| State nekodrama | Tiến trình film/tập đang lưu ở bảng/cột nào | cao | có |
| Thứ tự upload/xóa drive_folders | Xóa trước hay sau khi platform xác nhận | cao | có |

## Ràng buộc
- Tool đang chạy production, contract mới phải có đường backward compat
- Mọi kết luận kèm `file:line`
````

## Vì sao không có cột model

Model cho từng phase được chọn ở ballot của `/plan` (step 7b), từ grade tính trên file thật
mà phase sẽ động vào. Một gợi ý model viết ở brief sẽ không có cơ chế nào đọc, và sẽ lệch
ngay khi scope đổi. Một nguồn sự thật duy nhất.

Cột "Độ khó" thì giữ — nó nói cho người đọc biết vùng nào cần soi kỹ, chứ không phải một
chỉ thị cho máy.
