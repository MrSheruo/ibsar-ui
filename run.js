// Small runner for the Ibsar screens: fills the template, then updates only what changed on the page.
(() => {
  const read = (s, p) => { p = p.trim(); if (p === 'true') return true; if (p === 'false') return false; let v = s; for (const k of p.split('.')) v = v == null ? undefined : v[k]; return v; };
  const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g, ONE = /^\{\{\s*([^}]+?)\s*\}\}$/;
  const path = (n, a) => n.getAttribute(a).replace(/[{}]/g, '');
  const unitless = /opacity|zIndex|flex|lineHeight|fontWeight|order|scale/;
  const css = (o) => typeof o === 'string' ? o : Object.entries(o || {}).filter((e) => e[1] != null).map(([k, v]) => k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()) + ':' + (typeof v === 'number' && !unitless.test(k) ? v + 'px' : v)).join(';');
  const SVG = 'http://www.w3.org/2000/svg', XH = 'http://www.w3.org/1999/xhtml';
  const start = (window.STARTS || {})[location.hash.slice(1)] || {};
  const code = document.getElementById('logic').textContent;
  const tpl = new DOMParser().parseFromString('<root>' + document.getElementById('tpl').textContent.replace(/<(\/?)(table|thead|tbody|tr|td|th|select|option)(?=[\s>])/g, '<$1x-t-$2') + '</root>', 'text/html').querySelector('root');
  let queued = false;
  class DCLogic {
    constructor(p) { this.props = p; }
    setState(u) { this.state = { ...this.state, ...(typeof u === 'function' ? u(this.state) : u) }; if (!queued) { queued = true; queueMicrotask(() => { queued = false; draw(); }); } }
    forceUpdate() { draw(); }
  }
  const app = new (new Function('DCLogic', 'START', code + ';return Component')(DCLogic, start))({});

  // 1. template + values -> plain tree
  const tree = (n, s, out) => {
    if (n.nodeType === 3) { const t = n.data.replace(HOLE, (_, p) => read(s, p) ?? ''); if (t) out.push(t); return; }
    if (n.nodeType !== 1) return;
    const tag = n.localName;
    if (tag === 'sc-if') { if (read(s, path(n, 'value'))) n.childNodes.forEach((k) => tree(k, s, out)); else out.push(null); return; }
    if (tag === 'sc-for') { (read(s, path(n, 'list')) || []).forEach((x, i) => n.childNodes.forEach((k) => tree(k, { ...s, [n.getAttribute('as')]: x, $index: i }, out))); return; }
    const v = { tag: tag.replace(/^x-t-/, ''), ns: n.namespaceURI, at: {}, on: {}, ref: null, kids: [], src: n };
    for (const a of n.attributes) {
      const m = a.value.match(ONE), k = a.name;
      if (!m) { v.at[k] = a.value.replace(HOLE, (_, p) => read(s, p) ?? ''); continue; }
      const x = read(s, m[1]);
      if (k === 'ref') v.ref = x;
      else if (/^on/i.test(k)) { if (typeof x === 'function') v.on[k.toLowerCase() === 'onchange' ? 'input' : k.slice(2).toLowerCase()] = x; }
      else if (k === 'style') v.at.style = css(x);
      else if (x != null && (x !== false || k.startsWith('aria'))) v.at[k] = x === true && !k.startsWith('aria') ? '' : '' + x;
      else if (k === 'checked' || k === 'value') v.at[k] = null;
    }
    n.childNodes.forEach((k) => tree(k, s, v.kids)); out.push(v);
  };

  // 2. plain tree -> page, keeping elements that are still there (so typing keeps its place)
  const props = (e, v) => {
    for (const a of [...e.attributes]) if (!(a.name in v.at) || v.at[a.name] == null) e.removeAttribute(a.name);
    for (const k in v.at) {
      const x = v.at[k];
      if (k === 'value' && 'value' in e && e.localName !== 'option' && e.localName !== 'button') continue;
      if (k === 'checked') { e.checked = x != null; continue; }
      if (x != null && e.getAttribute(k) !== x) e.setAttribute(k, x);
    }
    if (v.at.checked == null && e.type === 'checkbox') e.checked = false;
    for (const k in v.on) if (!(e.__on ||= {})[k]) e.addEventListener(k, (ev) => e.__on[k] && e.__on[k](ev));
    if (e.__on) for (const k in e.__on) if (!v.on[k]) e.__on[k] = null;
    if (e.__on || Object.keys(v.on).length) Object.assign(e.__on ||= {}, v.on);
  };
  const value = (e, v) => { if ('value' in v.at && /^(input|textarea|select)$/.test(e.localName)) { const x = v.at.value ?? ''; if (e.value !== x) e.value = x; } };
  const gone = (e) => { if (e.nodeType !== 1) return; [e, ...e.querySelectorAll('*')].forEach((x) => { if (x.__ref) { x.__ref(null); x.__ref = null; } }); };
  const make = (v, late) => {
    if (v == null) return document.createComment('');
    if (typeof v === 'string') return document.createTextNode(v);
    const e = v.ns === SVG ? document.createElementNS(SVG, v.tag) : document.createElement(v.tag);
    e.__src = v.src; if (v.at.type) e.setAttribute('type', v.at.type);
    props(e, v); v.kids.forEach((k) => e.append(make(k, late))); value(e, v);
    if (v.ref) { e.__ref = v.ref; late.push(() => v.ref(e)); }
    return e;
  };
  const same = (o, v) => v == null ? o.nodeType === 8 : typeof v === 'string' ? o.nodeType === 3 : o.nodeType === 1 && o.__src === v.src;
  const patch = (parent, kids, late) => {
    kids.forEach((v, i) => {
      const o = parent.childNodes[i];
      if (!o) return parent.append(make(v, late));
      if (!same(o, v)) { gone(o); o.replaceWith(make(v, late)); return; }
      if (typeof v === 'string') { if (o.data !== v) o.data = v; }
      else if (v) { props(o, v); patch(o, v.kids, late); value(o, v); }
    });
    while (parent.childNodes.length > kids.length) { gone(parent.lastChild); parent.lastChild.remove(); }
  };
  const root = document.getElementById('app');
  const draw = () => { const out = [], late = [], s = app.renderVals(); tpl.childNodes.forEach((k) => tree(k, s, out)); patch(root, out, late); late.forEach((f) => f()); };
  draw(); if (app.componentDidMount) app.componentDidMount();
  addEventListener('hashchange', () => location.reload());
})();
