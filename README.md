# LLM Diff

把 LLM 給的版本跟自己改過的版本做比對，只輸出改動的部分，貼回聊天時不用整份重貼，省 context。

每處改動會自動挑最省的寫法：

```
<<<<<<< INSERT AFTER
老師您好，
=======
我是小明
>>>>>>> END

<<<<<<< DELETE
，步驟很簡單
>>>>>>> END

<<<<<<< SEARCH
學生 ○○○ 敬上
=======
Best regards, 小明
>>>>>>> REPLACE
```

- 三種寫法：SEARCH/REPLACE（取代）、DELETE（刪除）、INSERT AFTER/BEFORE（插入）。程式碼模式以整行為單位，會標成 `DELETE LINES`、`INSERT LINES AFTER` 等。
- 每段用來定位的文字（SEARCH、DELETE 的內容、INSERT 的錨點）在原文中都只出現一次，並保留一點上下文方便 LLM 閱讀。
- 每處改動都會先實際套用一次，確認能一字不差還原，才從可行的寫法中挑 token 最少的。
- 文章以字句比對，程式碼以整行比對，預設自動判斷。
- 純前端，沒有任何依賴，資料不會離開瀏覽器。

## 部署到 GitHub Pages

把這個資料夾 push 到 repo，然後到 Settings → Pages，Source 選 `Deploy from a branch`，branch 選 `main`、資料夾選 `/ (root)`。

## 測試

需要 Node.js 18 以上，不需要安裝任何套件：

```bash
node --test
```

測試會把產生的修改清單轉成文字、再解析回來實際套回原版，確認結果等於修改版，並檢查每段 SEARCH 在原文中唯一（忽略空白差異）。涵蓋兩個範例、常見邊界情況、隨機產生的文章與程式碼，以及大檔的速度。

## 檔案

- `index.html`：介面
- `diff.js`：比對邏輯（Myers diff + 唯一錨點擴展）
- `tests/`：單元測試與範例檔
