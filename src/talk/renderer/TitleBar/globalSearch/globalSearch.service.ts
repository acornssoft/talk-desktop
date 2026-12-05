/*
 * SPDX-FileCopyrightText: 2026 Acorns Soft
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { UnifiedSearchEntry } from './globalSearch.utils.ts'

import axios from '@nextcloud/axios'
import { generateOcsUrl } from '@nextcloud/router'

/** acorns: 使う統合検索プロバイダ。`talk-message-current` は `from` で示した会話の中だけを探す */
export type SearchProvider = 'talk-message' | 'talk-message-current'

/** 統合検索の 1 ページ分 */
export type SearchPage = {
	entries: UnifiedSearchEntry[]
	cursor: number | string | null
}

/**
 * acorns: 統合検索プロバイダからメッセージを探す。
 * Web 版ヘッダーの全体検索と同じ API を使う。
 *
 * @param provider - 検索プロバイダ
 * @param params - 検索条件
 * @param params.term - 検索語
 * @param params.limit - 1 回に取る件数
 * @param params.cursor - 続きを取るときの位置(前回の応答の cursor)
 * @param params.from - 検索の起点(例: `/call/{token}`)。undefined なら送らない
 * @param signal - 取り消し用
 */
export async function searchMessagesIn(
	provider: SearchProvider,
	{ term, limit, cursor, from }: { term: string, limit: number, cursor?: number | string | null, from?: string },
	signal?: AbortSignal,
): Promise<SearchPage> {
	const response = await axios.get(generateOcsUrl('search/providers/{provider}/search', { provider }), {
		params: {
			term,
			limit,
			cursor: cursor || undefined,
			from,
		},
		signal,
	})
	return response.data.ocs.data
}
