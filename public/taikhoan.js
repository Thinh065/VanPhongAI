(()=>{'use strict';
// Trang Tài khoản AI: một thẻ cho mỗi tài khoản. Chỉ dùng textContent/createElement với dữ liệu nhận về.
const $=id=>document.getElementById(id);
const nf=new Intl.NumberFormat('vi-VN'),df1=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:1}),df2=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2});
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
// Dưới 1 triệu hiện đủ chữ số có dấu chấm nghìn; từ 1 triệu trở lên rút gọn; số đầy đủ nằm ở title.
const short=n=>n>=1e9?df2.format(n/1e9)+' tỷ':n>=1e6?df1.format(n/1e6)+' triệu':nf.format(n);
const blank=()=>({input:0,cached:0,output:0,requests:0});
const sumInto=(a,b)=>{a.input+=b.input;a.cached+=b.cached;a.output+=b.output;a.requests+=b.requests;};
const when=iso=>iso?new Date(iso).toLocaleString('vi-VN',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
function ago(iso,now){
 if(!iso)return 'chưa có lượt nào';
 const s=Math.max(0,Math.round((now-Date.parse(iso))/1000));
 const rel=s<60?'vừa xong':s<3600?Math.round(s/60)+' phút trước':s<86400?Math.round(s/3600)+' giờ trước':Math.round(s/86400)+' ngày trước';
 return rel+' ('+when(iso)+')';
}
function cell(n){const td=el('td',null,short(n));td.title=nf.format(n);return td;}
function usageTable(cols){
 // cols: [[tiêu đề, usage]]
 const t=el('table','tk-table');
 const head=el('thead'),hr=el('tr');hr.append(el('th',null,''));for(const [name] of cols)hr.append(el('th',null,name));head.append(hr);t.append(head);
 const body=el('tbody');
 for(const [label,key] of [['Vào (mới)','input'],['Đọc lại từ bộ nhớ đệm','cached'],['Ra','output'],['Số lượt','requests']]){
  const tr=el('tr');tr.append(el('td',null,label));for(const [,u] of cols)tr.append(cell(u[key]));body.append(tr);
 }
 t.append(body);return t;
}
function fact(label,value,warn){const s=el('span',warn?'warn':null);s.append(label+' ',el('strong',null,String(value)));return s;}
function windowName(min,fallback){if(!min)return fallback;return min%1440===0?min/1440+' ngày':min%60===0?min/60+' giờ':min+' phút';}
function meter(label,pct,resetsAt,observedAt,now,live){
 const box=el('div','tk-quota'),line=el('div','tk-quota-line');
 const expired=resetsAt&&Date.parse(resetsAt)<now;
 line.append(el('span',null,label),el('span',null,pct==null?'—':df1.format(pct)+'%'));
 const m=el('div','tk-meter');m.setAttribute('role','meter');m.setAttribute('aria-label',label);m.setAttribute('aria-valuemin','0');m.setAttribute('aria-valuemax','100');
 const v=Math.max(0,Math.min(100,pct||0));m.setAttribute('aria-valuenow',String(v));
 const bar=el('i',expired?'old':v>=90?'max':v>=70?'hi':'');bar.style.width=v+'%';m.append(bar);
 const src=live?'trực tiếp từ Codex lúc '+when(observedAt):'ghi nhận '+when(observedAt)+' từ nhật ký phiên';
 const note=el('small',null,expired?'Kỳ này đã đặt lại lúc '+when(resetsAt)+'; số % là của kỳ trước ('+src+').':resetsAt?'Đặt lại lúc '+when(resetsAt)+' · '+src:src);
 box.append(line,m,note);return box;
}
function sourceBlock(s){
 const d=el('div','tk-src');d.append(el('strong',null,s.name));
 const f=u=>short(u.input)+' vào · '+short(u.cached)+' đệm · '+short(u.output)+' ra · '+nf.format(u.requests)+' lượt';
 d.append(el('p',null,'Hôm nay: '+f(s.today)),el('p',null,'7 ngày: '+f(s.last7d)));
 return d;
}
function card(a,now){
 const c=el('article','tk-card'+(a.overlap?' overlap':''));
 // Thẻ đã gộp theo email liệt kê các kênh đang dùng tài khoản này (Codex CLI ở thư mục nào, 9Router).
 const head=el('div','tk-head'),chips=el('div','tk-chips');for(const ch of a.channels||[a.kind==='9router'?'9Router':'Codex CLI'])chips.append(el('span','tk-kind',ch));if(a.plan)chips.append(el('span','tk-kind',{plus:'Plus',pro:'Pro',free:'Free',team:'Team',business:'Business'}[a.plan]||a.plan));head.append(el('h3',null,a.label),chips);c.append(head);
 if(a.overlap)c.append(el('p','tk-note','Chỉ để đối chiếu: các lượt này đã nằm trong số của các tài khoản 9Router, nên không cộng vào tổng.'));
 c.append(usageTable([['Hôm nay',a.today],['7 ngày',a.last7d],['Tổng',a.total]]));
 const facts=el('div','tk-facts');
 facts.append(fact('Lỗi 7 ngày:',nf.format(a.errors7d),a.errors7d>0),fact('Bị giới hạn (429):',nf.format(a.rateLimited7d),a.rateLimited7d>0));
 c.append(facts,el('p','tk-note','Dùng lần cuối: '+ago(a.lastUsedAt,now)));
 if(a.quota){
  if(a.quota.primaryPct!=null)c.append(meter('Hạn mức '+windowName(a.quota.primaryWindowMin,'ngắn hạn'),a.quota.primaryPct,a.quota.primaryResetsAt,a.quota.observedAt,now,a.quota.live));
  if(a.quota.secondaryPct!=null)c.append(meter('Hạn mức '+windowName(a.quota.secondaryWindowMin,'dài hạn'),a.quota.secondaryPct,a.quota.secondaryResetsAt,a.quota.observedAt,now,a.quota.live));
 }else c.append(el('p','tk-note',(a.channels||[]).every(x=>x==='9Router')||a.kind==='9router'?'Chưa có số hạn mức: tài khoản này chỉ dùng qua 9Router; đăng nhập nó vào một thư mục Codex để văn phòng hỏi được hạn mức trực tiếp.':'Chưa có số hạn mức.'));
 if(a.resetCredits)c.append(el('p','tk-note','Còn '+a.resetCredits+' lượt đặt lại hạn mức miễn phí (dùng trong Codex).'));
 if(a.limitReached)c.append(el('p','tk-note warn','Tài khoản đang chạm giới hạn.'));
 if(a.sources&&a.sources.length){const d=el('details'),s=el('summary',null,'Chi tiết theo nguồn ('+a.sources.length+')');d.append(s);for(const x of a.sources)d.append(sourceBlock(x));c.append(d);}
 return c;
}
function render(data){
 // Mục "lượt của văn phòng qua 9Router" chỉ để đối chiếu (đã nằm trong số của tài khoản 9Router): một dòng ghi chú, không phải một thẻ.
 const now=Date.parse(data.generatedAt)||Date.now(),all=data.accounts||[],accounts=all.filter(a=>!a.overlap),ref=all.find(a=>a.overlap);
 const grid=$('accounts');grid.replaceChildren(...accounts.map(a=>card(a,now)));
 if(!accounts.length)grid.append(el('p','empty','Chưa thấy tài khoản nào có số liệu trên máy này.'));
 const counted=accounts.filter(a=>!a.overlap),t={today:blank(),last7d:blank(),total:blank()};let err=0,lim=0;
 for(const a of counted){sumInto(t.today,a.today);sumInto(t.last7d,a.last7d);sumInto(t.total,a.total);err+=a.errors7d;lim+=a.rateLimited7d;}
 const body=$('total-body');body.replaceChildren(usageTable([['Hôm nay',t.today],['7 ngày',t.last7d],['Tổng',t.total]]));
 const facts=el('div','tk-facts');facts.append(fact('Lỗi 7 ngày:',nf.format(err),err>0),fact('Bị giới hạn (429):',nf.format(lim),lim>0));body.append(facts);
 $('total-note').textContent='Cộng '+counted.length+' tài khoản (không tính mục chỉ để đối chiếu).';$('total').hidden=false;
 const notes=(data.notes||[]).filter(n=>!/không phân bổ được theo tài khoản/.test(n));if(ref)notes.push('Lượt văn phòng gửi qua 9Router (7 ngày: '+nf.format(ref.last7d.requests)+' lượt, '+short(ref.last7d.input+ref.last7d.cached+ref.last7d.output)+' token) đã nằm trong số của tài khoản 9Router ở trên, không cộng thêm.');$('notes').hidden=!notes.length;$('notes-list').replaceChildren(...notes.map(n=>el('li',null,n)));
 const st=$('status');st.className='';st.textContent='Cập nhật lúc '+new Date(now).toLocaleTimeString('vi-VN')+' · tự làm mới mỗi 30 giây.';
}
let busy=false;
async function load(){
 if(busy)return;busy=true;const st=$('status'),btn=$('refresh');btn.disabled=true;
 try{
  const r=await fetch('/accounts/usage',{cache:'no-store'});
  if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'Máy chủ trả mã '+r.status+'.');
  render(await r.json());
 }catch(e){st.className='error';st.textContent='Chưa tải được số liệu: '+(e&&e.message||'lỗi mạng')+' Số đang hiện (nếu có) là lần tải trước.';}
 finally{busy=false;btn.disabled=false;}
}
$('refresh').addEventListener('click',load);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
setInterval(()=>{if(!document.hidden)load();},30000);
load();
})();
