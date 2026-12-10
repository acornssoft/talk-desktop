/**
 * SPDX-FileCopyrightText: 2026 acorns
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

// acorns: 同梱する Talk(spreed)がフォークであることを確かめる。
//
// upstream の talk-desktop は .overrides/spreed が無いと npm で入れた upstream の Talk を黙って同梱する。
// そうなるとスレッドの右ペインなどフォーク独自の機能が消え、サーバー(spreed のメジャー)とも合わなくなるので、
// ビルドと開発起動(electron-forge の generateAssets)の時点で止める。

const { existsSync, realpathSync } = require('node:fs')
const { join, resolve, sep } = require('node:path')

// サーバーに入っている spreed のメジャー。spreed のメジャーは Nextcloud のメジャーに 1:1 で縛られている(24 = Nextcloud 34)。
// サーバーの Nextcloud を上げて spreed のメジャーを上げたら、ここも上げる
const ACORNS_TALK_MAJOR = 24

// フォークにしか無いファイル(スレッドの右ペイン)
const FORK_MARKER = 'src/components/RightSidebar/threadPaneState.ts'

// upstream の Talk を試しに同梱したいときだけ 1 にする。配布物には使わない
const ALLOW_UPSTREAM_ENV = 'ACORNS_ALLOW_UPSTREAM_TALK'

/**
 * @param {string} talkPath - resolveTalkPath() の結果
 * @param {{ version: string }} talkPackageJson - talkPath の package.json
 */
function assertAcornsTalk(talkPath, talkPackageJson) {
	if (process.env[ALLOW_UPSTREAM_ENV] === '1') {
		console.warn(`[acorns] ${ALLOW_UPSTREAM_ENV}=1: フォークかどうかを確かめずに ${talkPath} の Talk v${talkPackageJson.version} を使う`)
		return
	}

	const overridesPath = resolve(__dirname, '../.overrides/spreed')
	const howTo = 'フォークの spreed を .overrides/spreed に置く(例: ln -s /path/to/acornssoft/spreed .overrides/spreed、Windows は mklink /J)。\n'
		+ 'spreed 側は acorns/main(和訳込みなら acorns/l10n-ja をマージしたもの)で npm ci 済みであること'
	const errors = []

	if (process.env.TALK_PATH && !existsSync(overridesPath)) {
		errors.push(`環境変数 TALK_PATH=${process.env.TALK_PATH} は v2.3 以降の talk-desktop では使われない`)
	}

	if (!existsSync(overridesPath)) {
		errors.push(`.overrides/spreed が無いので、npm で入れた upstream の Talk v${talkPackageJson.version} が同梱されようとしている`)
	} else {
		const real = realpathSync(talkPath)
		if (real.split(sep).includes('node_modules')) {
			errors.push(`同梱する Talk が node_modules の中を指している: ${real}`)
		}

		const major = Number.parseInt(talkPackageJson.version.split('.')[0], 10)
		if (major !== ACORNS_TALK_MAJOR) {
			errors.push(`spreed のメジャーが ${major}(v${talkPackageJson.version})で、サーバーの ${ACORNS_TALK_MAJOR} と合わない。`
				+ 'サーバーを上げたのなら build/acornsTalk.js の ACORNS_TALK_MAJOR を上げる')
		}

		if (!existsSync(join(talkPath, FORK_MARKER))) {
			errors.push(`フォークにしか無い ${FORK_MARKER} が ${talkPath} に無い(upstream の spreed を指していないか)`)
		}
	}

	if (errors.length) {
		throw new Error(`[acorns] 同梱する Talk がフォークの spreed ではない:\n- ${errors.join('\n- ')}\n${howTo}\n`
			+ `(upstream の Talk で試すだけなら ${ALLOW_UPSTREAM_ENV}=1)`)
	}
}

// upstream の talk-desktop が import する、新しい Talk にしか無いファイル。
// 同梱する Talk に無ければ空のモジュールにする(その機能は付かない)。spreed を上げて入ってくれば、そのまま使われる
const OPTIONAL_TALK_FILES = [
	// Talk のリンクカード(reference widget)。v25 から
	'src/integrations/reference/reference.ts',
]

/**
 * webpack の resolve.alias に足す。'@nextcloud/talk' より前に置くこと(alias は先に書いたものから一致を見る)
 *
 * @param {string} talkPath - resolveTalkPath() の結果
 * @return {Record<string, false>}
 */
function createAcornsOptionalTalkAliases(talkPath) {
	const aliases = {}
	for (const file of OPTIONAL_TALK_FILES) {
		if (!existsSync(join(talkPath, file))) {
			console.warn(`[acorns] 同梱する Talk に ${file} が無いので、空のモジュールにする`)
			aliases[`@nextcloud/talk/${file}$`] = false
		}
	}
	return aliases
}

module.exports = {
	ACORNS_TALK_MAJOR,
	assertAcornsTalk,
	createAcornsOptionalTalkAliases,
}
