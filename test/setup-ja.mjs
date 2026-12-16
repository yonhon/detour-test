// テストの出力の言語を日本語に決める（テストは日本語の文を確かめる。OS や DETOUR_LANG によらない）。
// npm test は node --import ./test/setup-ja.mjs で読み込む。英語の文は test/i18n.test.mjs で確かめる
import { setLang } from "../src/i18n.mjs";

setLang("ja");
