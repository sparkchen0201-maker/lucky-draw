# 尾牙春酒抽獎（公開手機版）

單頁網站，資料存在 Supabase（專案 lucky-draw）。

- `#admin` 後台、`#stage` 大螢幕：需要管理密碼（第一次開啟時設定）。
- 不帶 `#` 或 `#m`：同事手機報到、看自己中獎、送歡呼。手機只能呼叫報到與查自己的資料，讀不到整份名單。
- 部署：Render 靜態網站，Build Command `sh build.sh`，Publish Directory `public`，環境變數 `SUPABASE_URL`、`SUPABASE_KEY`（Supabase 的 publishable key）。
- `public/vendor/` 是 supabase-js 2.120.0 與 qrcodejs 1.0.0（MIT）。
