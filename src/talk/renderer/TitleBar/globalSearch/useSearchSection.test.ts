/*
 * SPDX-FileCopyrightText: 2026 Acorns Soft
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { SearchPage } from './globalSearch.service.ts'

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { useSearchSection } from './useSearchSection.ts'

const LIMIT = 10

/**
 * @param id - メッセージ ID
 */
function entry(id: number) {
	return {
		title: 'user in room',
		subline: `message ${id}`,
		attributes: { conversation: 'tok', messageId: String(id), actorId: 'u', actorType: 'users', timestamp: '1' },
	}
}

/**
 * @param ids - 含めるメッセージ ID
 * @param cursor - 次の cursor
 */
function page(ids: number[], cursor: number | string | null = null): SearchPage {
	return { entries: ids.map(entry), cursor }
}

type Call = {
	term: string
	cursor: number | string | null
	signal: AbortSignal
	resolve: (value: SearchPage) => void
	reject: (reason: unknown) => void
}

/**
 * 外から resolve / reject できる偽の fetchPage を作る
 */
function createFake() {
	const calls: Call[] = []
	const fetchPage = (term: string, cursor: number | string | null, signal: AbortSignal) => new Promise<SearchPage>((resolve, reject) => {
		calls.push({ term, cursor, signal, resolve, reject })
	})
	return { calls, fetchPage }
}

test('search: 結果を変換して入れ、件数が limit 未満なら続きを出さない', async () => {
	const fake = createFake()
	const section = useSearchSection(fake.fetchPage, LIMIT)

	const pending = section.search('abc')
	assert.equal(section.isLoading.value, true)
	fake.calls[0].resolve(page([1, 2]))
	await pending

	assert.equal(section.results.value.length, 2)
	assert.equal(section.results.value[0].key, 'tok/1')
	assert.equal(section.canLoadMore.value, false)
	assert.equal(section.searchedTerm.value, 'abc')
	assert.equal(section.isLoading.value, false)
	assert.equal(section.hasError.value, false)
})

test('loadMore: 前回の cursor を渡し、重複を除いて後ろに足す', async () => {
	const fake = createFake()
	const section = useSearchSection(fake.fetchPage, LIMIT)
	const ids = Array.from({ length: LIMIT }, (_, index) => index + 1)

	const first = section.search('abc')
	fake.calls[0].resolve(page(ids, 10))
	await first
	assert.equal(section.canLoadMore.value, true)

	const second = section.loadMore()
	assert.equal(fake.calls[1].cursor, 10)
	assert.equal(fake.calls[1].term, 'abc')
	// 境目の 10 が重なり、新しい 11 だけが足される
	fake.calls[1].resolve(page([10, 11]))
	await second

	assert.deepEqual(section.results.value.map((item) => item.messageId), [...ids, 11])
})

test('search: 新しい検索を始めたら古い応答は捨てる', async () => {
	const fake = createFake()
	const section = useSearchSection(fake.fetchPage, LIMIT)

	const first = section.search('a')
	const second = section.search('ab')
	assert.equal(fake.calls[0].signal.aborted, true)
	assert.equal(fake.calls[1].signal.aborted, false)

	// 新しい検索が先に返り、そのあと古い検索が(中断を無視して)返る
	fake.calls[1].resolve(page([2]))
	await second
	fake.calls[0].resolve(page([1]))
	await first

	assert.deepEqual(section.results.value.map((item) => item.messageId), [2])
	assert.equal(section.searchedTerm.value, 'ab')
	assert.equal(section.isLoading.value, false)
})

test('search: 失敗したら hasError、結果は空', async () => {
	const fake = createFake()
	const section = useSearchSection(fake.fetchPage, LIMIT)
	const originalError = console.error
	console.error = () => {}

	try {
		const pending = section.search('abc')
		fake.calls[0].reject(new Error('boom'))
		await pending
	} finally {
		console.error = originalError
	}

	assert.equal(section.hasError.value, true)
	assert.equal(section.results.value.length, 0)
	assert.equal(section.isLoading.value, false)
})

test('search: 中断された失敗はエラーにしない', async () => {
	const fake = createFake()
	const section = useSearchSection(fake.fetchPage, LIMIT)

	const first = section.search('a')
	const second = section.search('ab')
	fake.calls[0].reject(new Error('canceled'))
	await first

	assert.equal(section.hasError.value, false)
	// 後続の検索はまだ進行中
	assert.equal(section.isLoading.value, true)
	fake.calls[1].resolve(page([2]))
	await second
	assert.equal(section.hasError.value, false)
	assert.equal(section.results.value.length, 1)
})

test('reset: 進行中を止めて空に戻す', async () => {
	const fake = createFake()
	const section = useSearchSection(fake.fetchPage, LIMIT)

	const pending = section.search('abc')
	section.reset()
	assert.equal(fake.calls[0].signal.aborted, true)
	fake.calls[0].resolve(page([1]))
	await pending

	assert.deepEqual(section.results.value, [])
	assert.equal(section.searchedTerm.value, '')
	assert.equal(section.isLoading.value, false)
	assert.equal(section.hasError.value, false)
})
