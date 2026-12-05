<!--
  - SPDX-FileCopyrightText: 2026 Acorns Soft
  - SPDX-License-Identifier: AGPL-3.0-or-later
  -->

<script setup lang="ts">
/*
 * acorns: タイトルバー中央の「全会話のメッセージ検索」。
 * Web 版はヘッダーの全体検索で会話をまたいでメッセージを探せるが、デスクトップ版は
 * ヘッダーを独自のタイトルバーに置き換えているため、その入口が無かった。
 * 検索はサーバーの統合検索プロバイダ(現在の会話は talk-message-current、他は talk-message)、
 * 移動は右ペインの検索と同じ経路を使う。会話を開いているときは 2 段、開いていなければ 1 段で出す。
 */

import type { MessageSearchResult } from './globalSearch.utils.ts'

import { t } from '@nextcloud/l10n'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import NcAvatar from '@nextcloud/vue/components/NcAvatar'
import NcLoadingIcon from '@nextcloud/vue/components/NcLoadingIcon'
import IconClose from 'vue-material-design-icons/Close.vue'
import IconMagnify from 'vue-material-design-icons/Magnify.vue'
import { getCurrentConversationToken, onTalkRouteChange, openMessage } from '../../TalkWrapper/talk.service.ts'
import { searchMessagesIn } from './globalSearch.service.ts'
import { formatResultTime, isFindShortcut, splitHighlight } from './globalSearch.utils.ts'
import { useSearchSection } from './useSearchSection.ts'

const SEARCH_LIMIT = 10

// spreed の訳(右ペインの検索欄)をそのまま使うため、キーは spreed と同じ普通の空白にする
// eslint-disable-next-line @nextcloud/l10n-non-breaking-space
const searchPlaceholder = t('spreed', 'Search messages …')

const root = useTemplateRef('root')
const input = useTemplateRef('input')

const term = ref('')
const isOpen = ref(false)
const activeIndex = ref(-1)
/** 今開いている会話の token(会話を開いていなければ null) */
const currentToken = ref<string | null>(getCurrentConversationToken())

/**
 * 今の会話の中だけを探す上段。`from` は検索の都度、今の token から作る
 */
const current = useSearchSection(
	(searchTerm, cursor, signal) => searchMessagesIn('talk-message-current', {
		term: searchTerm,
		limit: SEARCH_LIMIT,
		cursor,
		from: `/call/${currentToken.value}`,
	}, signal),
	SEARCH_LIMIT,
)

/**
 * 全会話を探す下段。会話を開いていれば、その会話は上段に任せて `from` で除く
 */
const others = useSearchSection(
	(searchTerm, cursor, signal) => searchMessagesIn('talk-message', {
		term: searchTerm,
		limit: SEARCH_LIMIT,
		cursor,
		from: currentToken.value ? `/call/${currentToken.value}` : undefined,
	}, signal),
	SEARCH_LIMIT,
)

const trimmedTerm = computed(() => term.value.trim())
const showPanel = computed(() => isOpen.value && trimmedTerm.value !== '')

/**
 * 表示する段。通し番号(offset)は上から数えた先頭の位置
 */
const sections = computed(() => {
	const list = currentToken.value
		? [
				{ id: 'current', title: t('spreed', 'Messages in current conversation'), state: current },
				{ id: 'others', title: t('spreed', 'Messages in other conversations'), state: others },
			]
		: [{ id: 'others', title: t('spreed', 'Messages'), state: others }]

	let offset = 0
	return list.map(({ id, title, state }) => {
		const section = {
			id,
			title,
			offset,
			results: state.results.value,
			isLoading: state.isLoading.value,
			hasError: state.hasError.value,
			searchedTerm: state.searchedTerm.value,
			canLoadMore: state.canLoadMore.value,
			showEmpty: !state.isLoading.value
				&& !state.hasError.value
				&& state.searchedTerm.value === trimmedTerm.value
				&& state.results.value.length === 0,
			loadMore: state.loadMore,
		}
		offset += section.results.length
		return section
	})
})

/** 表示順に並べた全結果。キー操作の通し番号はこの並びに対応する */
const flatResults = computed<MessageSearchResult[]>(() => sections.value.flatMap((section) => section.results))

let debounceTimer: ReturnType<typeof setTimeout> | undefined

/**
 * 両段で新しく検索する。会話を開いていなければ上段は空にする
 */
function runSearch() {
	const searchTerm = trimmedTerm.value
	activeIndex.value = -1
	if (currentToken.value) {
		current.search(searchTerm)
	} else {
		current.reset()
	}
	others.search(searchTerm)
}

/**
 * 入力が 300ms 止まったら検索する
 */
function scheduleSearch() {
	clearTimeout(debounceTimer)
	debounceTimer = setTimeout(runSearch, 300)
}

watch(trimmedTerm, (value) => {
	if (value === '') {
		clearTimeout(debounceTimer)
		current.reset()
		others.reset()
		activeIndex.value = -1
		return
	}
	isOpen.value = true
	scheduleSearch()
})

// 会話が切り替わったら、検索語があれば両段を新しい token で検索し直す(下段も `from` が変わる)
watch(currentToken, () => {
	clearTimeout(debounceTimer)
	if (trimmedTerm.value === '') {
		return
	}
	runSearch()
})

/**
 * 今の会話の token を取り直す
 */
function syncCurrentToken() {
	currentToken.value = getCurrentConversationToken()
}

/** Ctrl+F の前にフォーカスがあった要素。Esc で戻す */
let returnFocusTo: HTMLElement | null = null
let stopRouteWatch: (() => void) | null = null

/**
 * Ctrl+F(mac は Cmd+F)で検索欄にフォーカスを移す。Talk 側の検索欄を開かせない
 *
 * @param event - キーボードイベント
 */
function onWindowKeydown(event: KeyboardEvent) {
	if (!isFindShortcut(event, window.systemInfo.isMac)) {
		return
	}
	event.preventDefault()
	event.stopImmediatePropagation()
	const active = document.activeElement
	if (active !== input.value) {
		returnFocusTo = active instanceof HTMLElement && active !== document.body ? active : null
	}
	syncCurrentToken()
	input.value?.focus()
	input.value?.select()
	isOpen.value = true
}

onMounted(() => {
	window.addEventListener('keydown', onWindowKeydown, true)
	try {
		syncCurrentToken()
		stopRouteWatch = onTalkRouteChange(syncCurrentToken)
	} catch (error) {
		// Talk が未初期化なら、検索欄にフォーカスしたときに token を取り直す
		console.error('Failed to watch Talk route', error)
	}
})

onBeforeUnmount(() => {
	window.removeEventListener('keydown', onWindowKeydown, true)
	stopRouteWatch?.()
	clearTimeout(debounceTimer)
	current.reset()
	others.reset()
})

/**
 * 結果を開く。パネルは閉じるが、検索語は残して再開できるようにする
 *
 * @param item - 開く結果
 */
async function openResult(item: MessageSearchResult) {
	isOpen.value = false
	returnFocusTo = null
	input.value?.blur()
	await openMessage(item.token, item.messageId, item.threadId)
}

/**
 * 検索語を消して入力欄に戻る
 */
function clearSearch() {
	term.value = ''
	input.value?.focus()
}

/**
 * 上下キーで選択を動かし、選んだ結果が見えるところまで送る
 *
 * @param step - 移動量(+1 / -1)
 */
function moveActive(step: number) {
	const count = flatResults.value.length
	if (!showPanel.value || count === 0) {
		return
	}
	activeIndex.value = activeIndex.value < 0
		? (step > 0 ? 0 : count - 1)
		: (activeIndex.value + step + count) % count
	nextTick(() => {
		root.value?.querySelector(`[data-index="${activeIndex.value}"]`)?.scrollIntoView({ block: 'nearest' })
	})
}

/**
 * 入力欄のキー操作
 *
 * @param event - キーボードイベント
 */
function onKeydown(event: KeyboardEvent) {
	if (event.isComposing) {
		// IME の変換確定の Enter / Esc は検索に使わない
		return
	}
	switch (event.key) {
		case 'ArrowDown':
			event.preventDefault()
			moveActive(1)
			break
		case 'ArrowUp':
			event.preventDefault()
			moveActive(-1)
			break
		case 'Enter': {
			// 何も選んでいなければ先頭(上段が空なら下段の先頭)を開く
			const item = flatResults.value[activeIndex.value] ?? flatResults.value[0]
			if (showPanel.value && item) {
				event.preventDefault()
				openResult(item)
			}
			break
		}
		case 'Escape':
			event.preventDefault()
			if (isOpen.value && term.value !== '') {
				isOpen.value = false
			} else {
				term.value = ''
				if (returnFocusTo && document.contains(returnFocusTo)) {
					returnFocusTo.focus()
				} else {
					input.value?.blur()
				}
				returnFocusTo = null
			}
			break
	}
}

/**
 * 検索欄の外にフォーカスが移ったらパネルを閉じる
 *
 * @param event - フォーカスイベント
 */
function onFocusout(event: FocusEvent) {
	if (!root.value?.contains(event.relatedTarget as Node | null)) {
		isOpen.value = false
		// 自分で外へ移ったなら、Esc で戻す先はもう要らない
		returnFocusTo = null
	}
}

/**
 * 入力欄に戻ったら、前回の結果をそのまま見せる
 */
function onFocus() {
	syncCurrentToken()
	isOpen.value = true
}
</script>

<template>
	<div
		ref="root"
		class="global-search"
		:class="{ 'global-search--open': showPanel }"
		@focusout="onFocusout">
		<div class="global-search__field">
			<IconMagnify class="global-search__icon" :size="20" />
			<input
				ref="input"
				v-model="term"
				class="global-search__input"
				type="search"
				role="combobox"
				aria-autocomplete="list"
				aria-controls="global-search-results"
				:aria-expanded="showPanel"
				:aria-activedescendant="activeIndex >= 0 ? `global-search-result-${activeIndex}` : undefined"
				:aria-label="searchPlaceholder"
				:placeholder="searchPlaceholder"
				spellcheck="false"
				autocomplete="off"
				@focus="onFocus"
				@keydown="onKeydown">
			<button
				v-if="term !== ''"
				class="global-search__clear"
				type="button"
				:aria-label="t('spreed', 'Cancel search')"
				:title="t('spreed', 'Cancel search')"
				@click="clearSearch">
				<IconClose :size="16" />
			</button>
		</div>

		<div
			v-show="showPanel"
			id="global-search-results"
			class="global-search__panel"
			role="listbox"
			:aria-label="t('spreed', 'Messages')">
			<div
				v-for="section in sections"
				:key="section.id"
				class="global-search__section"
				role="presentation">
				<div class="global-search__section-title" role="presentation">
					{{ section.title }}
				</div>

				<ul v-if="section.results.length > 0" class="global-search__list" role="presentation">
					<li
						v-for="(item, index) in section.results"
						:id="`global-search-result-${section.offset + index}`"
						:key="item.key"
						role="option"
						:aria-selected="section.offset + index === activeIndex"
						:data-index="section.offset + index">
						<button
							class="global-search__item"
							:class="{ 'global-search__item--active': section.offset + index === activeIndex }"
							type="button"
							tabindex="-1"
							@mousedown.prevent
							@mouseenter="activeIndex = section.offset + index"
							@click="openResult(item)">
							<NcAvatar
								class="global-search__avatar"
								:user="item.actorType === 'users' ? item.actorId : undefined"
								:displayName="item.title"
								:isNoUser="item.actorType !== 'users'"
								:size="32"
								hideStatus
								disableMenu
								disableTooltip />
							<span class="global-search__text">
								<span class="global-search__title-row">
									<span class="global-search__title">
										<template v-for="(part, partIndex) in splitHighlight(item.title, section.searchedTerm)" :key="partIndex">
											<mark v-if="part.match" class="global-search__mark">{{ part.text }}</mark><template v-else>{{ part.text }}</template>
										</template>
									</span>
									<span class="global-search__time">{{ formatResultTime(item.timestamp) }}</span>
								</span>
								<span class="global-search__subline">
									<template v-for="(part, partIndex) in splitHighlight(item.subline, section.searchedTerm)" :key="partIndex">
										<mark v-if="part.match" class="global-search__mark">{{ part.text }}</mark><template v-else>{{ part.text }}</template>
									</template>
								</span>
							</span>
						</button>
					</li>
				</ul>

				<div v-if="section.hasError" class="global-search__message" role="presentation">
					{{ t('spreed', 'An error occurred while performing the search') }}
				</div>
				<div v-else-if="section.showEmpty" class="global-search__message" role="presentation">
					{{ t('spreed', 'No results found') }}
				</div>

				<div v-if="section.isLoading" class="global-search__loading" role="presentation">
					<NcLoadingIcon :size="24" />
				</div>
				<button
					v-else-if="section.canLoadMore"
					class="global-search__more"
					type="button"
					@mousedown.prevent
					@click="section.loadMore()">
					{{ t('spreed', 'Load more results') }}
				</button>
			</div>
		</div>
	</div>
</template>

<style scoped>
.global-search {
	position: relative;
	flex: 0 1 560px;
	min-width: 180px;
	height: 100%;
	display: flex;
	align-items: center;
	/* タイトルバーのドラッグ領域から外して、クリックと入力を受けられるようにする */
	-webkit-app-region: no-drag;
	user-select: none;
}

.global-search__field {
	position: relative;
	display: flex;
	align-items: center;
	width: 100%;
	height: 36px;
	border-radius: var(--border-radius-element, 8px);
	/* Web 版ヘッダーの検索欄に合わせて、テーマ色の上に半透明で重ねる */
	background-color: rgba(0, 0, 0, 0.15);
	color: var(--color-background-plain-text);
	transition: background-color 0.1s ease;
}

.global-search__field:hover {
	background-color: rgba(0, 0, 0, 0.22);
}

.global-search__field:focus-within {
	background-color: var(--color-main-background);
	color: var(--color-main-text);
}

.global-search__icon {
	position: absolute;
	inset-inline-start: 10px;
	pointer-events: none;
	opacity: 0.85;
}

.global-search__input {
	flex: 1;
	min-width: 0;
	height: 100%;
	margin: 0;
	padding-block: 0;
	padding-inline: 38px 34px;
	border: none !important;
	border-radius: inherit;
	background: transparent !important;
	box-shadow: none !important;
	outline: none;
	color: inherit !important;
	font-size: var(--default-font-size);
	user-select: text;
}

.global-search__input::placeholder {
	color: inherit;
	opacity: 0.85;
}

/* type=search の既定の × は使わない(自前のボタンに揃える) */
.global-search__input::-webkit-search-cancel-button {
	display: none;
}

.global-search__field:not(:focus-within) .global-search__input {
	text-align: center;
}

.global-search__clear {
	position: absolute;
	inset-inline-end: 6px;
	display: flex;
	align-items: center;
	justify-content: center;
	width: 24px;
	height: 24px;
	min-height: 0;
	margin: 0;
	padding: 0;
	border: none;
	border-radius: 50%;
	background: transparent;
	color: inherit;
	cursor: pointer;
}

.global-search__clear:hover {
	background-color: rgba(127, 127, 127, 0.2);
}

.global-search__panel {
	position: absolute;
	top: calc(50% + 22px);
	inset-inline: 0;
	z-index: 10000;
	max-height: min(70vh, 560px);
	overflow-y: auto;
	padding: var(--default-grid-baseline, 4px);
	border-radius: var(--border-radius-large, 12px);
	background-color: var(--color-main-background);
	color: var(--color-main-text);
	box-shadow: 0 2px 12px var(--color-box-shadow, rgba(0, 0, 0, 0.3));
}

.global-search__list {
	margin: 0;
	padding: 0;
	list-style: none;
}

.global-search__item {
	display: flex;
	align-items: center;
	gap: 10px;
	width: 100%;
	min-height: 0;
	margin: 0;
	padding: 6px 8px;
	border: none;
	border-radius: var(--border-radius-element, 8px);
	background: transparent;
	color: inherit;
	font-weight: normal;
	text-align: start;
	cursor: pointer;
}

.global-search__item--active {
	background-color: var(--color-background-hover);
}

.global-search__avatar {
	flex-shrink: 0;
}

.global-search__text {
	display: flex;
	flex-direction: column;
	flex: 1;
	min-width: 0;
}

.global-search__title-row {
	display: flex;
	align-items: baseline;
	gap: 8px;
}

.global-search__title {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	color: var(--color-text-maxcontrast);
	font-size: var(--font-size-small, 13px);
	text-overflow: ellipsis;
	white-space: nowrap;
}

.global-search__time {
	flex-shrink: 0;
	color: var(--color-text-maxcontrast);
	font-size: var(--font-size-small, 13px);
}

.global-search__subline {
	display: -webkit-box;
	overflow: hidden;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 2;
	line-height: 1.4;
	overflow-wrap: anywhere;
}

.global-search__message {
	padding: 12px;
	color: var(--color-text-maxcontrast);
	text-align: center;
}

.global-search__loading {
	display: flex;
	justify-content: center;
	padding: 8px;
}

.global-search__more {
	width: 100%;
	min-height: 0;
	margin: 0;
	padding: 8px;
	border: none;
	border-radius: var(--border-radius-element, 8px);
	background: transparent;
	color: var(--color-primary-element);
	cursor: pointer;
}

.global-search__more:hover {
	background-color: var(--color-background-hover);
}

/* acorns: 段の見出しと、一致箇所の強調 */
/* 段の境目: 2 段目の上に区切り線と余白を入れる */
.global-search__section + .global-search__section {
	margin-top: calc(var(--default-grid-baseline, 4px) * 2);
	padding-top: var(--default-grid-baseline, 4px);
	border-top: 1px solid var(--color-border-dark, var(--color-border));
}

/* 見出しは太字で、スクロールしても今どちらの段を見ているか分かるよう上に貼り付ける */
.global-search__section-title {
	position: sticky;
	/* パネルの padding の分だけ上げて、パネルの上端にぴったり付ける */
	top: calc(-1 * var(--default-grid-baseline, 4px));
	z-index: 1;
	padding: 6px 8px;
	/* 帯にして、結果の行と見分けやすくする(貼り付いたとき下が透けないよう不透明な色) */
	background-color: var(--color-background-dark);
	border-radius: var(--border-radius, 4px);
	color: var(--color-main-text);
	font-size: var(--font-size-small, 13px);
	font-weight: bold;
}

/* ↑↓ で選んだ項目が貼り付いた見出しの下に隠れないようにする */
.global-search__list > li {
	scroll-margin-top: 36px;
}

.global-search__mark {
	background-color: var(--color-primary-element-light);
	color: var(--color-primary-element-light-text);
	border-radius: 2px;
}
</style>
