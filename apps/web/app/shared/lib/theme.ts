export const THEME_KEY = 'vaultme-theme'

// The one theme implementation. Inline in <head>: it sets data-theme and <meta name="color-scheme"> before first paint (no flash)
// and wires every [data-theme-toggle] button as a 2-state toggle (opposite of currently rendered scheme; returning to the OS scheme
// clears the override back to `auto`), plus cross-tab storage sync, so static pages need no React. `auto` = no attribute;
// tokens.css then follows prefers-color-scheme. It also keeps the hero image's dark <source> in step with the chosen theme (data-theme-media).
// It also turns on the deferred font stylesheet after first contentful paint. The CSP carries the sha256 of this exact text (scripts/finalize.ts).
export const THEME_SCRIPT = `(function(){var K='${THEME_KEY}',d=document,r=d.documentElement,cur='auto';
function sys(){return typeof matchMedia==='function'&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}
function read(){try{var v=localStorage.getItem(K);return v==='light'||v==='dark'?v:'auto'}catch(e){return cur}}
function apply(t){cur=t;if(t==='auto')delete r.dataset.theme;else r.dataset.theme=t;var m=d.querySelector('meta[name="color-scheme"]');if(m)m.content=t==='auto'?'light dark':t}
function set(t){apply(t);try{if(t==='auto')localStorage.removeItem(K);else localStorage.setItem(K,t)}catch(e){}}
function pic(){var t=cur;d.querySelectorAll('source[data-theme-media]').forEach(function(s){s.media=t==='dark'?'all':t==='light'?'not all':'(prefers-color-scheme: dark)'})}
function sync(b){b.setAttribute('aria-label',b.dataset.label+': '+JSON.parse(b.dataset.names)[cur])}
apply(read());
function fonts(){d.querySelectorAll('link[data-defer]').forEach(function(l){l.media='all'})}
try{new PerformanceObserver(function(l,o){if(l.getEntriesByName('first-contentful-paint').length){o.disconnect();fonts()}}).observe({type:'paint',buffered:true})}catch(e){addEventListener('load',fonts)}
d.addEventListener('DOMContentLoaded',function(){d.querySelectorAll('[data-theme-toggle]').forEach(sync);pic()});
d.addEventListener('click',function(e){var b=e.target instanceof Element&&e.target.closest('[data-theme-toggle]');if(!b)return;var s=sys(),eff=cur==='auto'?s:cur,nxt=eff==='dark'?'light':'dark';set(nxt===s?'auto':nxt);d.querySelectorAll('[data-theme-toggle]').forEach(sync);pic()});
addEventListener('storage',function(e){if(e.key!==K&&e.key!==null)return;apply(read());d.querySelectorAll('[data-theme-toggle]').forEach(sync);pic()});
})()`
