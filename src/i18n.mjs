// 出力の言語（英語か日本語）と、言語ごとの文の一覧（src/messages/en.mjs、ja.mjs）から文を引く t。
// 言語は、--lang（en か ja）、環境変数 DETOUR_LANG、OS の言語（日本語なら ja、ほかは en）の順で決める（resolveLang）。
// コマンド（detour.mjs）は、コマンドの行を読む前に setLang で決める。決めていなければ、初めて t を呼んだときに、
// 環境変数と OS の言語で決める（部品として読み込んだとき）。
// 一覧の文は、文字列か、差し込む値（params）を受け取って文字列を返す関数。Jev への問いの文（src/decide.mjs）は、
// 出力の言語にかかわらず英語のまま。記録（runs/*.json）の指摘の説明は、流したときの言語で残る（再生は指摘の種類で比べる）。
import { UsageError } from "./args.mjs";
import { en } from "./messages/en.mjs";
import { ja } from "./messages/ja.mjs";

export const LANGS = { en, ja };

let current = null;

// 言語を決める。arg は --lang の値、env は環境変数、locale は OS の言語（Intl の locale。例: ja-JP）
export function resolveLang({ arg, env = process.env, locale = Intl.DateTimeFormat().resolvedOptions().locale } = {}) {
  for (const [value, from] of [[arg, "--lang"], [env.DETOUR_LANG, "DETOUR_LANG"]]) {
    if (value === undefined || value === "") {
      continue;
    }
    if (!Object.hasOwn(LANGS, value)) {
      throw new UsageError(`${from}: en or ja (got ${value}) / en か ja を選んでください（${value}）`);
    }
    return value;
  }
  return String(locale ?? "").toLowerCase().startsWith("ja") ? "ja" : "en";
}

export function setLang(lang) {
  if (!Object.hasOwn(LANGS, lang)) {
    throw new Error(`unknown language: ${lang}`);
  }
  current = lang;
}

export function lang() {
  current ??= resolveLang();
  return current;
}

// key の文を、今の言語で返す。ない名前は、書き間違いなので止める
export function t(key, params = {}) {
  const entry = LANGS[lang()][key];
  if (entry === undefined) {
    throw new Error(`no message: ${key}`);
  }
  return typeof entry === "function" ? entry(params) : entry;
}

// argv から --lang とその値を取り出す。返すのは { lang, rest }
export function takeLang(argv) {
  const at = argv.indexOf("--lang");
  if (at < 0) {
    return { lang: undefined, rest: argv };
  }
  const value = argv[at + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new UsageError("--lang needs en or ja / --lang には en か ja を渡してください");
  }
  return { lang: value, rest: [...argv.slice(0, at), ...argv.slice(at + 2)] };
}
