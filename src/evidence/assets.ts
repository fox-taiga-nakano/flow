// HTML レポートの共通の CSS とスクリプト。GitHub の Artifact は外部通信・外部ファイルが使えないため、すべて HTML に含める。
import { esc } from './common.js'

export const CSS = String.raw`
:root{color-scheme:light dark;--bg:#fff;--fg:#1f2328;--mut:#59636e;--bd:#d1d9e0;--sub:#f6f8fa;--acc:#0969da;
--ok:#1a7f37;--ng:#cf222e;--wn:#9a6700;--bl:#8250df;--in:#6e7781;--chg:#fff8c5;--chgfg:#4d2d00}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#0d1117;--fg:#e6edf3;--mut:#9198a1;--bd:#3d444d;--sub:#151b23;--acc:#4493f8;
--ok:#3fb950;--ng:#f85149;--wn:#d29922;--bl:#ab7df8;--in:#9198a1;--chg:#3b2f00;--chgfg:#f2cc60}}
:root[data-theme=dark]{--bg:#0d1117;--fg:#e6edf3;--mut:#9198a1;--bd:#3d444d;--sub:#151b23;--acc:#4493f8;
--ok:#3fb950;--ng:#f85149;--wn:#d29922;--bl:#ab7df8;--in:#9198a1;--chg:#3b2f00;--chgfg:#f2cc60}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans JP","Hiragino Sans","Yu Gothic UI",Meiryo,sans-serif}
main{max-width:1280px;margin:0 auto;padding:16px}
h1{font-size:20px;margin:0 0 4px}h2{font-size:16px;margin:24px 0 8px;padding-bottom:4px;border-bottom:1px solid var(--bd)}h3{font-size:14px;margin:0}
a{color:var(--acc)}code,pre{font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
code{background:var(--sub);border:1px solid var(--bd);border-radius:4px;padding:0 4px;word-break:break-all}
.mut{color:var(--mut)}.sample{border:1px dashed var(--wn);color:var(--wn);padding:6px 10px;border-radius:6px;margin:8px 0}
.meta{display:grid;grid-template-columns:max-content 1fr;gap:2px 16px;margin:8px 0}.meta dt{color:var(--mut)}.meta dd{margin:0;word-break:break-all}
.verdict{border:1px solid var(--bd);border-left:6px solid var(--vc);border-radius:6px;background:var(--sub);padding:12px 16px;margin:12px 0}
.v-ok{--vc:var(--ok)}.v-ng{--vc:var(--ng)}.v-wn{--vc:var(--wn)}
.verdict .big{margin:0;font-size:24px;line-height:1.3;font-weight:700;color:var(--vc)}.verdict .why{margin:2px 0 0}
.verdict .chips{margin:12px 0}.verdict .sum{margin:0;color:var(--mut)}.verdict details{margin-top:6px}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0;padding:0;list-style:none}
.chip{border:1px solid var(--bd);background:var(--sub);color:var(--fg);border-radius:6px;padding:4px 10px;font:inherit;cursor:default}
button.chip{cursor:pointer;background:var(--bg)}.chip.zero{color:var(--mut)}button.chip[aria-pressed=true]{outline:2px solid var(--acc);outline-offset:1px}
.st{display:inline-block;border:1px solid currentColor;border-radius:999px;padding:0 8px;font-size:12px;font-weight:600;white-space:nowrap}
.st-passed{color:var(--ok)}.st-failed{color:var(--ng);border-width:2px}.st-skipped{color:var(--in);border-style:dashed}
.st-blocked{color:var(--wn);border-style:double;border-width:3px}.st-inconclusive{color:var(--bl);border-style:dotted;border-width:2px}
.box{border:1px solid var(--bd);border-radius:6px;background:var(--sub);padding:8px 12px;margin:8px 0}
.box.err{border-color:var(--ng)}.box.warn{border-color:var(--wn)}
.toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0}
.toolbar input[type=search]{flex:1 1 220px;min-width:0;padding:5px 8px;border:1px solid var(--bd);border-radius:6px;background:var(--bg);color:var(--fg);font:inherit}
.tw{overflow-x:auto;border:1px solid var(--bd);border-radius:6px}.tw.all{overflow:visible}
table{border-collapse:separate;border-spacing:0;width:100%}
th,td{padding:6px 10px;border-bottom:1px solid var(--bd);vertical-align:top;text-align:left}
thead th{position:sticky;top:0;background:var(--sub);z-index:1;border-bottom:2px solid var(--bd)}
tbody tr:target{outline:2px solid var(--acc);outline-offset:-2px}tbody tr{scroll-margin-top:48px}
tr[data-status=failed]{--sb:4px solid var(--ng)}tr[data-status=blocked]{--sb:4px double var(--wn)}
tr[data-status=inconclusive]{--sb:4px dotted var(--bl)}tr[data-status=skipped]{--sb:4px dashed var(--in)}
tr[data-status=passed]{--sb:4px solid var(--ok)}tr[data-status] td:first-child{border-left:var(--sb)}
.cases tbody tr:last-child td{border-bottom:0}.cases .id,.cases .vd{white-space:nowrap}
.cases .c-item{width:36%}.cases .c-val{width:18%}.cases .why{margin-top:2px}
.rs{font-size:12px;color:var(--mut)}.rs-failed{color:var(--ng)}.rs-passed{color:var(--ok)}
.chg{background:var(--chg);color:var(--chgfg);border-radius:4px;padding:0 4px;font-weight:600}
td .val{display:block;margin-top:2px;word-break:break-all}
details>summary{cursor:pointer;color:var(--acc)}details ol{margin:4px 0 4px 20px;padding:0}
.shots{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}
figure{margin:0}figure img{display:block;max-width:100%;height:auto;border:1px solid var(--bd);border-radius:4px;background:#fff}
figcaption{font-size:12px;color:var(--mut);margin-top:2px}
figure:target{position:fixed;inset:0;z-index:20;background:var(--bg);overflow:auto;padding:12px}
figure:target img{max-width:none}figure:target::before{content:"閉じる: Esc または下のリンク";display:block;color:var(--mut)}
.back{display:none}figure:target .back{display:inline}
.lbl{display:inline-block;padding:0 6px;border-radius:4px;font-size:12px;font-weight:700;border:1px solid var(--bd);background:var(--sub)}
.lbl-before{color:var(--wn)}.lbl-after{color:var(--ok)}.lbl-diff{color:var(--ng)}
.vcase{border:1px solid var(--bd);border-radius:6px;margin:12px 0;padding:10px 12px}
.vcase .look{font-size:15px}.vcase .look dd{font-weight:600}.vcase details{margin:4px 0}
.vcase dl{display:grid;grid-template-columns:max-content 1fr;gap:2px 12px;margin:6px 0}.vcase dt{color:var(--mut)}.vcase dd{margin:0}
.stage{margin-top:8px}.stage .vp{overflow:auto;border:1px solid var(--bd);border-radius:4px}
.stage figure{margin-bottom:8px}.stage figcaption{margin:0;padding:4px 6px}
.im{position:relative;width:calc(var(--z,1)*100%)}.stage img{width:100%;max-width:none;border:0;border-radius:0}
.stage[data-fit=natural] .im{width:min(calc(var(--z,1)*var(--f,100%)),calc(var(--z,1)*var(--w,100%)))}
.im[role=button]{cursor:zoom-in}.im[role=button]:focus-visible{outline:3px solid var(--acc);outline-offset:-3px}.stage[data-mode=slider] .im{cursor:inherit}
.hl{position:absolute;pointer-events:none;border-radius:2px;outline:3px solid var(--ng);outline-offset:3px;box-shadow:0 0 0 3px rgba(255,255,255,.85)}
.stage[data-hl="0"] .hl{display:none}
.stage[data-mode=side] .vp{display:grid;grid-template-columns:1fr 1fr;gap:4px}.stage[data-mode=side] .f-diff{display:none}
.stage[data-mode=side] figure{margin:0}
.stage[data-mode=toggle] figure,.stage[data-mode=diff] figure{display:none;margin:0}
.stage[data-mode=toggle] figure.on,.stage[data-mode=diff] .f-diff{display:block}
.stage[data-mode=slider] .vp{display:grid;position:relative}.stage[data-mode=slider] figure{grid-area:1/1;margin:0}
.stage[data-mode=slider] .f-diff{display:none}.stage[data-mode=slider] .f-after .im{clip-path:inset(0 0 0 var(--pos,50%))}
.stage[data-mode=slider] figure{width:calc(var(--z,1)*100%)}.stage[data-mode=slider] .im{width:100%}
.stage[data-mode=slider] figcaption{display:none}
.stage[data-mode=slider] .vp{cursor:ew-resize;touch-action:pan-y;user-select:none}.stage[data-mode=slider] img{-webkit-user-drag:none;user-drag:none}
.stage[data-mode=slider] .f-after{position:relative}.grip{display:none}
.stage[data-mode=slider] .grip{display:block;position:absolute;top:0;bottom:0;left:clamp(0px,calc(var(--pos,50%) - 16px),calc(100% - 32px));width:32px;outline:0}
.stage[data-mode=slider] .f-after::after{content:"";position:absolute;top:0;bottom:0;left:clamp(0px,calc(var(--pos,50%) - 1px),calc(100% - 2px));width:2px;pointer-events:none;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.35)}
.grip::before{content:"";box-sizing:border-box;position:absolute;z-index:1;top:50%;left:0;width:32px;height:32px;margin-top:-16px;border-radius:50%;border:2px solid #fff;background:rgba(255,255,255,.55);backdrop-filter:blur(6px);box-shadow:0 0 0 1px rgba(0,0,0,.35),0 1px 6px rgba(0,0,0,.4)}
.grip:focus-visible::before{outline:3px solid var(--acc);outline-offset:2px}
.bar{display:none;flex-wrap:wrap;gap:6px;align-items:center;margin-top:8px}.bar .sep{width:1px;height:20px;background:var(--bd);margin:0 4px}.js .bar{display:flex}
.bar button,.tbtn{border:1px solid var(--bd);background:var(--sub);color:var(--fg);border-radius:6px;padding:3px 10px;font:inherit;cursor:pointer}
.bar button[aria-pressed=true]{outline:2px solid var(--acc);outline-offset:1px}

.cnav ul{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:8px;margin:16px 0;padding:0;list-style:none}
.cnav a{display:flex;align-items:center;gap:8px;height:100%;padding:8px 12px;border:1px solid var(--bd);border-radius:8px;color:var(--fg);text-decoration:none}
.cnav a:hover{border-color:var(--acc);background:var(--sub)}.cnav a:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.cnav b{font-size:12px;color:var(--mut)}.cnav .nm{flex:1;min-width:0;overflow-wrap:anywhere}
.cnav.compact ul{display:flex;flex-wrap:wrap}.cnav.compact a{padding:4px 10px}.cnav.compact b{color:inherit}.cnav.compact .nm{display:none}
.dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--in)}
.dot-passed{background:var(--ok)}.dot-failed{background:var(--ng)}.dot-blocked{background:var(--wn)}.dot-inconclusive{background:var(--bl)}
.vcase{scroll-margin-top:12px}
dialog.shot{width:96vw;height:94vh;max-width:none;max-height:none;padding:0;border:1px solid var(--bd);border-radius:8px;background:var(--bg);color:var(--fg);overflow:hidden}
dialog.shot[open]{display:flex;flex-direction:column}dialog.shot::backdrop{background:rgba(0,0,0,.6)}
.shot-h{display:flex;gap:8px;align-items:center;padding:8px 12px;border-bottom:1px solid var(--bd)}.shot-h .t{flex:1;min-width:0;overflow-wrap:anywhere}
.shot-b{flex:1;min-height:0;overflow:auto;display:flex;padding:12px;background:var(--sub)}.shot-b img{margin:auto;max-width:100%;max-height:100%;background:#fff}
.shot-b.full img{max-width:none;max-height:none;flex:none}
footer{margin:32px 0 8px;color:var(--mut);font-size:12px}
@media (max-width:640px){main{padding:10px}.meta{grid-template-columns:1fr}.stage[data-mode=side] .vp{grid-template-columns:1fr}}
@media (max-width:800px){
.cases thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.cases,.cases tbody,.cases tr,.cases td{display:block;width:auto}
.cases tr{border-left:var(--sb);border-bottom:1px solid var(--bd);padding:8px 0}.cases tbody tr:last-child{border-bottom:0}
.cases td,.cases tr[data-status] td:first-child{border:0;padding:3px 12px}
.cases .id,.cases .vd{display:inline-block}.cases .id br{display:none}.cases .vd{padding-left:0}
.cases td[data-label]::before{content:attr(data-label);display:block;color:var(--mut);font-size:12px}}
@media (prefers-reduced-motion:no-preference){.tbtn,.chip{transition:none}}
@media print{.toolbar,.bar{display:none!important}}
`

/** 画像をその場で拡大するモーダル。dialog が使えない環境では null を返し、呼び出し側はページ内リンクのまま残す。 */
const MODAL_JS = String.raw`
function modal(){
function mk(t,c,x){var e=d.createElement(t);if(c)e.className=c;if(x)e.textContent=x;return e}
var dlg=mk('dialog','shot');
if(!dlg.showModal)return null;
var hd=mk('div','shot-h'),ti=mk('span','t'),fu=mk('button','tbtn'),cl=mk('button','tbtn','閉じる'),bd=mk('div','shot-b'),im=mk('img');
fu.type=cl.type='button';hd.appendChild(ti);hd.appendChild(fu);hd.appendChild(cl);bd.appendChild(im);dlg.appendChild(hd);dlg.appendChild(bd);d.body.appendChild(dlg);
function full(on){bd.className='shot-b'+(on?' full':'');fu.textContent=on?'画面に合わせる':'原寸で表示'}
fu.addEventListener('click',function(){full(bd.className==='shot-b')});cl.addEventListener('click',function(){dlg.close()});
dlg.addEventListener('click',function(e){if(e.target===dlg)dlg.close()});
dlg.addEventListener('close',function(){root.style.overflow=''});
return function(src,title){im.src=src.src;im.alt=src.alt;ti.textContent=title;dlg.setAttribute('aria-label',src.alt);full(false);root.style.overflow='hidden';dlg.showModal()}}
`

/** 検証レポートの絞り込み・検索・折りたたみ・画像のモーダル表示・テーマ切り替え。DOM を読むだけで、外部へは何も送らない。 */
export const VERIFY_JS = String.raw`
(function(){
var d=document,root=d.documentElement;root.className+=' js';
var rows=[].slice.call(d.querySelectorAll('tbody tr[data-status]'));
var chips=[].slice.call(d.querySelectorAll('button[data-filter]'));
var q=d.getElementById('q'),cur='all',count=d.getElementById('shown');
function apply(){var t=(q&&q.value||'').toLowerCase(),n=0;
rows.forEach(function(r){var ok=(cur==='all'||r.getAttribute('data-status')===cur)&&(!t||r.textContent.toLowerCase().indexOf(t)>=0);r.hidden=!ok;if(ok)n++});
if(count)count.textContent=n+' / '+rows.length+' 件を表示'}
chips.forEach(function(b){b.addEventListener('click',function(){cur=b.getAttribute('data-filter');chips.forEach(function(x){x.setAttribute('aria-pressed',String(x===b))});apply()})});
if(q)q.addEventListener('input',apply);
var tb=d.querySelector('.toolbar[hidden]');if(tb)tb.hidden=false;
var ex=d.getElementById('expand');if(ex){var open=false;ex.addEventListener('click',function(){open=!open;[].forEach.call(d.querySelectorAll('tbody details'),function(x){x.open=open});ex.textContent=open?'操作手順をすべて閉じる':'操作手順をすべて開く'})}
var th=d.getElementById('theme');if(th){th.hidden=false;th.addEventListener('click',function(){var dark=root.getAttribute('data-theme')==='dark'||(!root.getAttribute('data-theme')&&matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches);root.setAttribute('data-theme',dark?'light':'dark')})}
d.addEventListener('keydown',function(e){if(e.key==='Escape'&&location.hash.indexOf('#shot-')===0){location.hash='#'}});
${MODAL_JS}
var show=modal();
if(show)d.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href^="#shot-"]');if(!a||e.button||e.ctrlKey||e.metaKey||e.shiftKey)return;
var f=d.getElementById(a.getAttribute('href').slice(1)),src=f&&f.querySelector('img');if(!src)return;e.preventDefault();
var cp=f.querySelector('figcaption').cloneNode(true),bk=cp.querySelector('.back');if(bk)bk.remove();show(src,cp.textContent.trim())});
apply()})();
`

/** 修正前後の画面比較（並列・スライダー・切り替え・差分・変更箇所の枠・拡大縮小・画像のモーダル表示・全画面）。 */
export const VISUAL_JS = String.raw`
(function(){
var d=document,root=d.documentElement;root.className+=' js';
var th=d.getElementById('theme');if(th){th.hidden=false;th.addEventListener('click',function(){var dark=root.getAttribute('data-theme')==='dark'||(!root.getAttribute('data-theme')&&matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches);root.setAttribute('data-theme',dark?'light':'dark')})}
${MODAL_JS}
var show=modal();
function el(t,a,x){var e=d.createElement(t);for(var k in a||{})e.setAttribute(k,a[k]);if(x!=null)e.textContent=x;return e}
[].forEach.call(d.querySelectorAll('.vcase'),function(c){
var st=c.querySelector('.stage');if(!st)return;
var cmp=st.getAttribute('data-comparable')==='1',hasDiff=!!st.querySelector('.f-diff'),z=1;
var bar=c.querySelector('.bar');if(!bar)return;
var modes=[];if(cmp){modes.push(['side','並列'],['slider','スライダー'],['toggle','切り替え']);if(hasDiff)modes.push(['diff','差分'])}
var btns={};
function set(m){if(z>1)zoom(1);if(show)[].forEach.call(st.querySelectorAll('.im'),function(x){x.tabIndex=m==='slider'?-1:0});st.setAttribute('data-mode',m);for(var k in btns)btns[k].setAttribute('aria-pressed',String(k===m));

if(m==='toggle'){var on=st.querySelector('figure.on')||st.querySelector('.f-before');[].forEach.call(st.querySelectorAll('figure'),function(f){f.className=f.className.replace(/\bon\b/g,'').trim()});on.className+=' on'}}
function flip(){var f=st.querySelectorAll('.f-before,.f-after'),a=/\bon\b/.test(f[0].className);[].forEach.call(f,function(x){x.className=x.className.replace(/\bon\b/g,'').trim()});(a?f[1]:f[0]).className+=' on'}
function name(){var b=btns.toggle;if(b)b.textContent=st.getAttribute('data-mode')==='toggle'?'切り替え（'+(/\bon\b/.test(st.querySelector('.f-before').className)?'修正前':'修正後')+'を表示中）':'切り替え'}
modes.forEach(function(m){var b=el('button',{type:'button','aria-pressed':'false'},m[1]);b.addEventListener('click',function(){if(m[0]==='toggle'&&st.getAttribute('data-mode')==='toggle')flip();else set(m[0]);name()});btns[m[0]]=b;bar.appendChild(b)});
if(cmp){var vp0=st.querySelector('.vp'),drag=false,af=st.querySelector('.f-after'),at=50,gr=el('div',{'class':'grip',role:'slider',tabindex:'0','aria-orientation':'horizontal','aria-valuemin':'0','aria-valuemax':'100','aria-label':'比較の境目の位置（左が修正前、右が修正後）'});af.appendChild(gr);
function go(p){at=Math.max(0,Math.min(100,p));st.style.setProperty('--pos',at+'%');gr.setAttribute('aria-valuenow',String(Math.round(at)))}
function mv(e){var q=af.getBoundingClientRect();go((e.clientX-q.left)/q.width*100)}
gr.addEventListener('keydown',function(e){var s=e.shiftKey?10:2,k={ArrowLeft:at-s,ArrowDown:at-s,ArrowRight:at+s,ArrowUp:at+s,Home:0,End:100}[e.key];if(k==null)return;e.preventDefault();go(k)});go(50);
vp0.addEventListener('pointerdown',function(e){if(st.getAttribute('data-mode')!=='slider'||e.button>0)return;drag=true;try{vp0.setPointerCapture(e.pointerId)}catch(x){}mv(e);e.preventDefault()});
vp0.addEventListener('pointermove',function(e){if(drag)mv(e)});
function up(){drag=false}vp0.addEventListener('pointerup',up);vp0.addEventListener('pointercancel',up)}
if(st.querySelector('.hl')){var hb=el('button',{type:'button','aria-pressed':'true'},'変更箇所の枠');hb.addEventListener('click',function(){var on=st.getAttribute('data-hl')!=='0';st.setAttribute('data-hl',on?'0':'1');hb.setAttribute('aria-pressed',String(!on))});bar.appendChild(hb)}
if(cmp)bar.appendChild(el('span',{'class':'sep'}));
if(show)[].forEach.call(st.querySelectorAll('.im'),function(x){var g=x.querySelector('img'),h=c.querySelector('h3').cloneNode(true),b=h.querySelector('.st');if(b)b.remove();
var t=x.parentNode.querySelector('.lbl').textContent+' '+h.textContent.trim();x.setAttribute('role','button');x.setAttribute('aria-label',t+'を拡大');
function open(){if(st.getAttribute('data-mode')!=='slider')show(g,t)}
x.addEventListener('click',open);x.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();open()}})});
function zoom(n){var vp=st.querySelector('.vp'),was=z;z=Math.max(1,Math.min(4,n));if(was===1&&z>1){vp.style.height=vp.getBoundingClientRect().height+'px'}else if(z===1){vp.style.height=''}st.style.setProperty('--z',String(z));zl.textContent=Math.round(z*100)+'%'}
var zo=el('button',{type:'button','aria-label':'縮小'},'−'),zl=el('span',{},'100%'),zi=el('button',{type:'button','aria-label':'拡大'},'＋');
zo.addEventListener('click',function(){zoom(z-0.5)});zi.addEventListener('click',function(){zoom(z+0.5)});bar.appendChild(zo);bar.appendChild(zl);bar.appendChild(zi);
if(st.requestFullscreen&&d.fullscreenEnabled){var fs=el('button',{type:'button'},'全画面');fs.addEventListener('click',function(){try{st.requestFullscreen()}catch(e){}});bar.appendChild(fs)}
set(cmp?'side':'stack')});
[].forEach.call(d.querySelectorAll('.cnav a'),function(a){a.addEventListener('click',function(e){var c=d.getElementById(a.getAttribute('href').slice(1));if(!c||e.ctrlKey||e.metaKey||e.shiftKey)return;e.preventDefault();c.scrollIntoView()})});
})();
`

export const BOOT = (id: string) =>
    `<script id="${id}" type="text/plain">__CODE__</script>` +
    // 通常のブラウザでは script で、GitHub の HTML サンドボックスでは script が動かないため img の onerror で起動する。起動は 1 回だけ
    `<script>(function(){if(window.__fe)return;window.__fe=1;var s=document.createElement('script');s.textContent=document.getElementById('${id}').textContent;document.head.appendChild(s)})()</script>` +
    `<img alt="" width="1" height="1" style="position:absolute;width:0;height:0" src="data:image/x-flow-evidence," onerror="if(window.__fe)return;window.__fe=1;var s=document.createElement('script');s.textContent=document.getElementById('${id}').textContent;document.head.appendChild(s)">`

export function page({
    title,
    body,
    code,
    id,
    lang = 'ja',
}: {
    title: string
    body: string
    code: string
    id: string
    lang?: string
}) {
    if (/<\/script/i.test(code)) {
        throw new Error('スクリプトに </script を含められません')
    }
    const boot = BOOT(id).replace('__CODE__', () => code)
    return `<!doctype html>
<html lang="${esc(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
${body}
</main>
${boot}
</body>
</html>
`
}
