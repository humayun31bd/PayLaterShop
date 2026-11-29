const L = h => { const c = [1,3,5].map(i => parseInt(h.slice(i,i+2),16)/255).map(v => v<=.03928?v/12.92:((v+.055)/1.055)**2.4); return .2126*c[0]+.7152*c[1]+.0722*c[2]; };
const mix = (a, b, t) => '#' + [1,3,5].map(i => Math.round(parseInt(a.slice(i,i+2),16)*t + parseInt(b.slice(i,i+2),16)*(1-t)).toString(16).padStart(2,'0')).join('');
const cr = (a,b) => { const x=L(a), y=L(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); };
const themes = {
  light: { page:'#fbfaf7', panel:'#ffffff', sunken:'#f4f2ec', ink:'#14213d', ink2:'#3d4a63', ink3:'#5f6b80', accent:'#0f6e5c', accentSoft:'#e3f1ec', accentInk:'#0b5a4b', seal:'#b4232c', sealSoft:'#fbeaea', ochre:'#8a5a0c', ochreSoft:'#fbf1dc', indigo:'#2f4b8f', indigoSoft:'#e9eef9', onAccent:'#ffffff', onSeal:'#ffffff' },
  dark: { page:'#0e1420', panel:'#151d2c', sunken:'#111827', ink:'#e7ecf3', ink2:'#c3cbd8', ink3:'#9aa5b8', accent:'#3fbf9b', accentInk:'#7fe0c2', seal:'#f2777e', ochre:'#f0b85a', indigo:'#9db4ef', onAccent:'#06261f', onSeal:'#2a0b0d' },
};
// dark soft tints are 14% alpha over panel
const d = themes.dark; d.accentSoft = mix(d.accent, d.panel, .14); d.sealSoft = mix(d.seal, d.panel, .14); d.ochreSoft = mix(d.ochre, d.panel, .14); d.indigoSoft = mix(d.indigo, d.panel, .14);
let fail = 0;
for (const [n, t] of Object.entries(themes)) {
  const pairs = [['ink','page'],['ink','panel'],['ink2','panel'],['ink3','panel'],['ink3','sunken'],['ink','sunken'],['accentInk','accentSoft'],['seal','sealSoft'],['ochre','ochreSoft'],['indigo','indigoSoft'],['onAccent','accent'],['onSeal','seal'],['page','ink'],['ink','accentSoft']];
  for (const [f,b] of pairs) { const r = cr(t[f], t[b]); const ok = r >= 4.5; if (!ok) fail++; console.log(`${n.padEnd(5)} ${f.padEnd(9)} on ${b.padEnd(11)} ${r.toFixed(2)} ${ok?'AA':'FAIL'}`); }
}
process.exit(fail ? 1 : 0);
