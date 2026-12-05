/*
 * SPDX-FileCopyrightText: 2026 Acorns Soft
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatResultTime, isFindShortcut, splitHighlight, toMessageSearchResult } from './globalSearch.utils.ts'

const baseEntry = {
	title: '佐藤 貴宣 in タッチワン',
	subline: 'CSVデータをもらうようにします',
	attributes: {
		conversation: 'abc123',
		messageId: '42',
		actorId: 'sato',
		actorType: 'users',
		timestamp: '1764226800',
	},
}

test('converts a plain message', () => {
	assert.deepEqual(toMessageSearchResult(baseEntry), {
		key: 'abc123/42',
		token: 'abc123',
		messageId: 42,
		threadId: undefined,
		title: '佐藤 貴宣 in タッチワン',
		subline: 'CSVデータをもらうようにします',
		actorId: 'sato',
		actorType: 'users',
		timestamp: 1764226800,
	})
})

test('keeps threadId for a reply inside a thread', () => {
	const result = toMessageSearchResult({ ...baseEntry, attributes: { ...baseEntry.attributes, threadId: '7' } })
	assert.equal(result?.threadId, 7)
})

test('drops threadId for the thread root itself', () => {
	const result = toMessageSearchResult({ ...baseEntry, attributes: { ...baseEntry.attributes, threadId: '42' } })
	assert.equal(result?.threadId, undefined)
})

test('returns null when the conversation token is missing', () => {
	assert.equal(toMessageSearchResult({ ...baseEntry, attributes: { ...baseEntry.attributes, conversation: undefined } }), null)
})

test('returns null when the message id is not a positive integer', () => {
	assert.equal(toMessageSearchResult({ ...baseEntry, attributes: { ...baseEntry.attributes, messageId: 'x' } }), null)
	assert.equal(toMessageSearchResult({ ...baseEntry, attributes: { ...baseEntry.attributes, messageId: undefined } }), null)
})

test('formats today as time only', () => {
	const now = new Date(2026, 10, 27, 20, 0)
	const ts = new Date(2026, 10, 27, 15, 4).getTime() / 1000
	assert.equal(formatResultTime(ts, now, 'ja'), '15:04')
})

test('formats this year as month and day', () => {
	const now = new Date(2026, 10, 27, 20, 0)
	const ts = new Date(2026, 2, 5, 9, 0).getTime() / 1000
	assert.equal(formatResultTime(ts, now, 'ja'), '3月5日')
})

test('formats older dates with the year', () => {
	const now = new Date(2026, 10, 27, 20, 0)
	const ts = new Date(2025, 11, 31, 9, 0).getTime() / 1000
	assert.equal(formatResultTime(ts, now, 'ja'), '2025年12月31日')
})

test('returns empty string for a missing timestamp', () => {
	assert.equal(formatResultTime(0), '')
})

test('splitHighlight: 一致箇所を大文字小文字を区別せずにすべて分ける', () => {
	assert.deepEqual(splitHighlight('Foo bar foo', 'foo'), [
		{ text: 'Foo', match: true },
		{ text: ' bar ', match: false },
		{ text: 'foo', match: true },
	])
})

test('splitHighlight: スペース区切りの語ごとに強調する', () => {
	assert.deepEqual(splitHighlight('見積を送った件の見積書', '見積 送'), [
		{ text: '見積', match: true },
		{ text: 'を', match: false },
		{ text: '送', match: true },
		{ text: 'った件の', match: false },
		{ text: '見積', match: true },
		{ text: '書', match: false },
	])
})

test('splitHighlight: 正規表現の特殊文字はそのまま探す', () => {
	assert.deepEqual(splitHighlight('a.b(c)*', '(c)*'), [
		{ text: 'a.b', match: false },
		{ text: '(c)*', match: true },
	])
	assert.deepEqual(splitHighlight('a\\b', '\\'), [
		{ text: 'a', match: false },
		{ text: '\\', match: true },
		{ text: 'b', match: false },
	])
})

test('splitHighlight: 一致が無い・語が空なら全体を 1 片で返す', () => {
	assert.deepEqual(splitHighlight('abc', 'xyz'), [{ text: 'abc', match: false }])
	assert.deepEqual(splitHighlight('abc', '   '), [{ text: 'abc', match: false }])
	assert.deepEqual(splitHighlight('', 'a'), [])
})

test('splitHighlight: 重なりは長い語を優先してまとめる', () => {
	assert.deepEqual(splitHighlight('見積書', '見積 見積書'), [{ text: '見積書', match: true }])
})

test('isFindShortcut: Windows は Ctrl+F、mac は Cmd+F だけ', () => {
	const base = { key: 'f', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, isComposing: false }
	assert.equal(isFindShortcut({ ...base, ctrlKey: true }, false), true)
	assert.equal(isFindShortcut({ ...base, key: 'F', ctrlKey: true }, false), true)
	assert.equal(isFindShortcut({ ...base, metaKey: true }, false), false)
	assert.equal(isFindShortcut({ ...base, metaKey: true }, true), true)
	assert.equal(isFindShortcut({ ...base, ctrlKey: true }, true), false)
	assert.equal(isFindShortcut({ ...base, ctrlKey: true, shiftKey: true }, false), false)
	assert.equal(isFindShortcut({ ...base, ctrlKey: true, altKey: true }, false), false)
	assert.equal(isFindShortcut({ ...base, ctrlKey: true, isComposing: true }, false), false)
	assert.equal(isFindShortcut({ ...base, key: 'g', ctrlKey: true }, false), false)
})
