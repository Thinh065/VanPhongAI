'use strict';
const $=id=>document.getElementById(id);
const labels={starting:'Đang kết nối agent',running:'Agent đang làm',cancelling:'Đang dừng',completed:'Đã xong',completed_with_warnings:'Đã có kết quả · có lưu ý',cancelled:'Đã dừng',failed:'Không hoàn tất',timed_out:'Hết thời gian',interrupted:'Bị gián đoạn'};
const live=new Set(['starting','running','cancelling']);
let project=null,generation=null,status=null,selectedTask=null,submitting=false,requestId=null,lastPayload=null;
let directory='',parent=null,fileEntries=[],fileOmitted=0,filesLoaded=false,preview=null,previewing=false,selectionVersion=0,directoryVersion=0;
const selectedFiles=new Set();
const mode=()=>document.querySelector('input[name="mode"]:checked').value;
const fileMode=()=>mode()!=='structure-only';
let profilesKey='',healthKey='';
const profile=()=>(status?.profiles||[]).find(p=>p.id===$('profile').value)||status?.profiles?.[0]||null;
// Hồ sơ "auto" chỉ là lựa chọn: hồ sơ thật sẽ dùng là status.autoChoice.
const effective=()=>{const p=profile();if(!p||p.id!=='auto')return p;const c=status?.autoChoice;return c&&(status.profiles||[]).find(x=>x.id===c.profileId)||null;};
const profileLabel=id=>(status?.profiles||[]).find(p=>p.id===id)?.label||id;
const profileReady=()=>{const p=effective();return !p||p.provider!=='codex-cli'||!!status?.available;};
async function checkHealth(current){const key=current?current.id+':'+(current.id==='auto'?status?.autoChoice?.profileId||'':'')+':'+(project?.id||''):'';if(key===healthKey)return;healthKey=key;const box=$('router-status');if(!current||!project||project.mode!=='project'){box.textContent='';return;}box.textContent='Đang kiểm tra kết nối…';box.className='help';try{const h=await api('/runner/health?profile='+encodeURIComponent(current.id)+'&projectId='+encodeURIComponent(project.id));if(healthKey!==key)return;box.textContent=h.ok?(h.provider==='codex-cli'?'Codex CLI có trên máy.':'Router trả lời bình thường'+(h.models?' · '+h.models+' model':'')+'.'):'Chưa dùng được: '+h.detail;box.className=h.ok?'help ok':'help warn';}catch(e){if(healthKey!==key)return;box.textContent='Chưa kiểm tra được: '+e.message;box.className='help warn';}}
function renderProfiles(){const list=status?.profiles||[],key=JSON.stringify(list.map(p=>p.id));if(key===profilesKey)return;profilesKey=key;const select=$('profile'),kept=select.value;select.replaceChildren();const manual=el('optgroup');manual.label='Chọn tay';for(const p of list){const option=el('option',p.label);option.value=p.id;if(p.id==='auto')select.append(option);else manual.append(option);}if(manual.children.length)select.append(manual);select.value=list.some(p=>p.id===kept)?kept:'auto';select.disabled=list.length<2;}
let proposalRenderKey='',reviewSending=false,applySending=false;
const applyLabels={applied:'Đã áp dụng vào dự án. Bản gốc đang được sao lưu; có thể khôi phục nếu file chưa bị sửa thêm.',rolled_back:'Đã khôi phục bản gốc. Có thể áp dụng lại nếu nguồn vẫn khớp bản đã duyệt.',failed:'Lượt áp dụng trước thất bại và đã khôi phục bản gốc.',partial:'Áp dụng chưa hoàn tất và chưa khôi phục hết. Bấm Khôi phục bản gốc hoặc xử lý thủ công.',applying:'Lượt áp dụng trước bị gián đoạn. Bấm Khôi phục bản gốc trước khi làm tiếp.'};
function feedback(text,error=false){$('feedback').textContent=text;$('feedback').className=error?'error':'';}
function el(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
async function api(route,body){const r=await fetch(route,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json();if(!r.ok)throw Error(j.error||'Không thực hiện được.');return j;}
const time=t=>t?new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Tomsk',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'}).format(new Date(t)):'';
const size=n=>(n/1024).toLocaleString('vi-VN',{maximumFractionDigits:1})+' KiB';
function previewReady(){return !!preview&&preview.expiresAt>Date.now()&&$('confirm-files').checked;}
function updateControls(){
 const real=project?.mode==='project',usesFiles=fileMode();
 $('send').disabled=submitting||previewing||!profileReady()||status?.busy||!real||(usesFiles&&!previewReady());
 $('send').textContent=mode()==='propose-changes'?'Gửi file để tạo đề xuất':usesFiles?'Gửi nội dung đã xem cho agent':'Gửi cho agent';
 $('preview').disabled=previewing||submitting||selectedFiles.size===0||!real;
 $('question').disabled=submitting;$('profile').disabled=submitting||(status?.profiles||[]).length<2;const current=profile(),shown=effective()||current;$('profile-help').textContent=current?(current.id==='auto'?(status?.autoChoice?'Sẽ dùng: '+status.autoChoice.label+' — '+status.autoChoice.reason.replace(/^Chọn [^:]+: /,''):'Văn phòng sẽ chọn tài khoản còn nhiều hạn mức khi bạn gửi.'):current.provider==='codex-cli'?'Chạy qua Codex CLI bằng tài khoản ChatGPT đã đăng nhập trên máy.':'Chạy qua router model trên localhost ('+current.model+'); tài khoản do router quản lý.'):'';$('page-title').textContent=shown?(shown.provider==='codex-cli'?'Giao việc cho Codex':shown.provider==='http-router'?'Giao việc qua router':'Giao việc cho agent'):'Giao việc cho agent';$('model-badge').textContent=shown?shown.label:'';void checkHealth(current);for(const option of document.querySelectorAll('input[name="mode"]'))option.disabled=submitting;
 $('availability').textContent=!real?'Chọn dự án thật để giao việc.':!profileReady()?'Chưa tìm thấy Codex CLI trên máy; chọn hồ sơ khác hoặc cài Codex.':status.busy?'Đang có tác vụ chạy; chờ kết quả hoặc bấm Dừng tác vụ.':usesFiles&&!previewReady()?'Chọn file, xem trước và xác nhận nội dung trước khi gửi.':'Sẵn sàng · chạy bằng phiên đăng nhập Codex hiện có.';
}
function invalidatePreview(){selectionVersion++;preview=null;$('confirm-files').checked=false;$('preview-area').hidden=true;$('preview-files').replaceChildren();requestId=null;lastPayload=null;updateControls();}
function renderSelection(){
 const list=$('selected-files');list.replaceChildren();
 for(const file of selectedFiles){const li=el('li'),name=el('span',file),remove=el('button','Bỏ chọn');remove.type='button';remove.setAttribute('aria-label','Bỏ chọn '+file);remove.onclick=()=>{selectedFiles.delete(file);invalidatePreview();renderSelection();renderDirectory();};li.append(name,remove);list.append(li);}
 if(!selectedFiles.size)list.append(el('li','Chưa chọn file nào.','empty'));
 $('file-count').textContent=selectedFiles.size+'/5 file đã chọn'+(fileOmitted?' · '+fileOmitted+' mục không hiển thị theo giới hạn hoặc loại file':'');updateControls();
}
function renderDirectory(){
 $('directory').textContent=directory||'/';$('file-parent').disabled=parent===null;
 const list=$('file-list');list.replaceChildren();
 for(const file of fileEntries){const row=el('div',undefined,'file-row');
  if(file.type==='folder'){const button=el('button',file.name+' /','folder-button');button.type='button';button.onclick=()=>loadFiles(file.path);row.append(button);}
  else{const label=el('label'),input=el('input');input.type='checkbox';input.checked=selectedFiles.has(file.path);input.disabled=!input.checked&&selectedFiles.size>=5;input.addEventListener('change',()=>{if(input.checked)selectedFiles.add(file.path);else selectedFiles.delete(file.path);invalidatePreview();renderSelection();renderDirectory();});label.append(input,el('span',file.name),el('small',size(file.bytes)));row.append(label);}
  list.append(row);
 }
 if(!fileEntries.length)list.append(el('p','Không có file hoặc folder phù hợp trong mục này.','empty'));
}
async function loadFiles(path=''){
 if(!project||project.mode!=='project')return;
 const projectId=project.id,version=++directoryVersion;try{const data=await api('/runner/files?projectId='+encodeURIComponent(projectId)+'&directory='+encodeURIComponent(path));if(project?.id!==projectId||version!==directoryVersion)return;directory=data.directory;parent=data.parent;fileEntries=data.entries;fileOmitted=data.omitted;filesLoaded=true;renderDirectory();renderSelection();}catch(e){feedback('Không mở được danh sách file. '+e.message,true);}
}
function proposalControls(task){
  const pending=task?.proposal?.review?.decision==='pending';
  $('confirm-proposal').disabled=!pending||reviewSending;$('proposal-note').disabled=!pending||reviewSending;
  $('approve-proposal').disabled=!pending||reviewSending||!$('confirm-proposal').checked;
  $('reject-proposal').disabled=!pending||reviewSending;
  applyControls(task);
}
function applyControls(task){
  const proposal=task?.proposal,approved=proposal?.review?.decision==='approved',state=proposal?.apply?.status,restorable=['applied','applying','partial'].includes(state);
  $('apply-area').hidden=!approved;if(!approved)return;
  const files=proposal.files.length+' file';
  $('apply-state').textContent=(applyLabels[state]||'Chưa áp dụng. Thay đổi sẽ ghi vào '+files+' của dự án '+project.name+'.')+(proposal.apply?.error?' '+proposal.apply.error:'');
  $('apply-consent-text').textContent=restorable?'Tôi đồng ý ghi lại bản gốc đã sao lưu vào '+files+'.':'Tôi cho phép văn phòng ghi thay đổi đã duyệt vào '+files+' của dự án '+project.name+'.';
  $('apply-proposal').hidden=restorable;$('rollback-proposal').hidden=!restorable;
  $('confirm-apply').disabled=applySending;
  $('apply-proposal').disabled=applySending||!$('confirm-apply').checked;$('rollback-proposal').disabled=applySending||!$('confirm-apply').checked;
}
async function changeProject(action){
  const task=status?.tasks.find(t=>t.id===selectedTask);if(!project||!task?.proposal||applySending||!$('confirm-apply').checked)return;
  applySending=true;applyControls(task);feedback(action==='apply'?'Đang kiểm tra nguồn, sao lưu và ghi thay đổi…':'Đang khôi phục bản gốc…');
  const confirm=action==='apply'?'confirmApply':'confirmRollback';
  try{await api('/runner/'+action,{projectId:project.id,generation,taskId:task.id,proposalHash:task.proposal.hash,[confirm]:true});feedback(action==='apply'?'Đã áp dụng đề xuất vào dự án. Hãy chạy test của dự án để kiểm chứng.':'Đã khôi phục bản gốc.');}
  catch(error){feedback(error.message,true);}
  finally{applySending=false;$('confirm-apply').checked=false;await refresh();}
}
function renderProposal(task){
  const proposal=task?.proposal;$('proposal-panel').hidden=!proposal;
  if(!proposal){proposalRenderKey='';return;}
  const decision=proposal.review.decision,key=task.id+':'+proposal.hash+':'+decision+':'+(proposal.apply?.status||'');
  if(key!==proposalRenderKey){
    proposalRenderKey=key;$('confirm-proposal').checked=false;$('confirm-apply').checked=false;$('proposal-note').value=proposal.review.note||'';
    $('download-proposal').href='/runner/proposal/export?projectId='+encodeURIComponent(project.id)+'&taskId='+encodeURIComponent(task.id)+'&proposalHash='+encodeURIComponent(proposal.hash);$('download-proposal').download='de-xuat-'+task.id+'.patch';
    $('proposal-state').textContent={pending:'Chờ bạn xem và duyệt. Đề xuất được đối chiếu với bản file đã gửi.',approved:proposal.apply?.status==='applied'?'Đã duyệt và đã áp dụng vào dự án.':'Đã ghi nhận đồng ý · chưa áp dụng mã.',rejected:'Đã từ chối đề xuất.',stale:'Nguồn đã thay đổi hoặc không còn đọc được; cần tạo đề xuất mới.'}[decision]||'Chưa có quyết định.';
    const list=$('proposal-files');list.replaceChildren();
    for(const file of proposal.files){const details=el('details'),summary=el('summary',file.path+' · +'+file.added+' / −'+file.removed+' dòng'),pre=el('pre',undefined,'diff');pre.setAttribute('aria-label','Bản so sánh '+file.path);for(const line of file.diff.replace(/\n$/,'').split('\n')){const kind=line.startsWith('+++')||line.startsWith('---')?'meta':line.startsWith('@@')?'hunk':line.startsWith('+')?'add':line.startsWith('-')?'del':line.startsWith('\\')?'meta':'ctx';pre.append(el('span',line+'\n',kind));}details.append(summary,pre);list.append(details);}
  }
  proposalControls(task);
}
async function reviewProposal(decision){
  const task=status?.tasks.find(t=>t.id===selectedTask);if(!project||!task?.proposal||reviewSending)return;
  if(decision==='approve'&&!$('confirm-proposal').checked)return;
  reviewSending=true;proposalControls(task);feedback('Đang ghi nhận quyết định; không áp dụng thay đổi…');
  try{await api('/runner/review',{projectId:project.id,generation,taskId:task.id,proposalHash:task.proposal.hash,decision,confirmReview:decision==='approve',note:$('proposal-note').value.trim()});feedback(decision==='approve'?'Đã duyệt đề xuất; chưa áp dụng vào dự án.':'Đã từ chối đề xuất.');await refresh();}
  catch(error){feedback(error.message,true);await refresh();}finally{reviewSending=false;proposalControls(status?.tasks.find(t=>t.id===selectedTask));}
}
function render(){
 const task=status.tasks.find(t=>t.id===selectedTask)||status.tasks[0];if(task)selectedTask=task.id;
 const query=($('run-filter').value||'').trim().toLowerCase(),kind=$('run-status-filter').value||'all';const shown=status.tasks.filter(t=>{if(query&&!((t.question||'')+' '+(t.result||'')+' '+(t.model||'')).toLowerCase().includes(query))return false;if(kind==='live')return live.has(t.status);if(kind==='done')return ['completed','completed_with_warnings'].includes(t.status);if(kind==='proposal')return !!t.proposal;if(kind==='failed')return ['failed','timed_out','interrupted','cancelled'].includes(t.status);return true;});const list=$('runs');list.replaceChildren();for(const t of shown){const row=el('div',undefined,'row'+(t.id===selectedTask?' selected':'')),button=el('button'),strong=el('strong',t.question.slice(0,110)),small=el('small',(labels[t.status]||t.status)+' · '+time(t.createdAt));button.append(strong,small);button.onclick=()=>{selectedTask=t.id;render();};row.append(button);list.append(row);}if(!status.tasks.length)list.append(el('p','Chưa có tác vụ trong dự án này.','empty'));else if(!shown.length)list.append(el('p','Không có lượt nào khớp bộ lọc.','empty'));
 $('cancel').hidden=!task||!live.has(task.status);$('cancel').disabled=task?.status==='cancelling';document.querySelector('.result-panel').setAttribute('aria-busy',String(!!task&&live.has(task.status)));
 $('run-status').textContent=task?(labels[task.status]||task.status):'Chọn một lượt hoặc gửi yêu cầu mới.';
 $('result').textContent=task?(task.result||task.error||(live.has(task.status)?'Đang chờ phản hồi từ agent…':'Agent chưa trả kết quả.')):'Kết quả của agent sẽ hiện tại đây.';
 if(task?.result&&task.error)$('result').textContent+='\n\n'+task.error;if(task?.diagnostics?.length)$('result').textContent+='\n\nLưu ý từ Codex:\n'+task.diagnostics.join('\n');
 $('run-meta').textContent=task?time(task.createdAt)+' · '+task.model+(task.effort?' · '+task.effort:'')+(task.provider==='http-router'?' · qua router'+(task.routerModel&&task.routerModel!==task.model?' ('+task.routerModel+')':''):'')+(task.requestedProfile==='auto'?' · tự chọn: '+profileLabel(task.profile):'')+' · '+(['selected-files','propose-changes'].includes(task.mode)?(task.sources?.length||0)+' file đã chọn':task.inputEntries+' mục cấp đầu')+(task.finishedAt?' · kết thúc '+time(task.finishedAt):''):'';
 const sources=$('result-sources');sources.replaceChildren();if(task?.sources?.length){sources.append(el('h3','Các file đã gửi'));const ul=el('ul');for(const file of task.sources){const li=el('li',file.path+' · '+file.lines+' dòng');li.title='SHA-256: '+file.sha256;ul.append(li);}sources.append(ul);if(task.citations?.length)sources.append(el('p',task.citations.length+' tham chiếu có tên file và số dòng hợp lệ.','help'));}
 renderProposal(task);updateControls();
}
async function refresh(){try{const workspace=await api('/workspace/status');if(generation&&workspace.generation!==generation){location.reload();return;}generation=workspace.generation;project=workspace.active;$('project').textContent=project?project.name+' · '+project.path:'Chưa chọn dự án. Mở Đổi dự án để chọn folder.';status=await api('/runner/status');renderProfiles();render();}catch(e){$('send').disabled=true;feedback('Không kết nối được văn phòng. '+e.message,true);}}
for(const input of document.querySelectorAll('input[name="mode"]'))input.onchange=()=>{invalidatePreview();$('file-picker').hidden=!fileMode();if(fileMode()&&!filesLoaded)loadFiles();};
$('file-parent').onclick=()=>parent!==null&&loadFiles(parent);
$('confirm-files').onchange=updateControls;$('run-filter').oninput=()=>{if(status)render();};$('run-status-filter').onchange=()=>{if(status)render();};$('profile').onchange=()=>{requestId=null;lastPayload=null;updateControls();};
$('preview').onclick=async()=>{if(!project||!selectedFiles.size||previewing)return;previewing=true;const version=selectionVersion,projectId=project.id;updateControls();feedback('Đang kiểm tra và đọc những file đã chọn trên máy…');try{const data=await api('/runner/preview',{projectId:project.id,generation,files:[...selectedFiles]});if(version!==selectionVersion||project?.id!==projectId||!fileMode())return;preview=data.preview;$('confirm-files').checked=false;$('preview-summary').textContent=preview.files.length+' file · '+size(preview.bytes)+' · có hiệu lực đến '+time(preview.expiresAt)+'. Nội dung dưới đây chưa được gửi tới model.';const list=$('preview-files');list.replaceChildren();for(const file of preview.files){const details=el('details'),summary=el('summary',file.path+' · '+file.lines+' dòng · '+size(file.bytes)),pre=el('pre',file.text.split('\n').map((line,i)=>(i+1)+'| '+line).join('\n'));details.append(summary,pre);list.append(details);}$('preview-area').hidden=false;feedback('Đã tạo bản xem trước. Kiểm tra nội dung rồi xác nhận nếu muốn gửi.');}catch(e){invalidatePreview();feedback(e.message,true);}finally{previewing=false;updateControls();}};
$('request-form').onsubmit=async e=>{e.preventDefault();if(submitting||!project)return;if(fileMode()&&!previewReady()){feedback('Cần xem trước và xác nhận nội dung file.',true);return;}const body={projectId:project.id,question:$('question').value.trim(),mode:mode()};if(profile())body.profile=profile().id;if(fileMode()){body.previewId=preview.id;body.confirmFiles=true;}const signature=JSON.stringify(body);if(signature!==lastPayload||!requestId){requestId=crypto.randomUUID();lastPayload=signature;}submitting=true;updateControls();feedback('Đang gửi yêu cầu tới agent thật…');try{const j=await api('/runner/start',{...body,requestId});selectedTask=j.task.id;requestId=null;if(body.mode!=='structure-only')invalidatePreview();feedback('Đã nhận việc. Kết quả sẽ cập nhật tự động.');await refresh();}catch(error){feedback(error.message+' Nếu chưa rõ yêu cầu đã tới chưa, gửi lại sẽ dùng cùng mã để tránh chạy trùng.',true);}finally{submitting=false;updateControls();}};
$('cancel').onclick=async()=>{if(!project||!selectedTask)return;$('cancel').disabled=true;try{await api('/runner/cancel',{projectId:project.id,taskId:selectedTask});feedback('Đã dừng tác vụ.');await refresh();}catch(e){feedback(e.message,true);}};
$('confirm-proposal').onchange=()=>proposalControls(status?.tasks.find(t=>t.id===selectedTask));
$('approve-proposal').onclick=()=>reviewProposal('approve');$('confirm-apply').onchange=()=>applyControls(status?.tasks.find(t=>t.id===selectedTask));$('apply-proposal').onclick=()=>changeProject('apply');$('rollback-proposal').onclick=()=>changeProject('rollback');$('reject-proposal').onclick=()=>reviewProposal('reject');
refresh();setInterval(refresh,1500);