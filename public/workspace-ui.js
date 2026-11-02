(()=>{'use strict';
// Dock điều hướng chung của văn phòng (kiểu glass). Giao diện nằm ở /glass.css; trang chỉ cần <script src="/workspace-ui.js" defer>.
// Không chạy trong iframe (màn hình tường của trang 3D) và không chạy ở trang chọn dự án.
if(window.top!==window.self)return;
if(location.pathname==='/projects.html')return;
if(!document.querySelector('link[href$="/glass.css"],link[href="glass.css"]')){const l=document.createElement('link');l.rel='stylesheet';l.href='/glass.css';document.head.append(l);}
const ICON={
 grid:'<circle cx="6" cy="6" r="3"/><circle cx="14" cy="6" r="3"/><circle cx="6" cy="14" r="3"/><circle cx="14" cy="14" r="3"/>',
 plus:'<path d="M4 10h12M10 4v12"/>',
 lanes:'<path d="M3 6h14M3 14h14"/><circle cx="7" cy="6" r="1.8"/><circle cx="13" cy="14" r="1.8"/>',
 check:'<path d="M4 10.5l4 4 8-9"/>',
 person:'<circle cx="10" cy="7" r="3.2"/><path d="M4 17c1-3.4 3.4-5 6-5s5 1.6 6 5"/>',
 log:'<path d="M5 3h10v14H5zM8 7h4M8 10h4M8 13h2"/>',
 board:'<rect x="3" y="4" width="14" height="12" rx="3"/><path d="M3 8h14"/>',
 cube:'<path d="M10 2.5l7 4v7l-7 4-7-4v-7z"/>',
 map:'<rect x="3" y="3" width="14" height="14" rx="3"/><path d="M3 10h14M10 3v14"/>',
 task:'<path d="M5 5h10M5 10h10M5 15h6"/>',
 mail:'<rect x="3" y="5" width="14" height="10" rx="2.5"/><path d="M3.5 6.5L10 11l6.5-4.5"/>',
 rule:'<path d="M5 3h10v14H5z"/><path d="M8 7l1.2 1.2L12 5.6M8 12l1.2 1.2L12 10.6"/>',
 env:'<circle cx="10" cy="10" r="6.5"/><path d="M10 6.5v4l2.5 1.5"/>',
 stat:'<path d="M4 16V9M10 16V4M16 16v-5"/>'
};
// [đường dẫn (có thể kèm #mốc), tên, biểu tượng]
const MAIN=[['/home.html','Tổng quan','grid'],['/agent.html','Giao việc','plus'],['/board.html#luot-harness','Lượt harness','lanes'],['/agent.html#cho-duyet','Chờ duyệt','check'],['/taikhoan.html','Tài khoản AI','person'],['/tinnhan.html','Nhật ký','log']];
const MORE=[['/board.html','Bảng điều hành','board'],['/index.html','Văn phòng 3D','cube'],['/2d.html','Sơ đồ 2D','map'],['/congviec.html','Công việc','task'],['/hopthu.html','Hòm thư','mail'],['/noiquy.html','Nội quy','rule'],['/environment.html','Kiểm tra môi trường','env'],['/hieusuat.html','Thống kê AI','stat']];
const here=location.pathname==='/'?'/home.html':location.pathname;
const pick=(list)=>{ // trong cả hai nhóm chỉ một mục được đánh dấu: ưu tiên mục khớp cả #mốc, rồi mục không có #mốc
 const all=list.filter(([h])=>h.split('#')[0]===here);
 return all.find(([h])=>h.includes('#')&&h.split('#')[1]===location.hash.slice(1))||all.find(([h])=>!h.includes('#'))||null;
};
const current=pick(MAIN.concat(MORE));
const NS='http://www.w3.org/2000/svg';
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
const icon=name=>{const s=document.createElementNS(NS,'svg');s.setAttribute('viewBox','0 0 20 20');s.setAttribute('aria-hidden','true');s.innerHTML=ICON[name]||'';return s;}; // innerHTML chỉ nhận hằng số ở trên
document.body.dataset.workspaceShell='true';
const bar=el('nav','glass');bar.id='workspace-shell';bar.setAttribute('aria-label','Điều hướng văn phòng');
const brand=el('a','ws-brand');brand.href='/home.html';brand.append(el('span','ws-logo','V'),el('span','ws-brand-text','Văn phòng AI'));
brand.querySelector('.ws-logo').setAttribute('aria-hidden','true');
const menu=el('details');menu.id='workspace-actions';const summary=el('summary',null,'Menu');summary.setAttribute('aria-label','Mở hoặc đóng menu các trang');
const box=el('div','ws-menu');
const scope=el('a','ws-scope');scope.href='/projects.html';scope.title='Đổi dự án';
const label=el('b',null,'Đang kết nối…'),path=el('small',null,'Đổi dự án');
const dot=el('span','ws-scope-dot');dot.setAttribute('aria-hidden','true');const st=el('span','ws-scope-text');st.append(label,path);scope.append(dot,st);
box.append(scope);
let badge=null;
const group=(items,cls,name,title)=>{const g=el('div','ws-group '+cls);g.setAttribute('role','group');g.setAttribute('aria-label',name);if(title)g.append(el('p','ws-label',title));
 for(const it of items){const [href,text,ic]=it,a=el('a','ws-link');a.href=href;a.append(icon(ic),el('span',null,text));if(it===current)a.setAttribute('aria-current','page');
  if(text==='Chờ duyệt'){badge=el('b','ws-badge');badge.hidden=true;badge.id='nav-review-count';a.append(badge);}g.append(a);}
 box.append(g);};
group(MAIN,'ws-main','Trang chính');group(MORE,'ws-more','Khác','Khác');
const end=el('div','ws-end');const leave=el('button','ws-leave','Rời dự án');leave.type='button';leave.title='Dừng theo dõi dự án này; các phiên AI vẫn chạy';end.append(leave);box.append(end);
menu.append(summary,box);bar.append(brand,menu);document.body.prepend(bar);
const wide=matchMedia('(min-width: 861px)');const fit=()=>{menu.open=wide.matches;setH();};
const setH=()=>{const r=document.documentElement.style;if(wide.matches){r.setProperty('--ws-l','292px');r.setProperty('--ws-h','0px');}else{r.setProperty('--ws-l','0px');r.setProperty('--ws-h',(bar.offsetHeight+28)+'px');}};
fit();wide.addEventListener('change',fit);
if(window.ResizeObserver)new ResizeObserver(setH).observe(bar);addEventListener('resize',setH);
document.addEventListener('click',e=>{if(!wide.matches&&menu.open&&!menu.contains(e.target))menu.open=false;});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!wide.matches&&menu.open){menu.open=false;summary.focus();}});
// Số mục chờ bạn trên mục "Chờ duyệt". Trang Tổng quan tự tính và gọi setReviewCount; trang khác tự hỏi nhẹ mỗi 15 giây.
const setReviewCount=n=>{if(!badge)return;n=Number(n)||0;badge.hidden=!n;badge.textContent=n>99?'99+':String(n);badge.title=n?n+' mục đang chờ bạn':'';};
window.VPDock={setReviewCount};
async function review(){
 try{
  const [r,s]=await Promise.all([fetch('/runner/status',{cache:'no-store'}).then(x=>x.ok?x.json():null).catch(()=>null),fetch('/state',{cache:'no-store'}).then(x=>x.ok?x.json():null).catch(()=>null)]);
  let n=0;
  if(r&&Array.isArray(r.tasks))n+=r.tasks.filter(t=>t&&t.proposal&&t.proposal.review&&t.proposal.review.decision==='pending').length;
  if(s&&Array.isArray(s.agents))n+=s.agents.filter(a=>a&&a.harness&&a.flag==='blocked'&&!a.archived).length;
  setReviewCount(n);
 }catch{}
}
let generation=null;
async function check(){try{const r=await fetch('/workspace/status',{cache:'no-store'}),s=await r.json();if(!s.active||!s.ready&&!s.changing){location.replace('/projects.html');return;}if(generation&&generation!==s.generation){location.reload();return;}generation=s.generation;label.textContent=s.active.name;path.textContent=s.active.mode==='demo'?'Bản mẫu':s.active.path;scope.title='Đổi dự án · '+s.active.path;scope.setAttribute('aria-label','Đổi dự án, đang chọn '+s.active.name);}catch{label.textContent='Mất kết nối văn phòng';}}
leave.onclick=async()=>{leave.disabled=true;try{const r=await fetch('/workspace/leave',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw Error();location.href='/projects.html';}catch{path.textContent='Chưa rời được dự án; thử lại.';leave.disabled=false;}};
check();setInterval(check,1500);
if(!document.body.hasAttribute('data-vp-home')){review();setInterval(review,15000);}
})();
