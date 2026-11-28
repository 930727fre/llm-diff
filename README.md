# LLM Diff

把 LLM 給的版本跟自己改過的版本做比對，只輸出改動的部分（SEARCH/REPLACE 區塊），貼回聊天時不用整份重貼，省 context。

```
<<<<<<< SEARCH
學生 ○○○ 敬上
=======
Best regards, 小明
>>>>>>> REPLACE
```

- 每段 SEARCH 會自動帶上足夠的上下文，確保它在原文中只出現一次，LLM 不會改錯位置。
- 文章以字句比對，改一個字不會整段重貼；程式碼以整行比對。預設自動判斷。
- 純前端，沒有任何依賴，資料不會離開瀏覽器。

## 部署到 GitHub Pages

把這個資料夾 push 到 repo，然後到 Settings → Pages，Source 選 `Deploy from a branch`，branch 選 `main`、資料夾選 `/ (root)`。

## 測試

需要 Node.js 18 以上，不需要安裝任何套件：

```bash
node --test
```

測試會把產生的 SEARCH/REPLACE 實際套回原版，確認結果等於修改版，並檢查每段 SEARCH 在原文中唯一（忽略空白差異）。涵蓋兩個範例、常見邊界情況、隨機產生的文章與程式碼，以及大檔的速度。

## 檔案

- `index.html`：介面
- `diff.js`：比對邏輯（Myers diff + 唯一錨點擴展）
- `tests/`：單元測試與範例檔
