(()=>{'use strict';
// Thanh điều hướng chung của văn phòng. Tự chứa CSS; trang chỉ cần <script src="/workspace-ui.js" defer>.
// Không chạy trong iframe (màn hình tường của trang 3D) và không chạy ở trang chọn dự án.
if(window.top!==window.self)return;
if(location.pathname==='/projects.html')return;
const PAGES=[
 ['Theo dõi',[['/board.html','Bảng điều hành'],['/tongquan.html','Tổng quan'],['/tinnhan.html','Tin nhắn'],['/hieusuat.html','Thống kê AI']]],
 ['Làm việc',[['/agent.html','Giao việc'],['/environment.html','Kiểm tra môi trường']]],
 ['Khác',[['/index.html','Văn phòng 3D'],['/2d.html','Sơ đồ 2D'],['/congviec.html','Công việc'],['/hopthu.html','Hòm thư'],['/noiquy.html','Nội quy']]],
];
const here=location.pathname==='/'?'/index.html':location.pathname;
const style=document.createElement('style');
style.textContent=`:root{--ws-h:52px}
body[data-workspace-shell]{padding-top:var(--ws-h);box-sizing:border-box}
#workspace-shell{position:fixed;top:0;left:0;right:0;z-index:1000;display:flex;flex-wrap:wrap;align-items:center;gap:0 8px;min-height:52px;padding:4px 12px;background:#111;color:#f2f2f2;border-bottom:1px solid #383838;font:13px/1.4 system-ui,"Segoe UI",sans-serif;box-sizing:border-box}
#workspace-shell *{box-sizing:border-box}
#workspace-shell .ws-project{display:flex;align-items:center;gap:2px;min-width:0;max-width:340px}
#workspace-shell .ws-k{font-size:12px;color:#a3a3a3;padding:0 2px 0 4px;white-space:nowrap}
#workspace-shell .ws-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;font-size:14px;padding:0 4px;min-width:0}
#workspace-shell a,#workspace-shell button,#workspace-shell summary{display:inline-flex;align-items:center;min-height:44px;padding:8px 9px;border:0;border-radius:6px;background:transparent;color:#ededed;font:inherit;text-decoration:none;cursor:pointer;white-space:nowrap}
#workspace-shell a:hover,#workspace-shell button:hover,#workspace-shell summary:hover{background:#2a2a2a;color:#fff}
#workspace-shell a:focus-visible,#workspace-shell button:focus-visible,#workspace-shell summary:focus-visible{outline:2px solid #ecc970;outline-offset:-3px}
#workspace-shell a[aria-current=page]{color:#f3d786;background:#262626;box-shadow:inset 0 -2px 0 #ecc970;font-weight:600}
#workspace-shell button:disabled{color:#9a9a9a;cursor:default}
#workspace-shell .ws-change{color:#c9c9c9;font-size:12.5px}
#workspace-actions{display:contents}
#workspace-actions>summary{list-style:none}
#workspace-actions>summary::-webkit-details-marker{display:none}
#workspace-shell .ws-menu{display:flex;flex-wrap:wrap;align-items:center;gap:0 12px;flex:1;min-width:0}
#workspace-shell .ws-group{display:flex;align-items:center;gap:1px}
#workspace-shell .ws-label{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#a3a3a3;padding:0 4px 0 2px;white-space:nowrap}
#workspace-shell .ws-end{margin-left:auto}
#workspace-shell .ws-end button{color:#d9d9d9}
@media(min-width:900px){#workspace-actions>summary{display:none}}
@media(max-width:1099px){#workspace-shell .ws-k,#workspace-shell .ws-label{display:none}#workspace-shell{gap:0 4px}#workspace-shell .ws-menu{gap:0 6px}#workspace-shell a,#workspace-shell button{padding:8px 7px}}
@media(max-width:899px){
#workspace-shell{flex-wrap:nowrap;padding:4px 8px}
#workspace-shell .ws-project{flex:1;max-width:none}
#workspace-actions{display:contents}
#workspace-actions>summary{display:inline-flex;gap:6px;border:1px solid #444;padding:8px 12px}
#workspace-actions>summary::after{content:"▾";font-size:12px;color:#a3a3a3}
#workspace-actions[open]>summary::after{content:"▴"}
#workspace-shell .ws-menu{position:absolute;left:0;right:0;top:100%;display:grid;gap:2px;padding:6px 8px 10px;background:#171717;border-bottom:1px solid #444;box-shadow:0 12px 30px rgba(0,0,0,.6);max-height:calc(100vh - 52px);overflow:auto}
#workspace-actions:not([open]) .ws-menu{display:none}
#workspace-shell .ws-group{display:grid;gap:1px}
#workspace-shell .ws-label{display:block;padding:8px 10px 2px}
#workspace-shell .ws-end{margin:4px 0 0;border-top:1px solid #333;padding-top:4px}
#workspace-shell .ws-menu a,#workspace-shell .ws-menu button{justify-content:flex-start;text-align:left;padding:10px 12px}
}`;
document.head.append(style);document.body.dataset.workspaceShell='true';
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
const bar=el('nav');bar.id='workspace-shell';bar.setAttribute('aria-label','Điều hướng văn phòng');
const project=el('div','ws-project');const kind=el('span','ws-k','Dự án');const label=el('strong','ws-name','Đang kết nối…');
const change=el('a','ws-change','Đổi dự án');change.href='/projects.html';project.append(kind,label,change);
const menu=el('details');menu.id='workspace-actions';const summary=el('summary',null,'Menu');summary.setAttribute('aria-label','Mở hoặc đóng menu các trang');
const box=el('div','ws-menu');
for(const [name,links] of PAGES){const g=el('div','ws-group');g.setAttribute('role','group');g.setAttribute('aria-label',name);g.append(el('span','ws-label',name));
 for(const [href,text] of links){const a=el('a',null,text);a.href=href;if(href===here)a.setAttribute('aria-current','page');g.append(a);}box.append(g);}
const end=el('div','ws-group ws-end');const leave=el('button',null,'Rời dự án');leave.type='button';leave.title='Dừng theo dõi dự án này; các phiên AI vẫn chạy';end.append(leave);box.append(end);
menu.append(summary,box);bar.append(project,menu);document.body.prepend(bar);
const wide=matchMedia('(min-width: 900px)');const fit=()=>{menu.open=wide.matches;};fit();wide.addEventListener('change',fit);
document.addEventListener('click',e=>{if(!wide.matches&&menu.open&&!menu.contains(e.target))menu.open=false;});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!wide.matches&&menu.open){menu.open=false;summary.focus();}});
const setH=()=>{document.documentElement.style.setProperty('--ws-h',bar.offsetHeight+'px');};
if(window.ResizeObserver)new ResizeObserver(setH).observe(bar);addEventListener('resize',setH);setH();
let generation=null;
async function check(){try{const r=await fetch('/workspace/status',{cache:'no-store'}),s=await r.json();if(!s.active||!s.ready&&!s.changing){location.replace('/projects.html');return;}if(generation&&generation!==s.generation){location.reload();return;}generation=s.generation;kind.textContent=s.active.mode==='demo'?'Bản mẫu':'Dự án';label.textContent=s.active.name;label.title=s.active.path;}catch{label.textContent='Mất kết nối văn phòng';}}
leave.onclick=async()=>{leave.disabled=true;try{const r=await fetch('/workspace/leave',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw Error();location.href='/projects.html';}catch{label.textContent='Chưa rời được dự án; thử lại.';leave.disabled=false;}};
check();setInterval(check,1500);
})();
