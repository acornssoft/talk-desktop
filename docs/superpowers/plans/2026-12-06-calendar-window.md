# カレンダーを別ウィンドウで開く Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** デスクトップ版のタイトルバーのボタンから、Nextcloud のカレンダーアプリを、ログインしたまま 1 つだけの別ウィンドウで開く。

**Architecture:** main プロセスに、カレンダー専用の BrowserWindow を 1 つだけ持つモジュールを足す。既定のセッションを使うので、既存の `webRequestInterceptor.js` の Basic 認証がそのまま効く。ウィンドウ内のページ移動は、純粋関数 `classifyCalendarNavigation` で 3 つに仕分ける。カレンダーの中ならそのまま通す。Talk ならメインウィンドウへ回す。それ以外はふつうのブラウザで開く。Talk の会話を開くときは、main から Talk ウィンドウへ IPC で経路を送り、renderer が Talk のルーターで開く。

**Tech Stack:** Electron 44、Vue 3(タイトルバー)、TypeScript(Node 24 の型除去で `node --test` が直接走る)

**Spec:** `docs/superpowers/specs/2026-12-06-calendar-window-design.md`

## Global Constraints

- 変えるのは talk-desktop だけ。spreed・カレンダーアプリ・サーバーは変えない
- 開く URL は `<serverUrl>/index.php/apps/calendar`
- カレンダーのウィンドウは常に 0 か 1 個。親ウィンドウは持たない
- ウィンドウは開くたびに、表示中のディスプレイの作業領域の 80% の大きさで中央に出す。位置と大きさは覚えない
- 閉じたら破棄する(隠さない)
- ログアウト・`app:relaunchWindow`・`upgrade:show` のときは、カレンダーのウィンドウも破棄する
- ボタンの文言は `t('spreed', 'Calendar')`(spreed の既存訳「カレンダー」)。新しい訳は足さない
- 新しいファイルの先頭には `SPDX-FileCopyrightText: 2026 Acorns Soft` / `SPDX-License-Identifier: AGPL-3.0-or-later` を付ける(既存の acorns 追加ファイルと同じ)。既存ファイルへの acorns の変更箇所には `// acorns:` のコメントを付ける
- テスト: `node --test "<glob>"`(ディレクトリ指定は Windows で失敗するので glob で渡す)

## Review Focus

1. 予定の説明欄や場所欄にある会話リンク(`https://<server>/call/<token>`、`/index.php/call/<token>#message_12` のような形も)を押すと、カレンダーのウィンドウはカレンダーのまま残る。メインウィンドウがその会話を開いて前に出る。メインウィンドウがトレイに隠れていても前に出る → Task 1 のテストで仕分けを、Task 3 の手動確認で実際の動きを確かめる
2. 上の帯の Talk アイコン(`/apps/spreed/`)を押すと、メインウィンドウが前に出るだけで、開いていた会話は切り替わらない → Task 1(`talk` に仕分ける)と Task 3
3. ボタンを何度押してもウィンドウは 1 つ。最小化中なら元に戻って前に出る → Task 2 の手動確認
4. カレンダーを開いたままログアウトすると、カレンダーのウィンドウは閉じる。別の利用者でログインし直してボタンを押すと、その利用者のカレンダーが出る → Task 2 の手動確認
5. `/apps/calendarx` のような、`/apps/calendar` で始まるだけの別アプリや、別ホストの `/apps/calendar` はカレンダー扱いにしない(ブラウザで開く)→ Task 1 のテスト

---

### Task 1: ページ移動の仕分け(純粋関数)

**Files:**
- Create: `src/app/talkRoute.ts`
- Create: `src/calendar/calendarNavigation.ts`
- Test: `src/calendar/calendarNavigation.test.ts`
- Modify: `src/app/externalLinkHandlers.ts:19-44`(`tryExtractTalkRoute` を `extractTalkRoute` の呼び出しに置き換える)

**Interfaces:**
- Produces:
  - `extractTalkRoute(link: string, serverUrl: string | null): string | null`(`src/app/talkRoute.ts`)
    今の `tryExtractTalkRoute` の中身をそのまま移す。`appData.serverUrl` は引数で受け取る。正規表現 `talkPathRe` も一緒に移す。electron と appData は import しないこと(`node --test` で読めなくなるため)
  - `type CalendarNavigation = { kind: 'calendar' } | { kind: 'conversation', route: string } | { kind: 'talk' } | { kind: 'external' }`
  - `classifyCalendarNavigation(url: string, serverUrl: string | null): CalendarNavigation`(`src/calendar/calendarNavigation.ts`)
  - `calendarUrl(serverUrl: string): string` → `${serverUrl}/index.php/apps/calendar`(末尾の `/` が付いた serverUrl でも `//` にしない)

- [ ] **Step 1: 失敗するテストを書く**(`src/calendar/calendarNavigation.test.ts`)

```ts
const server = 'https://cloud.example.com'
// calendar
assert.deepEqual(classifyCalendarNavigation(`${server}/index.php/apps/calendar/timeGridWeek/now`, server), { kind: 'calendar' })
assert.deepEqual(classifyCalendarNavigation(`${server}/apps/calendar`, server), { kind: 'calendar' })
assert.deepEqual(classifyCalendarNavigation(`${server}/apps/calendar/`, server), { kind: 'calendar' })
// conversation(経路は extractTalkRoute と同じ形: /index.php を除いた pathname + search + hash)
assert.deepEqual(classifyCalendarNavigation(`${server}/index.php/call/abc123`, server), { kind: 'conversation', route: '/call/abc123' })
assert.deepEqual(classifyCalendarNavigation(`${server}/call/abc123#message_12`, server), { kind: 'conversation', route: '/call/abc123#message_12' })
// talk(会話以外の Talk のページ → メインを前に出すだけ)
assert.deepEqual(classifyCalendarNavigation(`${server}/index.php/apps/spreed/`, server), { kind: 'talk' })
assert.deepEqual(classifyCalendarNavigation(`${server}/apps/spreed`, server), { kind: 'talk' })
// external
assert.deepEqual(classifyCalendarNavigation(`${server}/index.php/apps/files/`, server), { kind: 'external' })
assert.deepEqual(classifyCalendarNavigation(`${server}/apps/calendarx`, server), { kind: 'external' })
assert.deepEqual(classifyCalendarNavigation('https://other.example.com/apps/calendar', server), { kind: 'external' })
assert.deepEqual(classifyCalendarNavigation('mailto:someone@example.com', server), { kind: 'external' })
assert.deepEqual(classifyCalendarNavigation(`${server}/apps/calendar`, null), { kind: 'external' })
// calendarUrl
assert.equal(calendarUrl(server), `${server}/index.php/apps/calendar`)
assert.equal(calendarUrl(`${server}/`), `${server}/index.php/apps/calendar`)
```

あわせて `extractTalkRoute` のテストを 2 本足す。移す前と同じ結果になることを固定するため。
`extractTalkRoute('${server}/index.php/call/x?a=1', server) === '/call/x?a=1'`、`extractTalkRoute('${server}/apps/files', server) === null`

- [ ] **Step 2: 失敗を確かめる**

Run: `node --test "src/calendar/*.test.ts"`
Expected: FAIL(モジュールが無い)

- [ ] **Step 3: `src/app/talkRoute.ts` と `src/calendar/calendarNavigation.ts` を実装する**

仕分けの順番: 
1. `extractTalkRoute` が経路を返したら、pathname が `/call/` で始まれば `conversation`、そうでなければ `talk`
2. 同じ origin で、`/index.php` を除いた pathname が `/apps/calendar` と一致するか `/apps/calendar/` で始まれば `calendar`
3. それ以外はすべて `external`

`new URL()` が投げる文字列は `external` にする。

- [ ] **Step 4: `externalLinkHandlers.ts` を `extractTalkRoute(link, appData.serverUrl)` に置き換える**(動きは変えない)

- [ ] **Step 5: テストと lint が通るのを確かめる**

Run: `node --test "src/calendar/*.test.ts" "src/talk/renderer/TitleBar/globalSearch/*.test.ts"`
Expected: PASS(既存の 21 件も落ちない)
Run: `npx eslint src/app/talkRoute.ts src/calendar/ src/app/externalLinkHandlers.ts`
Expected: エラー 0

- [ ] **Step 6: コミット**

```bash
git add src/app/talkRoute.ts src/calendar/ src/app/externalLinkHandlers.ts
git commit -m "feat(calendar): カレンダーのウィンドウ内のページ移動を仕分ける関数を足す"
```

### Task 2: カレンダーのウィンドウ(main プロセス)

**Files:**
- Create: `src/calendar/calendar.window.ts`
- Modify: `src/main.js`(IPC の登録と、ログアウト・`app:relaunchWindow`・`upgrade:show` の中で破棄を呼ぶ)
- Modify: `src/preload.js`(`showCalendar` を足す)

**Interfaces:**
- Consumes: `classifyCalendarNavigation`、`calendarUrl`(Task 1)
- Produces:
  - `showCalendarWindow(options: { serverUrl: string, onConversation: (route: string) => void, onTalk: () => void }): BrowserWindow`
    ウィンドウが無ければ作る。あれば `restore()`(最小化中なら)→ `show()` → `focus()` して同じものを返す
  - `closeCalendarWindow(): void`(無ければ何もしない。あれば `destroy()`)
  - IPC: `ipcMain.handle('calendar:show')`
  - preload: `TALK_DESKTOP.showCalendar(): Promise<void>`(`ipcRenderer.invoke('calendar:show')`)
  - main → Talk ウィンドウ: `mainWindow.webContents.send('talk:openRoute', route: string)`(受け手は Task 3)

- [ ] **Step 1: `src/calendar/calendar.window.ts` を実装する**

- `help.window.js` の作り方に倣う。`show: false` で作って `onReadyToShow` で見せる、`autoHideMenuBar: true` と `removeMenu()`、`icon: getBrowserWindowIcon()`、`applyContextMenu`、`applyZoom`
- `webPreferences` に preload は付けない(サーバーのページを読むため)
- 大きさ: `screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea` の幅・高さの 80%(整数に丸める)。その作業領域の中央に `x` / `y` を置く
- `applyExternalLinkHandler` は使わない。代わりに次の 2 つを付ける:
  - `webContents.on('will-navigate')`: `calendar` なら何もしない。それ以外は `preventDefault()` してから、`conversation` → `onConversation(route)`、`talk` → `onTalk()`、`external` → `shell.openExternal(url)`
  - `webContents.setWindowOpenHandler`: 常に `{ action: 'deny' }`。`calendar` なら同じウィンドウで `loadURL(url)`、ほかは will-navigate と同じ扱い
- `closed` でモジュール内の参照を `null` に戻す

- [ ] **Step 2: `src/main.js` に配線する**

- `ipcMain.handle('calendar:show', () => { showCalendarWindow({ serverUrl: appData.serverUrl, onConversation, onTalk: focusMainWindow }) })`
  - `onConversation(route)`: `mainWindow.webContents.send('talk:openRoute', route)` のあと `focusMainWindow()`
  - `appData.serverUrl` が無いとき(未ログイン)は何もしない
- `authentication:logout`、`app:relaunchWindow`、`upgrade:show` のハンドラの先頭で `closeCalendarWindow()` を呼ぶ

- [ ] **Step 3: `src/preload.js` に `showCalendar` を足す**(`showHelp` の隣。JSDoc は既存に揃える)

- [ ] **Step 4: 開発版で確かめる**

Run: `CHANNEL=stable npx electron-forge start -- --remote-debugging-port=9333`(E: の作業フォルダで。`TALK_PATH` は `.env` か環境変数で spreed に向ける)
Talk ウィンドウで CDP の `Runtime.evaluate` を使い、`window.TALK_DESKTOP.showCalendar()` を呼んで次を確かめる:
- カレンダーのウィンドウが開き、`OC.getCurrentUser()` がある(ログインしたまま)
- もう一度呼んでも、`/json/list` のカレンダーのページは 1 つのまま
- 最小化してから(main で `minimize()`)呼ぶと、元に戻る
- 閉じてから呼ぶと、また開く
- 開いたまま `window.TALK_DESKTOP.logout()` を呼ぶと、カレンダーのウィンドウが消える(**本番の開発版プロファイルでは、ログインし直しが必要になる。利用者に断ってから行う**)

- [ ] **Step 5: lint を通してコミットする**

Run: `npx eslint src/calendar/ src/main.js src/preload.js`
Expected: エラー 0

```bash
git add src/calendar/calendar.window.ts src/main.js src/preload.js
git commit -m "feat(calendar): カレンダーを 1 つだけの別ウィンドウで開く"
```

### Task 3: タイトルバーのボタンと、会話リンクの受け取り

**Files:**
- Create: `src/talk/renderer/TitleBar/components/CalendarButton.vue`
- Modify: `src/talk/renderer/TitleBar/TitleBar.vue`(`MainMenu` の項目の直前にボタンの項目を置く)
- Modify: `src/preload.js`(`onOpenTalkRoute` を足す)
- Modify: `src/talk/renderer/TalkWrapper/talk.service.ts`(`openTalkRoute` を足す)
- Modify: `src/talk/renderer/TalkWrapper/TalkWrapper.vue`(購読を足す)

**Interfaces:**
- Consumes: `TALK_DESKTOP.showCalendar()`、IPC `talk:openRoute`(Task 2)
- Produces:
  - preload: `TALK_DESKTOP.onOpenTalkRoute(callback: (route: string) => void): () => void`(`onUpdateAvailable` と同じ形で、解除関数を返す)
  - `openTalkRoute(route: string): Promise<void>`(`talk.service.ts`): `getTalkRouter().push(route).catch(passDuplicatedNavigationError)`

- [ ] **Step 1: `CalendarButton.vue` を作る**

- `NcButton`(`variant="tertiary-no-background"`、ほかのタイトルバーのボタンに揃える)に、アイコン `vue-material-design-icons/CalendarMonthOutline.vue` を `:size="20"` で入れる
- `aria-label` と `title` は `t('spreed', 'Calendar')`
- クリックで `window.TALK_DESKTOP.showCalendar()`
- `TitleBar.vue` では `<div class="title-bar__item" data-theme-dark><CalendarButton /></div>` を `MainMenu` の項目の直前に置く。Talk の初期化は待たない

- [ ] **Step 2: 会話リンクを受け取る**

- `preload.js` に `onOpenTalkRoute` を足す
- `talk.service.ts` に `openTalkRoute` を足す
- `TalkWrapper.vue` で、Talk の初期化が済んだあとに `onOpenTalkRoute(openTalkRoute)` を購読し、`onBeforeUnmount` で解除する(既存の `subscribeBroadcast('talk:conversation:open', …)` の隣)

- [ ] **Step 3: 開発版で通しで確かめる**(Task 2 Step 4 と同じ起動方法)

- タイトルバーにカレンダーのアイコンがあり、ツールチップが「カレンダー」。押すとカレンダーのウィンドウが開く
- カレンダーのウィンドウで CDP を使い、本番の予定は作らずに、ページ内に一時的なリンクを挿して押す。`<a href="<server>/index.php/call/<実在する会話の token>">` → メインウィンドウでその会話が開き、前に出る。カレンダーのウィンドウの URL は `/apps/calendar` のまま
- 同じ方法で `<server>/index.php/apps/spreed/` → メインウィンドウは前に出るが、会話は切り替わらない
- メインウィンドウを閉じて(トレイに隠れる)から上の会話リンクを押す → メインウィンドウが現れる
- 上の帯のファイルのアイコンを押す → ふつうのブラウザで開き、カレンダーのウィンドウはそのまま
- ics の書き出し(カレンダー名の「…」→ ダウンロード)を試し、何が起きるかを報告に書く。壊れていなければ手当ては要らない

- [ ] **Step 4: lint と型を通してコミットする**

Run: `npx eslint src/talk/renderer/TitleBar/ src/talk/renderer/TalkWrapper/ src/preload.js`
Expected: エラー 0
Run: `npx vue-tsc --noEmit -p tsconfig.json`(使えなければ `npx tsc --noEmit -p tsconfig.json`)
Expected: 今回触ったファイルに新しいエラーが無い(既存のエラーは数を記録して比べる)

```bash
git add src/talk/renderer/TitleBar/ src/talk/renderer/TalkWrapper/ src/preload.js
git commit -m "feat(calendar): タイトルバーにカレンダーのボタンを置き、会話リンクをメインで開く"
```

---

## 計画の外(終わったあと、コントローラが行う)

- 利用者に、仕上がり版のカレンダーで予定を 1 件保存してもらう(本番のため、こちらでは保存しない)
- PR を作る。MSI は `acorns/l10n-ja` とマージした一時ブランチでビルドする(HANDOVER §31.1・§31.3 の手順)
- acorns-office の HANDOVER に追記する
