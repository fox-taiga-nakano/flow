// HTML レポートの共通の CSS とスクリプト。GitHub の Artifact は外部通信・外部ファイルが使えないため、すべて HTML に含める。
import { esc } from './common.js'

export const CSS = String.raw`
:root{color-scheme:light dark;--bg:#fff;--fg:#1f2328;--mut:#59636e;--bd:#d1d9e0;--sub:#f6f8fa;--acc:#0969da;
--ok:#1a7f37;--ng:#cf222e;--wn:#9a6700;--bl:#8250df;--in:#6e7781;--chg:#fff8c5;--chgfg:#4d2d00}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#0d1117;--fg:#e6edf3;--mut:#9198a1;--bd:#3d444d;--sub:#151b23;--acc:#4493f8;
--ok:#3fb950;--ng:#f85149;--wn:#d29922;--bl:#ab7df8;--in:#9198a1;--chg:#3b2f00;--chgfg:#f2cc60}}
:root[data-theme=dark]{--bg:#0d1117;--fg:#e6edf3;--mut:#9198a1;--bd:#3d444d;--sub:#151b23;--acc:#4493f8;
--ok:#3fb950;--ng:#f85149;--wn:#d29922;--bl:#ab7df8;--in:#9198a1;--chg:#3b2f00;--chgfg:#f2cc60}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans JP","Hiragino Sans","Yu Gothic UI",Meiryo,sans-serif}
main{max-width:1280px;margin:0 auto;padding:16px}
h1{font-size:20px;margin:0 0 4px}h2{font-size:16px;margin:24px 0 8px;padding-bottom:4px;border-bottom:1px solid var(--bd)}h3{font-size:14px;margin:0}
a{color:var(--acc)}code,pre{font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
code{background:var(--sub);border:1px solid var(--bd);border-radius:4px;padding:0 4px;word-break:break-all}
.mut{color:var(--mut)}.sample{border:1px dashed var(--wn);color:var(--wn);padding:6px 10px;border-radius:6px;margin:8px 0}
.meta{display:grid;grid-template-columns:max-content 1fr;gap:2px 16px;margin:8px 0}.meta dt{color:var(--mut)}.meta dd{margin:0;word-break:break-all}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0;padding:0;list-style:none}
.chip{border:1px solid var(--bd);background:var(--sub);color:var(--fg);border-radius:6px;padding:4px 10px;font:inherit;cursor:default}
button.chip{cursor:pointer}button.chip[aria-pressed=true]{outline:2px solid var(--acc);outline-offset:1px}
.st{display:inline-block;border:1px solid currentColor;border-radius:999px;padding:0 8px;font-size:12px;font-weight:600;white-space:nowrap}
.st-passed{color:var(--ok)}.st-failed{color:var(--ng);border-width:2px}.st-skipped{color:var(--in);border-style:dashed}
.st-blocked{color:var(--wn);border-style:double;border-width:3px}.st-inconclusive{color:var(--bl);border-style:dotted;border-width:2px}
.box{border:1px solid var(--bd);border-radius:6px;background:var(--sub);padding:8px 12px;margin:8px 0}
.box.err{border-color:var(--ng)}.box.warn{border-color:var(--wn)}
.toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0}
.toolbar input[type=search]{flex:1 1 220px;min-width:0;padding:5px 8px;border:1px solid var(--bd);border-radius:6px;background:var(--bg);color:var(--fg);font:inherit}
.tw{overflow:auto;border:1px solid var(--bd);border-radius:6px;max-height:78vh}
table{border-collapse:separate;border-spacing:0;width:100%;min-width:760px}
th,td{padding:6px 10px;border-bottom:1px solid var(--bd);vertical-align:top;text-align:left}
thead th{position:sticky;top:0;background:var(--sub);z-index:1;border-bottom:2px solid var(--bd)}
tbody tr:target{outline:2px solid var(--acc);outline-offset:-2px}
tr[data-status=failed] td:first-child{border-left:4px solid var(--ng)}tr[data-status=blocked] td:first-child{border-left:4px double var(--wn)}
tr[data-status=inconclusive] td:first-child{border-left:4px dotted var(--bl)}tr[data-status=skipped] td:first-child{border-left:4px dashed var(--in)}
tr[data-status=passed] td:first-child{border-left:4px solid var(--ok)}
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
.vcase dl{display:grid;grid-template-columns:max-content 1fr;gap:2px 12px;margin:6px 0}.vcase dt{color:var(--mut)}.vcase dd{margin:0}
.stage{margin-top:8px}.stage .vp{overflow:auto;border:1px solid var(--bd);border-radius:4px}
.stage figure{margin-bottom:8px}.stage img{width:calc(var(--z,1)*100%);max-width:none;border:0}
.stage[data-mode=side] .vp{display:grid;grid-template-columns:1fr 1fr;gap:4px}.stage[data-mode=side] .f-diff{display:none}
.stage[data-mode=side] figure{margin:0}
.stage[data-mode=toggle] figure,.stage[data-mode=diff] figure{display:none;margin:0}
.stage[data-mode=toggle] figure.on,.stage[data-mode=diff] .f-diff{display:block}
.stage[data-mode=slider] .vp{display:grid;position:relative}.stage[data-mode=slider] figure{grid-area:1/1;margin:0}
.stage[data-mode=slider] .f-diff{display:none}.stage[data-mode=slider] .f-after{clip-path:inset(0 0 0 var(--pos,50%))}
.stage[data-mode=slider] figcaption{display:none}
.stage[data-mode=slider] .vp{cursor:ew-resize;touch-action:pan-y;user-select:none}.stage[data-mode=slider] img{-webkit-user-drag:none;user-drag:none}
.stage[data-mode=slider] .f-after{position:relative}.stage[data-mode=slider] .f-after::after{content:"";position:absolute;top:0;bottom:0;left:var(--pos,50%);width:6px;pointer-events:none;background:linear-gradient(90deg,#000 0 1px,#fff 1px 5px,#000 5px 6px);box-shadow:0 0 8px rgba(0,0,0,.5)}
.bar{display:none;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px}.js .bar{display:flex}
.bar button,.tbtn{border:1px solid var(--bd);background:var(--sub);color:var(--fg);border-radius:6px;padding:3px 10px;font:inherit;cursor:pointer}
.bar button[aria-pressed=true]{outline:2px solid var(--acc);outline-offset:1px}
.bar input[type=range]{width:200px}.pos{display:none}.stage[data-mode=slider]+.bar .pos,.bar .pos.on{display:inline-flex}
.nav{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0;padding:0;list-style:none}
.nav a{display:inline-block;border:1px solid var(--bd);border-radius:6px;padding:2px 8px;text-decoration:none;color:var(--fg);background:var(--sub)}
footer{margin:32px 0 8px;color:var(--mut);font-size:12px}
@media (max-width:640px){main{padding:10px}.meta{grid-template-columns:1fr}.stage[data-mode=side] .vp{grid-template-columns:1fr}}
@media (prefers-reduced-motion:no-preference){.tbtn,.chip{transition:none}}
@media print{.toolbar,.bar{display:none!important}}
`

/** 検証レポートの絞り込み・検索・折りたたみ・テーマ切り替え。DOM を読むだけで、外部へは何も送らない。 */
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
var tb=d.querySelector('.toolbar');if(tb)tb.hidden=false;
var ex=d.getElementById('expand');if(ex){var open=false;ex.addEventListener('click',function(){open=!open;[].forEach.call(d.querySelectorAll('tbody details'),function(x){x.open=open});ex.textContent=open?'操作手順をすべて閉じる':'操作手順をすべて開く'})}
var th=d.getElementById('theme');if(th){th.hidden=false;th.addEventListener('click',function(){var dark=root.getAttribute('data-theme')==='dark'||(!root.getAttribute('data-theme')&&matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches);root.setAttribute('data-theme',dark?'light':'dark')})}
d.addEventListener('keydown',function(e){if(e.key==='Escape'&&location.hash.indexOf('#shot-')===0){location.hash='#'}});
apply()})();
`

/** 修正前後の画面比較（スライダー・並列・切り替え・差分・拡大縮小・全画面）。 */
export const VISUAL_JS = String.raw`
(function(){
var d=document,root=d.documentElement;root.className+=' js';
var th=d.getElementById('theme');if(th){th.hidden=false;th.addEventListener('click',function(){var dark=root.getAttribute('data-theme')==='dark'||(!root.getAttribute('data-theme')&&matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches);root.setAttribute('data-theme',dark?'light':'dark')})}
function el(t,a,x){var e=d.createElement(t);for(var k in a||{})e.setAttribute(k,a[k]);if(x!=null)e.textContent=x;return e}
[].forEach.call(d.querySelectorAll('.vcase'),function(c){
var st=c.querySelector('.stage');if(!st)return;
var cmp=st.getAttribute('data-comparable')==='1',hasDiff=!!st.querySelector('.f-diff'),z=1;
var bar=c.querySelector('.bar');if(!bar)return;
var modes=[];if(cmp){modes.push(['side','並列'],['slider','スライダー'],['toggle','切り替え']);if(hasDiff)modes.push(['diff','差分'])}
var btns={};
function set(m){if(z>1)zoom(1);st.setAttribute('data-mode',m);for(var k in btns)btns[k].setAttribute('aria-pressed',String(k===m));
var pos=bar.querySelector('.pos');if(pos)pos.className='pos'+(m==='slider'?' on':'');
if(m==='toggle'){var on=st.querySelector('figure.on')||st.querySelector('.f-before');[].forEach.call(st.querySelectorAll('figure'),function(f){f.className=f.className.replace(/\bon\b/g,'').trim()});on.className+=' on'}}
modes.forEach(function(m){var b=el('button',{type:'button','aria-pressed':'false'},m[1]);b.addEventListener('click',function(){set(m[0])});btns[m[0]]=b;bar.appendChild(b)});
if(cmp){var sw=el('button',{type:'button'},'修正前／後を切り替え');sw.addEventListener('click',function(){set('toggle');var f=st.querySelectorAll('.f-before,.f-after');var a=f[0].className.indexOf('on')>=0;f[0].className=f[0].className.replace(/\bon\b/g,'').trim();f[1].className=f[1].className.replace(/\bon\b/g,'').trim();(a?f[1]:f[0]).className+=' on'});bar.appendChild(sw);
var pos=el('label',{'class':'pos'},'位置 ');var r=el('input',{type:'range',min:'0',max:'100',value:'50','aria-label':'スライダーの位置（左が修正前、右が修正後）'});r.addEventListener('input',function(){st.style.setProperty('--pos',r.value+'%')});pos.appendChild(r);bar.appendChild(pos)}
if(cmp){var vp0=st.querySelector('.vp'),drag=false;function mv(e){var f=st.querySelector('.f-after'),q=f.getBoundingClientRect();var p=Math.max(0,Math.min(100,(e.clientX-q.left)/q.width*100));st.style.setProperty('--pos',p+'%');var rr=bar.querySelector('input[type=range]');if(rr)rr.value=String(Math.round(p))}
vp0.addEventListener('pointerdown',function(e){if(st.getAttribute('data-mode')!=='slider'||e.button>0)return;drag=true;try{vp0.setPointerCapture(e.pointerId)}catch(x){}mv(e);e.preventDefault()});
vp0.addEventListener('pointermove',function(e){if(drag)mv(e)});
function up(){drag=false}vp0.addEventListener('pointerup',up);vp0.addEventListener('pointercancel',up)}
function zoom(n){var vp=st.querySelector('.vp'),was=z;z=Math.max(1,Math.min(4,n));if(was===1&&z>1){vp.style.height=vp.getBoundingClientRect().height+'px'}else if(z===1){vp.style.height=''}st.style.setProperty('--z',String(z));zl.textContent=Math.round(z*100)+'%'}
var zo=el('button',{type:'button','aria-label':'縮小'},'−'),zl=el('span',{},'100%'),zi=el('button',{type:'button','aria-label':'拡大'},'＋');
zo.addEventListener('click',function(){zoom(z-0.5)});zi.addEventListener('click',function(){zoom(z+0.5)});bar.appendChild(zo);bar.appendChild(zl);bar.appendChild(zi);
if(st.requestFullscreen&&d.fullscreenEnabled){var fs=el('button',{type:'button'},'全画面');fs.addEventListener('click',function(){try{st.requestFullscreen()}catch(e){}});bar.appendChild(fs)}
set(cmp?'slider':'stack')});
var sel=d.getElementById('pick');if(sel){sel.hidden=false;sel.addEventListener('change',function(){location.hash='#'+sel.value})}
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
