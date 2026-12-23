// まだ試験のアプリで当たっていない画面の作りを、1 ページずつ作ったもの。patterns/check.mjs が、道具がそれを読めるか、
// 押せるか、取り違えないかを確かめる。README.ja.md の「道具にできないこと」と docs/history.md の「画面の作りの確かめの結果」。
//
// 1 つのページは { id, name, pages, steps }。
//   pages: パス → HTML。"/" が始めのページ。cross: true のパスは、別の出どころ（別のポート）で出す
//   steps: 人が目的を果たす手の順。{ op, role, name, value } は道具の手と同じ形（role を省くと、名前だけで探す。
//          ordinal は、同じ役割と名前の部品の何番目か。0 から、省くと最初）。
//          { offered: false, role, name } は、その部品が候補に出ないこと（押せない）を見る。
//          { status } は、手のあと、どれかのフレームの #status がその文になったかを見る。
//          { heard } は、手のあと、道具が読んだ通知（status・alert・log）にその文があるかを見る（Jev に届くか）
const STATUS = `<div id="status" role="status"></div>`;
const say = (text) => `document.getElementById('status').textContent = ${text}`;

const form = (title) => `<!DOCTYPE html><title>${title}</title>
<label>Name <input id="name"></label>
<button onclick="${say("'Saved ' + document.getElementById('name').value").replace(/"/g, "&quot;")}">Save</button>
${STATUS}`;

export const PATTERNS = [
  {
    id: "shadow-open",
    name: "shadow DOM（open）の中の欄とボタン",
    pages: {
      "/": `<!DOCTYPE html><x-form></x-form>${STATUS}<script>
customElements.define("x-form", class extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = '<label>Name <input id="name"></label><button>Save</button>';
    root.querySelector("button").onclick = () => { ${say("'Saved ' + root.querySelector('#name').value")}; };
  }
});
</script>`,
    },
    steps: [{ op: "type", role: "textbox", name: "Name", value: "abc" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved abc" }],
  },
  {
    id: "shadow-closed",
    name: "shadow DOM（closed）の中の欄とボタン",
    pages: {
      "/": `<!DOCTYPE html><x-form></x-form>${STATUS}<script>
customElements.define("x-form", class extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: "closed" });
    root.innerHTML = '<label>Name <input id="name"></label><button>Save</button>';
    root.querySelector("button").onclick = () => { ${say("'Saved ' + root.querySelector('#name').value")}; };
  }
});
</script>`,
    },
    steps: [{ op: "type", role: "textbox", name: "Name", value: "abc" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved abc" }],
  },
  {
    id: "iframe-2",
    name: "2 段の入れ子の iframe の中の欄",
    pages: { "/": `<!DOCTYPE html><iframe src="/f1"></iframe>`, "/f1": `<!DOCTYPE html><iframe src="/form"></iframe>`, "/form": form("form") },
    steps: [{ op: "type", role: "textbox", name: "Name", value: "abc" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved abc" }],
  },
  {
    id: "iframe-3",
    name: "3 段の入れ子の iframe の中の欄",
    pages: { "/": `<!DOCTYPE html><iframe src="/f1"></iframe>`, "/f1": `<!DOCTYPE html><iframe src="/f2"></iframe>`, "/f2": `<!DOCTYPE html><iframe src="/form"></iframe>`, "/form": form("form") },
    steps: [{ op: "type", role: "textbox", name: "Name", value: "abc" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved abc" }],
  },
  {
    id: "iframe-cross",
    name: "別の出どころの iframe の中の欄（支払いの窓など）",
    pages: { "/": `<!DOCTYPE html><iframe src="CROSS/form"></iframe>`, "/form": { cross: true, html: form("form") } },
    steps: [{ op: "type", role: "textbox", name: "Name", value: "abc" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved abc" }],
  },
  {
    id: "dialog",
    name: "<dialog> の showModal（後ろは押せない）",
    pages: {
      "/": `<!DOCTYPE html><button onclick="${say("'Background'")}">Background</button>
<button onclick="document.getElementById('d').showModal()">Open</button>
<dialog id="d"><label>Name <input id="name"></label><button onclick="${say("'Saved ' + document.getElementById('name').value")}; document.getElementById('d').close()">Save</button></dialog>${STATUS}`,
    },
    steps: [
      { op: "tap", role: "button", name: "Open" },
      { offered: false, role: "button", name: "Background" },
      { op: "type", role: "textbox", name: "Name", value: "abc" },
      { op: "tap", role: "button", name: "Save" },
      { status: "Saved abc" },
    ],
  },
  {
    id: "contenteditable",
    name: "contenteditable の欄（役割を付けない）",
    pages: {
      "/": `<!DOCTYPE html><p>Note</p><div id="note" contenteditable style="border:1px solid;min-height:2em"></div>
<button onclick="${say("'Saved ' + document.getElementById('note').textContent")}">Save</button>${STATUS}`,
    },
    steps: [{ op: "type", role: "textbox", value: "abc" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved abc" }],
  },
  {
    id: "contenteditable-role",
    name: "contenteditable の欄（role=textbox と名前あり）",
    pages: {
      "/": `<!DOCTYPE html><div id="note" role="textbox" aria-label="Note" contenteditable style="border:1px solid;min-height:2em"></div>
<button onclick="${say("'Saved ' + document.getElementById('note').textContent")}">Save</button>${STATUS}`,
    },
    steps: [{ op: "type", role: "textbox", name: "Note", value: "abc" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved abc" }],
  },
  {
    id: "combobox",
    name: "自作の combobox（打つと候補の listbox が出て、押して選ぶ）",
    pages: {
      "/": `<!DOCTYPE html><label for="p">Product</label>
<input id="p" role="combobox" aria-expanded="false" aria-controls="lb" aria-autocomplete="list" autocomplete="off">
<ul id="lb" role="listbox" aria-label="Products" hidden></ul>
<button id="save">Save</button>${STATUS}<script>
const items = ["Cheese", "Cherries", "Milk"];
const p = document.getElementById("p"), lb = document.getElementById("lb");
let chosen = "";
p.addEventListener("input", () => {
  chosen = "";
  const hits = items.filter((x) => p.value && x.toLowerCase().startsWith(p.value.toLowerCase()));
  lb.innerHTML = hits.map((x) => '<li role="option" aria-selected="false">' + x + "</li>").join("");
  lb.hidden = hits.length === 0;
  p.setAttribute("aria-expanded", String(!lb.hidden));
});
lb.addEventListener("click", (e) => {
  const li = e.target.closest("li");
  if (!li) return;
  chosen = p.value = li.textContent;
  lb.hidden = true;
  p.setAttribute("aria-expanded", "false");
});
document.getElementById("save").onclick = () => { ${say("chosen ? 'Saved ' + chosen : 'Pick a product'")}; };
</script>`,
    },
    steps: [{ op: "type", role: "combobox", name: "Product", value: "Che" }, { op: "tap", role: "option", name: "Cheese" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved Cheese" }],
  },
  {
    id: "datalist",
    name: "<input list>（datalist の候補）",
    pages: {
      "/": `<!DOCTYPE html><label>Fruit <input id="name" list="fruits"></label><datalist id="fruits"><option>Apple</option><option>Banana</option></datalist>
<button onclick="${say("'Saved ' + document.getElementById('name').value")}">Save</button>${STATUS}`,
    },
    steps: [{ op: "type", role: "combobox", name: "Fruit", value: "Apple" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved Apple" }],
  },
  {
    id: "date",
    name: "<input type=date> に日付を入れる",
    pages: {
      "/": `<!DOCTYPE html><label>Due <input id="due" type="date"></label>
<button onclick="${say("'Saved ' + document.getElementById('due').value")}">Save</button>${STATUS}`,
    },
    steps: [{ op: "type", name: "Due", value: "2026-12-13" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved 2026-12-13" }],
  },
  {
    id: "time",
    name: "<input type=time> に時刻を入れる",
    pages: {
      "/": `<!DOCTYPE html><label>Start <input id="start" type="time"></label>
<button onclick="${say("'Saved ' + document.getElementById('start').value")}">Save</button>${STATUS}`,
    },
    steps: [{ op: "type", name: "Start", value: "09:30" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved 09:30" }],
  },
  {
    id: "range",
    name: "<input type=range>（スライダー）",
    pages: {
      "/": `<!DOCTYPE html><label>Volume <input id="v" type="range" min="0" max="10" value="5"></label>
<button onclick="${say("'Saved ' + document.getElementById('v').value")}">Save</button>${STATUS}`,
    },
    steps: [{ op: "type", name: "Volume", value: "8" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved 8" }],
  },
  {
    id: "select-multiple",
    name: "<select multiple>（listbox の項目を押す）",
    pages: {
      "/": `<!DOCTYPE html><label>Tags <select id="t" multiple><option>Red</option><option>Blue</option><option>Green</option></select></label>
<button onclick="${say("'Saved ' + [...document.getElementById('t').selectedOptions].map((o) => o.text).join(',')")}">Save</button>${STATUS}`,
    },
    steps: [{ op: "tap", role: "option", name: "Blue" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved Blue" }],
  },
  {
    id: "select-option-tap",
    name: "閉じた <select> の項目を押す（<label> の中のものと、aria-label だけのもの。2026-12-13、field_plan）",
    pages: {
      "/": `<!DOCTYPE html><label>Size <select id="s"><option>Small</option><option>Large</option></select></label>
<select id="c" aria-label="Crop"><option>Bean</option><option>Tomato</option></select>
<button onclick="${say("'Saved ' + document.getElementById('s').value + ' ' + document.getElementById('c').value")}">Save</button>${STATUS}`,
    },
    steps: [{ op: "tap", role: "option", name: "Large" }, { op: "tap", role: "option", name: "Tomato" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved Large Tomato" }],
  },
  {
    id: "select-optgroup",
    name: "<optgroup> の中の項目（Playwright の木には出ないので、道具が木に入れる）と、そのあとの、同じ名前の項目が 2 つある <select>（2026-12-20・23、field_plan の入力の窓）",
    pages: {
      "/": `<!DOCTYPE html><select id="t" aria-label="Target"><optgroup label="Area A"><option>Bed 1</option><option>Bed 2</option></optgroup></select>
<select id="a" aria-label="Crop of this planting"><option>None</option><option>Bean</option></select>
<select id="b" aria-label="Crop to add"><option>None</option><option>Bean</option></select>
<button onclick="${say("'Saved ' + ['t', 'a', 'b'].map((id) => document.getElementById(id).value).join(' ')")}">Save</button>${STATUS}`,
    },
    steps: [{ op: "tap", role: "option", name: "Bed 2" }, { op: "tap", role: "option", name: "Bean", ordinal: 1 }, { op: "tap", role: "button", name: "Save" }, { status: "Saved Bed 2 None Bean" }],
  },
  {
    id: "select-under-modal",
    name: "showModal の窓の後ろの <select>（[inert] の印がなく、ページがスクロールする。2026-12-13、field_plan の日程の画面）",
    pages: {
      "/": `<!DOCTYPE html><label>View <select id="v"><option>All</option><option>Bed 1</option></select></label>
<button onclick="document.getElementById('d').showModal()">Open</button>
<dialog id="d"><button onclick="${say("'Saved'")}; document.getElementById('d').close()">Save</button></dialog>${STATUS}<div style="height:2000px"></div>`,
    },
    steps: [
      { op: "tap", role: "button", name: "Open" },
      { offered: false, role: "option", name: "Bed 1" },
      { offered: false, role: "combobox", name: "View" },
      { op: "tap", role: "button", name: "Save" },
      { status: "Saved" },
    ],
  },
  {
    id: "hover-display",
    name: "行にマウスを載せたときだけ出るボタン（display: none）",
    pages: {
      "/": `<!DOCTYPE html><style>.act{display:none} li:hover .act{display:inline}</style>
<ul><li>Milk <button class="act" onclick="${say("'Deleted Milk'")}">Delete</button></li></ul>${STATUS}`,
    },
    steps: [{ op: "tap", role: "button", name: "Delete" }, { status: "Deleted Milk" }],
  },
  {
    id: "hover-opacity",
    name: "行にマウスを載せたときだけ見えるボタン（opacity: 0）",
    pages: {
      "/": `<!DOCTYPE html><style>.act{opacity:0} li:hover .act{opacity:1}</style>
<ul><li>Milk <button class="act" onclick="${say("'Deleted Milk'")}">Delete</button></li></ul>${STATUS}`,
    },
    steps: [{ op: "tap", role: "button", name: "Delete" }, { status: "Deleted Milk" }],
  },
  {
    id: "aria-disabled",
    name: "aria-disabled のボタン（押せないと Jev に伝わるか）",
    pages: {
      "/": `<!DOCTYPE html><label>Name <input id="name"></label>
<button id="go" aria-disabled="true" onclick="if (this.getAttribute('aria-disabled') !== 'true') ${say("'Saved ' + document.getElementById('name').value").replace(/"/g, "&quot;")}">Save</button>${STATUS}
<script>document.getElementById("name").addEventListener("input", (e) => document.getElementById("go").setAttribute("aria-disabled", String(!e.target.value)));</script>`,
    },
    steps: [{ offered: false, role: "button", name: "Save" }, { op: "type", role: "textbox", name: "Name", value: "abc" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved abc" }],
  },
  {
    id: "details",
    name: "<details> の summary を押して開く",
    pages: {
      "/": `<!DOCTYPE html><details><summary>More</summary><button onclick="${say("'Archived'")}">Archive</button></details>${STATUS}`,
    },
    steps: [{ op: "tap", name: "More" }, { op: "tap", role: "button", name: "Archive" }, { status: "Archived" }],
  },
  {
    id: "popover",
    name: "popover 属性のメニュー",
    pages: {
      "/": `<!DOCTYPE html><button popovertarget="m">Menu</button><div id="m" popover><button onclick="${say("'Renamed'")}">Rename</button></div>${STATUS}`,
    },
    steps: [{ op: "tap", role: "button", name: "Menu" }, { op: "tap", role: "button", name: "Rename" }, { status: "Renamed" }],
  },
  {
    id: "confirm",
    name: "confirm() で確かめてから消す",
    pages: {
      "/": `<!DOCTYPE html><button onclick="if (confirm('Delete Milk?')) ${say("'Deleted'")}">Delete</button>${STATUS}`,
    },
    steps: [{ op: "tap", role: "button", name: "Delete" }, { status: "Deleted" }],
  },
  {
    id: "alert",
    name: "alert() で知らせる（Jev に知らせが届くか）",
    pages: {
      "/": `<!DOCTYPE html><button onclick="alert('Saved Milk'); ${say("'Done'")}">Save</button>${STATUS}`,
    },
    steps: [{ op: "tap", role: "button", name: "Save" }, { status: "Done" }, { heard: "Saved Milk" }],
  },
  {
    id: "toast",
    name: "1 秒で消える通知（Jev に届くか）",
    pages: {
      "/": `<!DOCTYPE html><button onclick="${say("'Saved Milk'")}; setTimeout(() => ${say("''")}, 1000)">Save</button>${STATUS}`,
    },
    steps: [{ op: "tap", role: "button", name: "Save" }, { heard: "Saved Milk" }],
  },
  {
    id: "new-tab",
    name: "新しいタブで開くリンク",
    pages: {
      "/": `<!DOCTYPE html><a href="/report" target="_blank">Open report</a>`,
      "/report": `<!DOCTYPE html><h1>Report</h1><button onclick="${say("'Exported'")}">Export</button>${STATUS}`,
    },
    steps: [{ op: "tap", role: "link", name: "Open report" }, { op: "tap", role: "button", name: "Export" }, { status: "Exported" }],
  },
  {
    id: "new-tab-external",
    name: "別の出どころを新しいタブで開くリンク（開き直さない）",
    pages: {
      "/": `<!DOCTYPE html><a href="CROSS/help" target="_blank">Help</a><button onclick="${say("'Saved'")}">Save</button>${STATUS}`,
      "/help": { cross: true, html: `<!DOCTYPE html><h1>Help</h1>` },
    },
    steps: [{ op: "tap", role: "link", name: "Help" }, { heard: "アプリの外" }, { op: "tap", role: "button", name: "Save" }, { status: "Saved" }],
  },
  {
    id: "virtual-list",
    name: "見えている行だけを作る一覧（1000 行）",
    pages: {
      "/": `<!DOCTYPE html><div id="box" style="height:200px;overflow:auto;position:relative" aria-label="Items" role="list"><div id="spacer" style="height:40000px"></div></div>${STATUS}<script>
const box = document.getElementById("box");
function draw() {
  box.querySelectorAll(".row").forEach((r) => r.remove());
  const first = Math.floor(box.scrollTop / 40);
  for (let i = first; i < first + 6 && i < 1000; i += 1) {
    const row = document.createElement("div");
    row.className = "row"; row.setAttribute("role", "listitem");
    row.style.cssText = "position:absolute;top:" + i * 40 + "px;height:40px";
    row.innerHTML = '<button>Open item ' + (i + 1) + '</button>';
    row.querySelector("button").onclick = () => { ${say("'Opened item ' + (i + 1)")}; };
    box.appendChild(row);
  }
}
box.addEventListener("scroll", draw); draw();
</script>`,
    },
    steps: [{ op: "tap", role: "button", name: "Open item 500" }, { status: "Opened item 500" }],
  },
  {
    id: "infinite-scroll",
    name: "下までスクロールすると続きを読む一覧",
    pages: {
      "/": `<!DOCTYPE html><ul id="list"></ul><div id="end" style="height:10px"></div>${STATUS}<script>
let n = 0;
function more() { for (let k = 0; k < 30; k += 1) { n += 1; const li = document.createElement("li"); const i = n; li.innerHTML = '<button style="height:40px">Open item ' + i + '</button>'; li.querySelector("button").onclick = () => { ${say("'Opened item ' + i")}; }; document.getElementById("list").appendChild(li); } }
more();
new IntersectionObserver((e) => { if (e[0].isIntersecting && n < 90) more(); }).observe(document.getElementById("end"));
</script>`,
    },
    steps: [{ op: "tap", role: "button", name: "Open item 45" }, { status: "Opened item 45" }],
  },
  {
    id: "file",
    name: "ファイルを選ぶ欄",
    pages: {
      "/": `<!DOCTYPE html><label>Photo <input id="f" type="file"></label>
<button onclick="${say("'Uploaded ' + (document.getElementById('f').files[0]?.name ?? 'nothing')")}">Upload</button>${STATUS}`,
    },
    steps: [{ op: "tap", name: "Photo" }, { op: "tap", role: "button", name: "Upload" }, { status: "Uploaded photo.png" }],
  },
  {
    id: "switch",
    name: "自作のスイッチ（role=switch の div）",
    pages: {
      "/": `<!DOCTYPE html><div role="switch" aria-checked="false" tabindex="0" aria-label="Dark mode" style="width:40px;height:20px;border:1px solid"
onclick="this.setAttribute('aria-checked', String(this.getAttribute('aria-checked') !== 'true')); ${say("'Dark ' + this.getAttribute('aria-checked')").replace(/"/g, "&quot;")}"></div>${STATUS}`,
    },
    steps: [{ op: "tap", role: "switch", name: "Dark mode" }, { status: "Dark true" }],
  },
];
