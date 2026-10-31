'use strict';
const $=id=>document.getElementById(id),states={running:'Đang kiểm tra',cancelling:'Đang dừng',completed:'Hoàn tất kiểm tra',cancelled:'Đã dừng',failed:'Chưa hoàn tất',timed_out:'Hết thời gian',interrupted:'Bị gián đoạn'};
let project=null,generation=null,status=null,plan=null,preparing=false,sending=false,version=0,requestId=null,foldersLoaded=false,backendPlan=null,backendRequestId=null,backendPreparing=false,backendSending=false,refreshing=false,historyKey=null,historyEntries=[],historyProject=null,historyDetailCache=new Map(),historyPage=1,historyPages=1,historyLoading=false,historySequence=0;
const time=t=>t?new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Tomsk',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'}).format(new Date(t)):'';
function el(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
function feedback(text,error=false){$('feedback').textContent=text;$('feedback').className=error?'error':'';}
async function api(route,body){const res=await fetch(route,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await res.json();if(!res.ok)throw Error(data.error||'Không thực hiện được.');return data;}
function controls(){
  const ready=project?.mode==='project',busy=status?.busy||status?.agentBusy||status?.backendStatus?.busy,submitting=sending||backendSending;
  $('prepare').disabled=!ready||preparing||submitting||busy;
  $('run').disabled=!ready||submitting||busy||!plan||plan.expiresAt<=Date.now()||!$('approve').checked;
  $('directory').disabled=submitting;
  $('backend-prepare').disabled=!ready||!status?.backendStatus?.supported||backendPreparing||submitting||busy;
  $('backend-run').disabled=!ready||submitting||busy||!backendPlan||backendPlan.expiresAt<=Date.now()||!$('backend-approve').checked;
}
function invalidate(){version++;plan=null;requestId=null;$('approve').checked=false;$('plan').hidden=true;controls();}
function backendFeedback(message,error=false){$('backend-feedback').textContent=message;$('backend-feedback').className=error?'error':'';}
function clearBackendPlan(){backendPlan=null;backendRequestId=null;$('backend-plan').hidden=true;$('backend-approve').checked=false;controls();}
function renderBackendRun(){
  const state=status?.backendStatus,run=state?.run;
  $('backend-availability').textContent=state?.supported?'Kiểm tra gói hiện có, nạp cấu hình, gọi /health trên cổng localhost riêng rồi dừng. Cần duyệt trước mỗi lượt.':'Hiện chỉ hỗ trợ TAGZIN đã kết nối trên máy này.';
  const phases={preflight:'kiểm tra phạm vi',packages:'kiểm tra gói',configuration:'kiểm tra cấu hình',starting:'khởi động',health:'kiểm tra /health',stopping:'dừng tiến trình'};
  const labels={passed:'Đạt · backend thử đã dừng',blocked:'Chưa đủ điều kiện chạy',failed:'Lượt thử chưa đạt',cancelled:'Đã dừng lượt thử',timed_out:'Hết thời gian · đã dừng',interrupted:'Lượt thử bị gián đoạn'};
  const message=!run?'Chưa có lượt thử từ web.':run.status==='running'?'Đang '+(phases[run.phase]||'kiểm tra')+'…':run.status==='cancelling'?'Đang dừng; vui lòng chờ xác nhận.':(labels[run.status]||'Chưa có kết quả')+(run.error?' · '+run.error:'');
  if($('backend-run-status').textContent!==message)$('backend-run-status').textContent=message;
  $('backend-cancel').hidden=!run||!['running','cancelling'].includes(run.status);
  $('backend-cancel').disabled=run?.status==='cancelling';
}
function renderBackend(){
  const proof=status?.backendVerification;
  $('backend-verification').hidden=!proof;
  if(!proof)return;
  const health=proof.health;
  $('backend-summary').textContent=proof.status==='passed'?'Đạt kiểm tra localhost · tiến trình đã dừng.':proof.status==='blocked'?'Chưa đủ điều kiện chạy backend.':'Lượt kiểm chứng chưa đạt.';
  const parts=[proof.pipCheck==='passed'?'Các gói đã cài không có xung đột.':proof.pipCheck==='failed'?'Kiểm tra gói không đạt.':'Chưa có kết quả kiểm tra gói.',
    proof.runtimeCompatible?proof.runtimeCount+' gói runtime đáp ứng yêu cầu.':'Có gói runtime thiếu hoặc không phù hợp.',
    proof.lockDifferenceCount===0?'Phiên bản khớp tệp khóa.':proof.lockDifferenceCount===null?'Chưa đối chiếu tệp khóa.':proof.lockDifferenceCount+' gói khác tệp khóa.'];
  parts.push(proof.stopped?'Tiến trình thử đã dừng.':'Chưa xác nhận tiến trình thử đã dừng.');
  if(health)parts.push('/health: HTTP '+health.httpStatus+' · '+health.status+'.');
  if(proof.configuration)parts.push(proof.configuration.supabaseConfigured?'Có cấu hình Supabase; chưa kiểm tra kết nối cloud.':'Thiếu cấu hình Supabase.',proof.configuration.goongConfigured?'Có cấu hình Goong; chưa kiểm tra dịch vụ.':'Chưa cấu hình Goong; không cản trở /health.');
  $('backend-detail').textContent=parts.join(' ');
  $('backend-when').textContent='Folder: '+proof.directory+' · Kiểm tra lúc '+time(proof.finishedAt)+'. Kết quả lịch sử, không phải trạng thái đang chạy.';
}
function renderHistoryDetail(target,data){
  target.replaceChildren();
  const row=data.entry,format=t=>new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Tomsk',dateStyle:'medium',timeStyle:'short'}).format(new Date(t));
  target.append(el('p','Mã lượt: '+row.id,'help'),el('p','Bắt đầu: '+format(row.createdAt)+' · '+(row.status==='interrupted'?'Phát hiện gián đoạn: ':'Kết thúc: ')+format(row.finishedAt),'help'));
  const download=el('a','Tải báo cáo (.txt)');download.href='/environment/history/export?projectId='+encodeURIComponent(row.projectId)+'&runId='+encodeURIComponent(row.id);download.download='kiem-chung-'+row.id+'.txt';target.append(download);
  if(!data.available){target.append(el('p','Lượt này chỉ còn bản tóm tắt. Chi tiết từng bước chưa được lưu; mở lại không chạy kiểm tra mới.','help'));return;}
  const proof=data.details,list=el('ul');
  if(proof.kind==='metadata'){
    list.append(el('li',proof.python.version?'Python hệ thống: '+proof.python.version:proof.python.status==='not_found'?'Chưa tìm thấy Python hệ thống.':'Chưa có phiên bản Python hợp lệ.'));
    if(proof.python.exitCode!==null)list.append(el('li','Mã thoát Python: '+proof.python.exitCode));
    const labels={present:'Có mặt',missing:'Không có',blocked:'Bị chặn',error:'Không đọc được'};
    for(const check of proof.checks)list.append(el('li',check.path+' · '+labels[check.status]+(check.bytes!==null?' · '+check.bytes.toLocaleString('vi-VN')+' byte':'')));
  }else{
    list.append(el('li',proof.pipCheck==='passed'?'Kiểm tra gói: đạt.':proof.pipCheck==='failed'?'Kiểm tra gói: chưa đạt.':'Chưa có kết quả kiểm tra gói.'));
    for(const pkg of proof.runtime)list.append(el('li',pkg.name+' '+(pkg.version||'chưa tìm thấy')+' · '+(pkg.compatible?'Đáp ứng yêu cầu':'Chưa đáp ứng yêu cầu')));
    if(proof.configuration)list.append(el('li','Cấu hình: '+(proof.configuration.valid?'hợp lệ':'chưa hợp lệ')+' · '+(proof.configuration.supabaseConfigured?'có thông tin Supabase; chưa kiểm tra cloud.':'thiếu thông tin Supabase.')));
    if(proof.health)list.append(el('li','/health: HTTP '+proof.health.httpStatus+' · '+proof.health.status));
    list.append(el('li',proof.stopped?'Đã xác nhận tiến trình thử dừng.':'Chưa có xác nhận tiến trình dừng.'),el('li',proof.sourceUnchanged?'Đã đối chiếu nguồn giữ nguyên.':'Chưa xác nhận nguồn giữ nguyên.'));
    if(proof.externalRequests!==null)list.append(el('li','Yêu cầu kết nối ngoài localhost: '+proof.externalRequests));
  }
  target.append(list,el('p','Đây là kết quả tại thời điểm đã ghi, không phải trạng thái hiện tại của dự án.','help'));
}
function historyDisclosure(row){
  const box=el('details'),body=el('div'),projectId=historyProject,revision=generation,key=projectId+':'+row.id;let loading=false,loaded=false;
  box.append(el('summary','Xem chi tiết'),body);
  box.ontoggle=async()=>{
    if(!box.open||loaded||loading)return;loading=true;body.textContent='Đang đọc bản ghi đã lưu…';
    try{
      let data=historyDetailCache.get(key);
      if(!data){data=await api('/environment/history/detail?projectId='+encodeURIComponent(projectId)+'&runId='+encodeURIComponent(row.id));}
      if(project?.id!==projectId||generation!==revision)return;
      historyDetailCache.set(key,data);renderHistoryDetail(body,data);loaded=true;
    }catch(error){body.textContent='Chưa đọc được chi tiết. '+error.message;}finally{loading=false;}
  };
  return box;
}
function renderHistory(){
  const list=$('check-history');list.replaceChildren();
  const labels={completed:'Hoàn tất',passed:'Đạt',blocked:'Chưa đủ điều kiện',failed:'Chưa đạt',cancelled:'Đã dừng',timed_out:'Hết thời gian',interrupted:'Gián đoạn'};
  const rows=historyEntries;
  for(const row of rows){
    const item=el('li'),date=el('time',new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Tomsk',dateStyle:'medium',timeStyle:'short'}).format(new Date(row.finishedAt)));date.dateTime=row.finishedAt;
    item.append(el('strong',(row.kind==='backend'?'Thử backend':'Kiểm tra metadata')+' · '+labels[row.status]),date);
    const seconds=Math.max(0,Math.round((Date.parse(row.finishedAt)-Date.parse(row.createdAt))/1000));
    item.append(el('small','Folder: '+(row.directory||'/')+' · '+(row.status==='interrupted'?'Ghi nhận gián đoạn tại thời điểm trên':seconds+' giây')+(row.kind==='backend'&&row.stopped?' · Đã xác nhận tiến trình dừng':'')));
    item.append(historyDisclosure(row));list.append(item);
  }
  if(!rows.length)list.append(el('li','Chưa có lượt kiểm chứng phù hợp.'));
}
function historyControls(){
  $('history-prev').disabled=historyLoading||historyPage<=1;$('history-next').disabled=historyLoading||historyPage>=historyPages;
  $('history-page').textContent='Trang '+historyPage+'/'+historyPages;$('history-apply').disabled=historyLoading;
}
async function refreshHistory(force=false){
  const key=[project?.id,status?.result?.id,status?.result?.status,status?.backendStatus?.run?.id,status?.backendStatus?.run?.status].join(':');
  if(!force&&historyKey===key)return;
  if(!force)historyPage=1;historyKey=key;
  if(historyProject!==project?.id){historyDetailCache.clear();historyEntries=[];historyProject=project?.id;historyPage=1;historyPages=1;renderHistory();}
  if(project?.mode!=='project'){$('history-note').textContent='Chọn dự án thật để xem lịch sử riêng của dự án.';historyControls();return;}
  const selected=project.id,revision=generation,sequence=++historySequence;historyLoading=true;historyControls();
  try{
    const route='/environment/history?projectId='+encodeURIComponent(selected)+'&kind='+encodeURIComponent($('history-kind').value||'all')+'&status='+encodeURIComponent($('history-status').value||'all')+'&q='+encodeURIComponent($('history-search').value.trim())+'&page='+historyPage;
    const data=await api(route);
    if(project?.id!==selected||generation!==revision||data.projectId!==selected||sequence!==historySequence)return;
    historyEntries=data.entries;historyPage=data.page||1;historyPages=data.pages||1;
    $('history-note').textContent=(data.error?data.error+' ':'')+'Hiển thị '+data.entries.length+' lượt trên trang này · '+(data.matched??data.total)+' lượt khớp bộ lọc / '+data.total+' lượt đã lưu.';
    renderHistory();
  }catch(error){if(sequence===historySequence){historyKey=null;$('history-note').textContent='Chưa tải được lịch sử. '+error.message;}}
  finally{if(sequence===historySequence){historyLoading=false;historyControls();}}
}
function render(){const r=status?.result;$('result-status').textContent=r?(states[r.status]||r.status):'Chưa có kiểm tra trong dự án này.';$('cancel').hidden=!r||!['running','cancelling'].includes(r.status);$('cancel').disabled=r?.status==='cancelling';$('python-version').textContent=r?.python?.version?'Python '+r.python.version:r?.python?.status==='not_found'?'Chưa tìm thấy Python':'—';$('python-detail').textContent=r?.python?.version?'Đọc từ Python hệ thống đã được duyệt, không chạy interpreter .venv.':r?.python?.detail||'';$('summary').textContent=r?.error||r?.summary||'';$('checked-at').textContent=r?'Folder: '+(r.directory||'/')+' · '+time(r.finishedAt||r.createdAt):'';const list=$('checks');list.replaceChildren();for(const check of r?.checks||[]){const row=el('li');row.append(el('strong',check.label),el('span',{present:'Có mặt',missing:'Không có',blocked:'Bị chặn',error:'Không đọc được'}[check.status]||check.status,'state '+check.status),el('small',check.path+' · '+check.detail+(typeof check.bytes==='number'?' · '+check.bytes.toLocaleString('vi-VN')+' byte':'')));list.append(row);}controls();}
async function refresh(){if(refreshing)return;refreshing=true;try{const workspace=await api('/workspace/status');if(generation&&generation!==workspace.generation){location.reload();return;}generation=workspace.generation;project=workspace.active;$('project').textContent=project?project.name+' · '+project.path:'Chưa chọn dự án thật. Mở Đổi dự án để chọn folder.';status=await api('/environment/status');render();renderBackend();renderBackendRun();await refreshHistory();if(project?.mode==='project'&&!foldersLoaded){foldersLoaded=true;try{const files=await api('/runner/files?projectId='+encodeURIComponent(project.id));for(const folder of files.entries.filter(e=>e.type==='folder')){const option=el('option');option.value=folder.path;$('folders').append(option);}if(files.entries.some(e=>e.type==='folder'&&e.path==='Backend')&&!$('directory').value&&version===0)$('directory').value='Backend';}catch{}}}catch(e){feedback('Không kết nối được văn phòng. '+e.message,true);$('prepare').disabled=true;$('run').disabled=true;$('backend-prepare').disabled=true;$('backend-run').disabled=true;}finally{refreshing=false;}}
$('directory').oninput=invalidate;$('approve').onchange=controls;
$('plan-form').onsubmit=async e=>{e.preventDefault();if(!project||preparing)return;preparing=true;const revision=version;controls();feedback('Đang lập kế hoạch, chưa chạy lệnh…');try{const data=await api('/environment/plan',{projectId:project.id,generation,directory:$('directory').value.trim()});if(revision!==version)return;plan=data.plan;requestId=null;$('approve').checked=false;$('scope').textContent='Folder kiểm tra: '+(plan.directory||'/');$('purpose').textContent=plan.note;$('command').textContent=plan.command?'"'+plan.command.executable+'" '+plan.command.args.join(' '):'Không tìm thấy Python ở vị trí cài đặt hệ thống được nhận diện. Vẫn có thể duyệt kiểm tra metadata.';const list=$('steps');list.replaceChildren();for(const step of plan.checks)list.append(el('li',step.path+' — '+step.label));$('expires').textContent='Kế hoạch có hiệu lực đến '+time(plan.expiresAt)+'.';$('plan').hidden=false;feedback('Kiểm tra kế hoạch và đánh dấu đồng ý nếu muốn chạy.');}catch(error){invalidate();feedback(error.message,true);}finally{preparing=false;controls();}};
$('run').onclick=async()=>{if(!project||!plan||!$('approve').checked||sending)return;sending=true;requestId=requestId||crypto.randomUUID();controls();feedback('Đang gửi kiểm tra đã duyệt…');try{await api('/environment/start',{projectId:project.id,generation,planId:plan.id,requestId,confirm:true});invalidate();feedback('Đã nhận kiểm tra; kết quả cập nhật tự động.');await refresh();}catch(error){feedback(error.message+' Gửi lại cùng kế hoạch sẽ không chạy trùng.',true);}finally{sending=false;controls();}};
$('cancel').onclick=async()=>{if(!project)return;$('cancel').disabled=true;try{await api('/environment/cancel',{projectId:project.id});await refresh();}catch(error){feedback(error.message,true);}};
$('backend-approve').onchange=controls;
$('backend-prepare').onclick=async()=>{
  if(!project||backendPreparing)return;
  backendPreparing=true;clearBackendPlan();controls();backendFeedback('Đang lập kế hoạch, chưa thực thi mã backend…');
  const selected=project.id,revision=generation;
  try{
    const data=await api('/backend/plan',{projectId:selected,generation:revision});
    if(project?.id!==selected||generation!==revision)return;
    backendPlan=data.plan;
    $('backend-purpose').textContent=backendPlan.note;
    $('backend-command').textContent='"'+backendPlan.command.executable+'" '+backendPlan.command.args.map(a=>'"'+a+'"').join(' ');
    $('backend-steps').replaceChildren();for(const step of backendPlan.steps)$('backend-steps').append(el('li',step));
    $('backend-expires').textContent='Kế hoạch có hiệu lực đến '+time(backendPlan.expiresAt)+'.';
    $('backend-plan').hidden=false;backendFeedback('Xem các bước rồi đánh dấu đồng ý nếu muốn chạy.');
  }catch(error){clearBackendPlan();backendFeedback(error.message,true);}finally{backendPreparing=false;controls();}
};
$('backend-run').onclick=async()=>{
  if(!project||!backendPlan||!$('backend-approve').checked||backendSending)return;
  backendSending=true;backendRequestId=backendRequestId||crypto.randomUUID();controls();backendFeedback('Đang gửi lượt thử đã duyệt…');
  try{
    await api('/backend/start',{projectId:project.id,generation,planId:backendPlan.id,requestId:backendRequestId,confirm:true});
    clearBackendPlan();backendFeedback('Đã nhận lượt thử; tiến trình sẽ tự dừng khi xong.');await refresh();
  }catch(error){backendFeedback(error.message+' Gửi lại cùng kế hoạch không tạo lượt trùng.',true);}finally{backendSending=false;controls();}
};
$('backend-cancel').onclick=async()=>{
  const run=status?.backendStatus?.run;if(!project||!run)return;$('backend-cancel').disabled=true;
  try{await api('/backend/cancel',{projectId:project.id,generation,runId:run.id});backendFeedback('Đã xác nhận tiến trình thử dừng.');await refresh();}
  catch(error){backendFeedback(error.message,true);$('backend-cancel').disabled=false;}
};
const applyHistoryFilters=()=>{historyPage=1;return refreshHistory(true);};
$('history-kind').onchange=applyHistoryFilters;$('history-status').onchange=applyHistoryFilters;
$('history-filters').onsubmit=e=>{e.preventDefault();return applyHistoryFilters();};
$('history-prev').onclick=()=>{if(!historyLoading&&historyPage>1){historyPage--;return refreshHistory(true);}};
$('history-next').onclick=()=>{if(!historyLoading&&historyPage<historyPages){historyPage++;return refreshHistory(true);}};
refresh();setInterval(refresh,1200);