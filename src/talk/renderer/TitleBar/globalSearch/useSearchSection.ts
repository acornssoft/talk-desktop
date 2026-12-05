/*
 * SPDX-FileCopyrightText: 2026 Acorns Soft
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { SearchPage } from './globalSearch.service.ts'
import type { MessageSearchResult } from './globalSearch.utils.ts'

import { computed, ref } from 'vue'
import { toMessageSearchResult } from './globalSearch.utils.ts'

/** 1 ページ分を取る関数。cursor が null なら先頭から */
export type FetchPage = (term: string, cursor: number | string | null, signal: AbortSignal) => Promise<SearchPage>

/**
 * acorns: 検索結果の 1 段ぶん(結果・cursor・読み込み中・エラー)を持つ。
 * 新しい検索を始めたら古い応答は捨てる。
 *
 * @param fetchPage - 1 ページ取る関数
 * @param limit - 1 回に取る件数。これより少なければ続きは無いとみなす
 */
export function useSearchSection(fetchPage: FetchPage, limit: number) {
	const results = ref<MessageSearchResult[]>([])
	const isLoading = ref(false)
	const hasError = ref(false)
	/** 結果が今どの検索語のものか */
	const searchedTerm = ref('')
	const isExhausted = ref(true)

	let cursor: number | string | null = null
	let activeTerm = ''
	let abortController: AbortController | null = null

	const canLoadMore = computed(() => !isExhausted.value && !isLoading.value && results.value.length > 0)

	/**
	 * 進行中の取得を取り消す
	 */
	function cancel() {
		abortController?.abort()
		abortController = null
	}

	/**
	 * 1 ページ取って結果に足す
	 *
	 * @param term - 検索語
	 * @param isNew - 新しい検索か(false なら続き)
	 */
	async function run(term: string, isNew: boolean) {
		cancel()
		const controller = new AbortController()
		abortController = controller

		if (isNew) {
			results.value = []
			cursor = null
			isExhausted.value = true
			searchedTerm.value = ''
		}
		activeTerm = term
		isLoading.value = true
		hasError.value = false

		try {
			const page = await fetchPage(term, cursor, controller.signal)
			if (controller.signal.aborted) {
				return
			}
			const items = page.entries
				.map(toMessageSearchResult)
				.filter((item): item is MessageSearchResult => item !== null)
			// 同じ発言が二度並ばないように(続きの取得で境目が重なることがある)
			const known = new Set(results.value.map((item) => item.key))
			results.value = results.value.concat(items.filter((item) => !known.has(item.key)))
			cursor = page.cursor
			isExhausted.value = page.entries.length < limit
			searchedTerm.value = term
		} catch (error) {
			if (controller.signal.aborted) {
				return
			}
			console.error('Error searching for messages', error)
			hasError.value = true
		} finally {
			if (abortController === controller) {
				abortController = null
				isLoading.value = false
			}
		}
	}

	/**
	 * 新しい検索を始める
	 *
	 * @param term - 検索語
	 */
	async function search(term: string) {
		await run(term, true)
	}

	/**
	 * 同じ検索語で続きを取る
	 */
	async function loadMore() {
		if (!canLoadMore.value) {
			return
		}
		await run(activeTerm, false)
	}

	/**
	 * 進行中の取得を止めて空に戻す
	 */
	function reset() {
		cancel()
		results.value = []
		cursor = null
		activeTerm = ''
		searchedTerm.value = ''
		isExhausted.value = true
		isLoading.value = false
		hasError.value = false
	}

	return { results, isLoading, hasError, searchedTerm, canLoadMore, search, loadMore, reset }
}
