# タイトルバー検索の Ctrl+F・2 段表示・ハイライト Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** デスクトップ版のタイトルバー検索を、Ctrl+F で開け、「現在の会話」と「他の会話」の 2 段で結果を出し、一致文字を強調するものにする。

**Architecture:** 段ごとの検索状態(結果・cursor・読み込み中・エラー)を composable `useSearchSection` にまとめ、GlobalSearch.vue はそれを 2 つ持つ。検索 API の呼び出しは provider と from を受ける汎用関数に変える。純関数(ハイライト分割、Ctrl+F 判定)は utils に足して node:test で検査する。

**Tech Stack:** Vue 3 (`<script setup lang="ts">`)、@nextcloud/axios、@nextcloud/l10n、node:test(Node 24 の型除去で .ts を直接実行)

**Spec:** `docs/superpowers/specs/2026-12-05-search-two-sections-design.md`

## Global Constraints

- 変えてよいのは talk-desktop の `src/talk/renderer/TitleBar/globalSearch/` と `src/talk/renderer/TalkWrapper/talk.service.ts` だけ。spreed(`TALK_PATH` の先)は読むだけで変えない。
- 新しい訳の文字列を作らない。見出しは `t('spreed', 'Messages in current conversation')` / `t('spreed', 'Messages in other conversations')` / `t('spreed', 'Messages')`。0 件・エラー・続きは今の `t('spreed', 'No results found')` / `t('spreed', 'An error occurred while performing the search')` / `t('spreed', 'Load more results')`。
- 1 回に取る件数は段ごとに 10(`SEARCH_LIMIT = 10`)。
- `v-html` を使わない。
- 新しいファイルの先頭は既存と同じ `SPDX-FileCopyrightText: 2026 Acorns Soft` / `SPDX-License-Identifier: AGPL-3.0-or-later`。既存ファイルの改変箇所には `acorns:` で始まる短いコメントを付ける(既存の流儀)。
- コメントは日本語、コミットメッセージは `feat(search): …` の日本語(既存の流儀)。
- 各タスクの終わりに `npm run ts:check` と `npx eslint src/talk/renderer/TitleBar src/talk/renderer/TalkWrapper` がエラー 0。

## Review Focus

1. 検索語に正規表現の特殊文字(`.` `(` `*` `\` など)が入る → 例外にならず、文字そのものとして強調される(Task 1 のテストで固定)。
2. 速く打ち替えたとき、古い検索語の応答があとから届く → 古い結果で上書きしない(Task 2 のテストで固定)。
3. 片方の段だけ失敗する → その段だけエラー表示になり、もう片方の結果は残る(Task 2 のテストで固定)。
4. 会話を開いていない状態(token なし)で検索 → 1 段だけになり、`talk-message-current` を呼ばない(Task 3 の手動確認)。
5. IME 変換中に Ctrl+F や Esc → 何もしない(Task 1 のテストで固定)。

---

### Task 1: 純関数(ハイライトの分割・Ctrl+F の判定)

**Files:**
- Modify: `src/talk/renderer/TitleBar/globalSearch/globalSearch.utils.ts`(末尾に追加)
- Test: `src/talk/renderer/TitleBar/globalSearch/globalSearch.utils.test.ts`(末尾に追加)

**Interfaces:**
- Produces:
  - `export type HighlightPart = { text: string, match: boolean }`
  - `export function splitHighlight(text: string, term: string): HighlightPart[]`
  - `export function isFindShortcut(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'isComposing'>, isMac: boolean): boolean`

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('splitHighlight: 一致箇所を大文字小文字を区別せずにすべて分ける', () => {
	assert.deepEqual(splitHighlight('Foo bar foo', 'foo'), [
		{ text: 'Foo', match: true }, { text: ' bar ', match: false }, { text: 'foo', match: true },
	])
})
test('splitHighlight: スペース区切りの語ごとに強調する', () => {
	assert.deepEqual(splitHighlight('見積を送った件の見積書', '見積 送'), [
		{ text: '見積', match: true }, { text: 'を', match: false }, { text: '送', match: true },
		{ text: 'った件の', match: false }, { text: '見積', match: true }, { text: '書', match: false },
	])
})
test('splitHighlight: 正規表現の特殊文字はそのまま探す', () => {
	assert.deepEqual(splitHighlight('a.b(c)*', '(c)*'), [
		{ text: 'a.b', match: false }, { text: '(c)*', match: true },
	])
})
test('splitHighlight: 一致が無い・語が空なら全体を 1 つで返す', () => {
	assert.deepEqual(splitHighlight('abc', 'xyz'), [{ text: 'abc', match: false }])
	assert.deepEqual(splitHighlight('abc', '   '), [{ text: 'abc', match: false }])
	assert.deepEqual(splitHighlight('', 'a'), [])
})
test('splitHighlight: 重なる語は長い方を優先してまとめる', () => {
	assert.deepEqual(splitHighlight('見積書', '見積 見積書'), [{ text: '見積書', match: true }])
})
test('isFindShortcut: Windows は Ctrl+F、mac は Cmd+F だけ', () => {
	const base = { key: 'f', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, isComposing: false }
	assert.equal(isFindShortcut({ ...base, ctrlKey: true }, false), true)
	assert.equal(isFindShortcut({ ...base, key: 'F', ctrlKey: true }, false), true)
	assert.equal(isFindShortcut({ ...base, metaKey: true }, false), false)
	assert.equal(isFindShortcut({ ...base, metaKey: true }, true), true)
	assert.equal(isFindShortcut({ ...base, ctrlKey: true, shiftKey: true }, false), false)
	assert.equal(isFindShortcut({ ...base, ctrlKey: true, altKey: true }, false), false)
	assert.equal(isFindShortcut({ ...base, ctrlKey: true, isComposing: true }, false), false)
	assert.equal(isFindShortcut({ ...base, key: 'g', ctrlKey: true }, false), false)
})
```

- [ ] **Step 2: 失敗を確かめる**

Run: `node --test src/talk/renderer/TitleBar/globalSearch/globalSearch.utils.test.ts`
Expected: FAIL(`splitHighlight` / `isFindShortcut` が export されていない)

- [ ] **Step 3: 実装する**

`splitHighlight`: 語を空白で区切って空を除き、長い順に並べて正規表現エスケープし、`new RegExp(alternation, 'giu')` で走査する。一致の無い部分と一致部分を順に積み、空文字の部分は積まない。`isFindShortcut`: `key.toLowerCase() === 'f'`、mac なら `metaKey && !ctrlKey`、それ以外は `ctrlKey && !metaKey`、かつ shift・alt・isComposing が偽。

- [ ] **Step 4: 通ることを確かめる**

Run: `node --test src/talk/renderer/TitleBar/globalSearch/globalSearch.utils.test.ts`
Expected: PASS(既存 9 件 + 新規すべて)

- [ ] **Step 5: Commit**

```bash
git add src/talk/renderer/TitleBar/globalSearch/globalSearch.utils.ts src/talk/renderer/TitleBar/globalSearch/globalSearch.utils.test.ts
git commit -m "feat(search): 一致文字の分割と Ctrl+F の判定を足す"
```

### Task 2: 検索 API の汎用化と段ごとの状態

**Files:**
- Modify: `src/talk/renderer/TitleBar/globalSearch/globalSearch.service.ts`
- Create: `src/talk/renderer/TitleBar/globalSearch/useSearchSection.ts`
- Test: `src/talk/renderer/TitleBar/globalSearch/useSearchSection.test.ts`

**Interfaces:**
- Consumes: `toMessageSearchResult`, `MessageSearchResult`, `UnifiedSearchEntry`(既存の utils)
- Produces:
  - service: `export type SearchProvider = 'talk-message' | 'talk-message-current'`、`export type SearchPage = { entries: UnifiedSearchEntry[], cursor: number | string | null }`、`export async function searchMessagesIn(provider: SearchProvider, params: { term: string, limit: number, cursor?: number | string | null, from?: string }, signal?: AbortSignal): Promise<SearchPage>`(既存の `searchAllMessages` は消して置き換える。`from` は `undefined` なら送らない)
  - composable: `export type FetchPage = (term: string, cursor: number | string | null, signal: AbortSignal) => Promise<SearchPage>`、`export function useSearchSection(fetchPage: FetchPage, limit: number)` が返すのは `{ results: Ref<MessageSearchResult[]>, isLoading: Ref<boolean>, hasError: Ref<boolean>, searchedTerm: Ref<string>, canLoadMore: ComputedRef<boolean>, search(term: string): Promise<void>, loadMore(): Promise<void>, reset(): void }`

- [ ] **Step 1: 失敗するテストを書く**

`fetchPage` を偽物(Promise を外から解決できるもの)にして、`vue` の ref をそのまま使う。

```ts
test('search: 結果を変換して入れ、件数が limit 未満なら続きを出さない', async () => {
	// entries 2 件(attributes に conversation/messageId あり)を返す fake、limit 10
	// → results.length === 2, canLoadMore === false, searchedTerm === 'abc', isLoading === false
})
test('loadMore: 前回の cursor を渡し、重複を除いて後ろに足す', async () => {
	// 1 回目 limit 件・cursor 10 → loadMore で fake が cursor 10 を受け取る
	// 2 回目の entries に 1 回目と同じ key が 1 件混ざっても results に二重に入らない
})
test('search: 新しい検索を始めたら古い応答は捨てる', async () => {
	// search('a') の応答を保留 → search('ab') を解決 → そのあと 'a' を解決
	// results は 'ab' のもの、searchedTerm === 'ab'、1 回目の signal.aborted === true
})
test('search: 失敗したら hasError、結果は空', async () => {
	// fake が reject → hasError === true, results.length === 0, isLoading === false
})
test('search: 中断された失敗はエラーにしない', async () => {
	// signal.aborted の状態で reject → hasError === false
})
test('reset: 進行中を止めて空に戻す', async () => {
	// search 中に reset → signal.aborted === true, results === [], searchedTerm === '', isLoading === false
})
```

- [ ] **Step 2: 失敗を確かめる**

Run: `node --test src/talk/renderer/TitleBar/globalSearch/useSearchSection.test.ts`
Expected: FAIL(モジュールが無い)

- [ ] **Step 3: 実装する**

`useSearchSection`: 今の GlobalSearch.vue の `fetchResults` / `cancelSearch` の中身を移す。キャンセル判定は `isCancel` ではなく `signal.aborted` で行う(テストで axios を要らなくするため)。`search(term)` は新規(cursor を null に、結果を空に)、`loadMore()` は `searchedTerm` で続きを取る。`canLoadMore` は「使い切っていない・読み込み中でない・結果が 1 件以上」。service は `generateOcsUrl('search/providers/{provider}/search', { provider })`。

- [ ] **Step 4: 通ることを確かめる**

Run: `node --test src/talk/renderer/TitleBar/globalSearch/`
Expected: PASS(utils と useSearchSection の両方)

- [ ] **Step 5: Commit**

```bash
git add src/talk/renderer/TitleBar/globalSearch/
git commit -m "feat(search): 検索の状態を段ごとに持てるようにする"
```

### Task 3: GlobalSearch.vue を 2 段・ハイライト・Ctrl+F にする

**Files:**
- Modify: `src/talk/renderer/TalkWrapper/talk.service.ts`(`openMessage` の下に追加)
- Modify: `src/talk/renderer/TitleBar/globalSearch/GlobalSearch.vue`

**Interfaces:**
- Consumes: Task 1 の `splitHighlight` / `isFindShortcut`、Task 2 の `searchMessagesIn` / `useSearchSection`
- Produces(talk.service):
  - `export function getCurrentConversationToken(): string | null`(現在のルートの名前が `'conversation'` なら `params.token`、それ以外は null。Talk が未初期化なら null)
  - `export function onTalkRouteChange(callback: () => void): () => void`(`getTalkRouter().afterEach` で登録し、外す関数を返す)

- [ ] **Step 1: talk.service に 2 関数を足す**

- [ ] **Step 2: GlobalSearch.vue を組み替える**

- `currentToken = ref(getCurrentConversationToken())`。`onMounted` で `onTalkRouteChange` を登録し、token が変わったら更新する。外す関数は `onBeforeUnmount` で呼ぶ。
- 段は 2 つ: `current = useSearchSection((term, cursor, signal) => searchMessagesIn('talk-message-current', { term, limit: SEARCH_LIMIT, cursor, from: \`/call/${currentToken.value}\` }, signal), SEARCH_LIMIT)`、`others = useSearchSection(...'talk-message', { ..., from: currentToken.value ? \`/call/${currentToken.value}\` : undefined })`。
- 入力が 300ms 止まったら(今と同じ debounce)、token があれば両段の `search`、無ければ `current.reset()` して `others.search` だけ。token が変わったときも、検索語が空でなければ同じ処理を走らせる。
- 表示する段の並び `sections` は computed: token あり → `[{ id: 'current', title: t('spreed', 'Messages in current conversation'), state: current }, { id: 'others', title: t('spreed', 'Messages in other conversations'), state: others }]`、token なし → `[{ id: 'others', title: t('spreed', 'Messages'), state: others }]`。
- 各段: 見出し、結果の `<ul>`、その段の `hasError` ならエラーの 1 行、検索済みで 0 件なら「No results found」の 1 行、`isLoading` ならローディング、`canLoadMore` なら「Load more results」(その段の `loadMore`)。
- ↑↓ 用に、表示順に並べた全結果 `flatResults` を computed で作り、`activeIndex` はその通し番号にする。`data-index` / `id="global-search-result-N"` も通し番号。Enter は `flatResults[activeIndex] ?? flatResults[0]`。
- title と subline は `splitHighlight(text, searchedTerm)` の部品を `<template v-for>` で並べ、`match` の部品だけ `<mark class="global-search__mark">` で包む。
- `.global-search__mark` は `background-color: var(--color-primary-element-light); color: var(--color-primary-element-light-text); border-radius: 2px;`。段の見出し `.global-search__section-title` は小さめ・`color: var(--color-text-maxcontrast)`。
- Ctrl+F: `onMounted` で `window.addEventListener('keydown', onWindowKeydown, true)`、`onBeforeUnmount` で外す。`isFindShortcut(event, window.systemInfo.isMac)` が真なら `preventDefault()` と `stopImmediatePropagation()`、入力欄にフォーカスがまだ無ければ `document.activeElement` を `returnFocusTo` に覚え、`input.focus()` と `input.select()`、`isOpen = true`。
- Esc: パネルが開いていて検索語があれば閉じる(今と同じ)。それ以外は検索語を消し、`returnFocusTo` が `document.contains` なら `focus()`、無ければ `blur()`。どちらでも `returnFocusTo = null`。IME 変換中は今と同じく何もしない。

- [ ] **Step 3: 検査**

Run: `node --test src/talk/renderer/TitleBar/globalSearch/` → PASS
Run: `npm run ts:check` → エラー 0
Run: `npx eslint src/talk/renderer/TitleBar src/talk/renderer/TalkWrapper` → エラー 0

- [ ] **Step 4: 手動確認(実装者はやらない。コントローラが `npm run dev` で行う)**

1. 会話を開いた状態でメッセージ入力欄にフォーカス → Ctrl+F → タイトルバーの検索欄にフォーカスが移る(左サイドバーの検索は開かない)
2. 語を入れる → 「現在の会話のメッセージ」「他の会話のメッセージ」の 2 段。上段の発言が下段に出ない。一致部分が強調される
3. 上段だけ「もっと読み込む」→ 上段だけ増える
4. ↑↓ で上段の末尾から下段の先頭へ移れる。Enter で開く
5. Esc 2 回 → 入力欄にフォーカスが戻る
6. トップ画面(会話なし)で検索 → 「メッセージ」1 段だけ
7. パネルを開いたまま別の会話へ → 上段が検索し直される

- [ ] **Step 5: Commit**

```bash
git add src/talk/renderer/TalkWrapper/talk.service.ts src/talk/renderer/TitleBar/globalSearch/GlobalSearch.vue
git commit -m "feat(search): Ctrl+F で開き、現在の会話と他の会話の 2 段で一致文字を強調して出す"
```
