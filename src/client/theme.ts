// Scoped styles use the same semantic tokens as Sharkord v0.0.34's UI package.
// Ship inside the JS bundle: the released host only serves client/index.js.
const css = `
[data-testid="channel-item"]:has([data-tc-lobby]) > :first-child:not(:has([data-tc-lobby])){display:none}
[data-testid="channel-item"]:has([data-tc-lobby])::before{
  content:"";flex:0 0 16px;height:16px;
  background:linear-gradient(currentColor,currentColor) center/14px 2px no-repeat,
             linear-gradient(currentColor,currentColor) center/2px 14px no-repeat;
}
.tc-page,.tc-card,.tc-overlay,.tc-dialog{color:var(--foreground);font-family:inherit;font-size:14px;line-height:1.5}
.tc-page *,.tc-card *,.tc-overlay *,.tc-dialog *{box-sizing:border-box}
.tc-page{height:100%;width:100%;overflow:auto;padding:24px}
.tc-page-inner{max-width:960px;margin:0 auto}
.tc-page-header,.tc-card-header,.tc-actions,.tc-field-controls{display:flex;align-items:center;gap:12px}
.tc-page-header{justify-content:space-between;margin-bottom:24px}
.tc-page h1{font-size:20px;line-height:28px;font-weight:600;margin:0}
.tc-muted{color:var(--muted-foreground);font-size:13px}
.tc-page-description{margin:4px 0 0}
.tc-banner{padding:10px 12px;border-bottom:1px solid var(--border);max-height:45vh;overflow-y:auto;font-size:13px;line-height:1.5}
.tc-banner > p{margin:0;color:var(--muted-foreground)}
.tc-banner summary{margin-top:4px;font-weight:500;cursor:pointer;color:var(--foreground)}
.tc-banner .tc-card{margin:8px 0 0}
.tc-card{background:var(--card);color:var(--card-foreground);border:1px solid var(--border);border-radius:var(--radius);margin:0 0 16px;overflow:hidden}
.tc-card-header{align-items:flex-start;justify-content:space-between;padding:20px 20px 16px}
.tc-card h3{margin:0;font-size:16px;line-height:24px;font-weight:600;overflow-wrap:anywhere}
.tc-badges{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end}
.tc-badge{border:1px solid var(--border);border-radius:6px;padding:2px 8px;font-size:11px;font-weight:500;white-space:nowrap;color:var(--muted-foreground)}
.tc-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;padding:0 20px 20px;margin:0}
.tc-stats dt{color:var(--muted-foreground);font-size:12px;margin-bottom:4px}
.tc-stats dd{margin:0;font-size:13px;font-weight:500;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.tc-fields{border-top:1px solid var(--border);padding:4px 20px}
.tc-field{padding:14px 0;border-bottom:1px solid var(--border);margin:0}
.tc-field:last-child{border-bottom:0}
.tc-label{display:block;font-size:13px;font-weight:500;margin-bottom:8px}
.tc-field-controls{gap:8px}
.tc-input{height:36px;width:100%;min-width:0;border:1px solid var(--input);border-radius:calc(var(--radius) - 4px);padding:4px 12px;background:transparent;color:var(--foreground);font:inherit;font-size:14px;box-shadow:0 1px 2px #0000000d;outline:none;transition:border-color .15s,box-shadow .15s}
.dark .tc-input{background:color-mix(in srgb,var(--input) 30%,transparent)}
.tc-input:focus-visible,.tc-button:focus-visible{border-color:var(--ring);outline:3px solid color-mix(in srgb,var(--ring) 50%,transparent);outline-offset:1px}
.tc-input:disabled,.tc-button:disabled{opacity:.5;pointer-events:none}
.tc-button{display:inline-flex;align-items:center;justify-content:center;gap:8px;flex-shrink:0;min-height:36px;border:1px solid transparent;border-radius:calc(var(--radius) - 4px);padding:7px 14px;background:var(--primary);color:var(--primary-foreground);font:inherit;font-size:13px;font-weight:500;line-height:20px;cursor:pointer;transition:background .15s,opacity .15s;white-space:nowrap;outline:none}
.tc-button:hover{opacity:.9}
.tc-button-secondary{background:var(--secondary);color:var(--secondary-foreground)}
.tc-button-outline{background:transparent;color:var(--foreground);border-color:var(--input);box-shadow:0 1px 2px #0000000d}
.tc-button-outline:hover{background:var(--accent);color:var(--accent-foreground);opacity:1}
.tc-button-danger{background:var(--destructive);color:white}
.tc-actions{padding:16px 20px;border-top:1px solid var(--border);flex-wrap:wrap}
.tc-actions .tc-button-danger{margin-left:auto}
.tc-actions .tc-status{flex-basis:100%}
.tc-status{font-size:12px;color:var(--muted-foreground);margin:8px 0 0}
.tc-status:empty{display:none}
.tc-error{color:var(--destructive)}
.tc-empty{padding:48px 24px;text-align:center;border:1px dashed var(--border);border-radius:var(--radius);color:var(--muted-foreground)}
.tc-dialog{padding:24px;border:1px solid var(--border);border-radius:var(--radius);background:var(--background);color:var(--foreground);box-shadow:0 20px 50px #0003;width:calc(100% - 32px);max-width:512px;max-height:calc(100dvh - 32px);overflow:auto;margin:auto}
dialog.tc-dialog::backdrop{background:#0008}
.tc-dialog h2{margin:0;font-size:18px;line-height:24px;font-weight:600}
.tc-dialog-description{color:var(--muted-foreground);font-size:14px;margin:8px 0 20px;overflow-wrap:anywhere}
.tc-dialog-footer{display:flex;justify-content:flex-end;gap:8px;margin-top:24px}
.tc-overlay{position:fixed;inset:0;z-index:2147483647;background:#0008;display:grid;place-items:center}
.tc-overlay .tc-dialog{margin:0}
.tc-overlay .tc-label{margin-top:20px}
.tc-overlay .tc-input{margin-top:8px;display:block}
@media(max-width:600px){
  .tc-page{padding:16px}
  .tc-page-header{align-items:flex-start;flex-direction:column}
  .tc-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
  .tc-card-header{flex-direction:column;gap:8px}
  .tc-badges{justify-content:flex-start}
  .tc-dialog-footer{flex-direction:column-reverse}
  .tc-dialog-footer .tc-button{width:100%}
}
`;
const mounted = new WeakMap<Document, { node: HTMLStyleElement; users: number }>();
export function mountTheme(document: Document) {
  let entry = mounted.get(document);
  if (!entry) {
    const node = document.createElement('style');
    node.dataset.temporaryChannelsTheme = '';
    node.textContent = css;
    document.head.append(node);
    entry = { node, users: 0 };
    mounted.set(document, entry);
  }
  entry.users++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.users === 0) {
      entry.node.remove();
      mounted.delete(document);
    }
  };
}
