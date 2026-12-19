/**
 * Games keep their progress (levels, stars, best score) in the page's localStorage. That storage belongs to the device, so
 * without this the next person to sign in on the same phone saw the previous player's progress.
 * This prefixes every "istylist_*" storage key with the signed-in user's id, so each account has its own progress.
 */
export function scopeGameToUser(html, uid, dark = false) {
  const clean = String(uid || 'guest').replace(/[^A-Za-z0-9_-]/g, '');
  const prefix = JSON.stringify(`u${clean}:`);
  const shim =
    `(function(){try{var P=Storage.prototype,g=P.getItem,s=P.setItem,r=P.removeItem,p=${prefix};` +
    `function m(k){k=String(k);return k.indexOf('istylist_')===0?p+k:k;}` +
    `P.getItem=function(k){return g.call(this,m(k));};P.setItem=function(k,v){return s.call(this,m(k),v);};P.removeItem=function(k){return r.call(this,m(k));};}catch(e){}})();` +
    (dark ? 'window.__DARK=true;' : '');
  return html.replace('<script>', () => '<script>' + shim);
}
